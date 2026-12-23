"""Legacy AI execution repair uses disposable SQLite databases, never app.db."""
import json
import unittest

from sqlalchemy import create_engine, inspect, text

from backend.ai_execution_migration import repair_ai_execution_provenance
from backend.migrations import apply_migrations


class AiExecutionMigrationTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        self.addCleanup(self.engine.dispose)
        with self.engine.begin() as conn:
            conn.exec_driver_sql("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)")
            conn.execute(text("INSERT INTO schema_migrations VALUES (:v, '2026-01-01')"), [{"v": v} for v in range(1, 31)])
            conn.exec_driver_sql("CREATE TABLE case_items (id INTEGER PRIMARY KEY, ai_operations JSON, title TEXT)")
            conn.exec_driver_sql("CREATE TABLE exec_cases (id INTEGER PRIMARY KEY, exec_set_id INTEGER, case_item_id INTEGER, case_item_source_id INTEGER, order_no INTEGER, ai_operations JSON, title TEXT, status TEXT, reuse_details JSON, created_at DATETIME, updated_at DATETIME)")
            conn.exec_driver_sql("CREATE TABLE exec_sets (id INTEGER PRIMARY KEY, created_by INTEGER, project_id INTEGER, version_id INTEGER, restored_from_id INTEGER)")
            conn.exec_driver_sql("CREATE TABLE exec_case_history (id INTEGER PRIMARY KEY, exec_case_id INTEGER, field_changed TEXT, old_value TEXT, new_value TEXT, changed_by INTEGER, changed_at DATETIME)")
            conn.exec_driver_sql("CREATE TABLE operation_logs (id INTEGER PRIMARY KEY, action TEXT, target_type TEXT, target_id INTEGER, user_id INTEGER, result TEXT, detail JSON, created_at DATETIME)")
            conn.exec_driver_sql("CREATE TABLE exec_failure_evidence (id INTEGER PRIMARY KEY, exec_case_id INTEGER, reuse_detail_id TEXT)")
            conn.exec_driver_sql("CREATE TABLE mcp_write_receipts (id INTEGER PRIMARY KEY, result_json JSON)")
            conn.exec_driver_sql("INSERT INTO mcp_write_receipts VALUES (1, '{\"ai_operations\":[\"executed\"]}')")
            conn.exec_driver_sql("INSERT INTO case_items VALUES (1, '[\"created\",\"modified\",\"executed\"]', '库用例')")
            conn.exec_driver_sql("INSERT INTO exec_sets VALUES (1, 2, 1, 33, NULL)")

    def case(self, cid, set_id=1, source=1, order=1, flags=None, created="2026-11-01 00:00:00"):
        with self.engine.begin() as conn:
            conn.execute(text("INSERT INTO exec_cases VALUES (:id, :sid, :source, :source, :ord, :flags, '保留标题', '未执行', '[]', :created, '2026-11-17 00:00:00')"),
                         {"id": cid, "sid": set_id, "source": source, "ord": order,
                          "flags": json.dumps(flags if flags is not None else ["modified", "executed"]), "created": created})

    def history(self, cid, field="status", old="未执行", new="通过", user=2, at="2026-11-13 10:00:00.000000"):
        with self.engine.begin() as conn:
            conn.execute(text("INSERT INTO exec_case_history (exec_case_id,field_changed,old_value,new_value,changed_by,changed_at) VALUES (:cid,:field,:old,:new,:user,:at)"),
                         {"cid": cid, "field": field, "old": old, "new": new, "user": user, "at": at})

    def log(self, target, action="update_exec_case", page="mcp", result="success", user=2, at="2026-11-13 10:00:00.001000", **detail):
        payload = {"page": page, **detail}
        if action == "update_exec_case":
            payload.setdefault("result_only", True)
            payload.setdefault("changed_fields", ["status"])
        with self.engine.begin() as conn:
            conn.execute(text("INSERT INTO operation_logs (action,target_type,target_id,user_id,result,detail,created_at) VALUES (:action,:type,:target,:user,:result,:detail,:at)"),
                         {"action": action, "type": "exec_case" if action in ("update_exec_case", "mcp_tool_call") else "exec_set",
                          "target": target, "user": user, "result": result, "detail": json.dumps(payload), "at": at})

    def state(self, cid):
        with self.engine.connect() as conn:
            row = conn.execute(text("SELECT ai_operations, ai_execution_detail_ids FROM exec_cases WHERE id=:id"), {"id": cid}).one()
            return json.loads(row[0]), json.loads(row[1])

    def test_local_changed_results_only_and_business_data_unchanged(self):
        for cid in range(1, 9):
            self.case(cid, order=cid)
        self.history(1)
        self.log(1)
        self.history(2)
        self.log(2, page="tempexec")
        self.log(3, action="mcp_tool_call", tool="record_execution_result")
        self.log(4)  # A successful call without a mutation is not evidence.
        self.history(5, user=99)
        self.log(5)
        self.history(6, at="2026-11-13 10:01:00")
        self.log(6)
        self.history(7)
        self.log(7, result="failed")
        self.history(8, old="通过", new="通过")
        self.log(8)
        with self.engine.connect() as conn:
            before = conn.execute(text("SELECT id,title,status,reuse_details,created_at,updated_at FROM exec_cases ORDER BY id")).all()
        apply_migrations(self.engine)
        self.assertEqual(self.state(1), (["modified", "executed"], []))
        for cid in range(2, 9):
            self.assertEqual(self.state(cid), (["modified"], []), cid)
        with self.engine.connect() as conn:
            self.assertEqual(conn.execute(text("SELECT ai_operations FROM case_items")).scalar(), '["created", "modified"]')
            self.assertEqual(conn.execute(text("SELECT id,title,status,reuse_details,created_at,updated_at FROM exec_cases ORDER BY id")).all(), before)
            self.assertEqual(conn.execute(text("SELECT result_json FROM mcp_write_receipts")).scalar(), '{"ai_operations":["executed"]}')
            self.assertEqual(conn.execute(text("SELECT COUNT(*) FROM ai_execution_legacy_provenance")).scalar(), 8)
            self.assertEqual(tuple(conn.execute(text("SELECT ai_operations,ai_execution_detail_ids FROM ai_execution_legacy_provenance WHERE exec_case_id=2")).one()),
                             ('["modified", "executed"]', '[]'))
        apply_migrations(self.engine)
        with self.engine.begin() as conn:
            repair_ai_execution_provenance(conn)
        self.assertEqual(self.state(1), (["modified", "executed"], []))
        with self.engine.connect() as conn:
            self.assertEqual(conn.execute(text("SELECT ai_operations FROM ai_execution_legacy_provenance WHERE exec_case_id=2")).scalar(), '["modified", "executed"]')

    def test_reuse_child_changes_and_immutable_failure_evidence(self):
        self.case(1)
        old = [{"id": "A", "status": "未执行", "note": ""}, {"id": "B", "status": "未执行", "note": ""}]
        new = [{"id": "A", "status": "通过", "note": "实测"}, old[1]]
        self.history(1, "reuse_details", json.dumps(old), json.dumps(new))
        self.log(1, changed_fields=["reuse_details"])
        self.case(2)
        with self.engine.begin() as conn:
            conn.exec_driver_sql("INSERT INTO exec_failure_evidence VALUES (1, 2, 'B')")
        self.case(3, flags=["created"])
        with self.engine.begin() as conn:
            conn.exec_driver_sql("INSERT INTO exec_failure_evidence VALUES (2, 3, 'C')")
        apply_migrations(self.engine)
        self.assertEqual(self.state(1), (["modified", "executed"], ["A"]))
        self.assertEqual(self.state(2), (["modified", "executed"], ["B"]))
        self.assertEqual(self.state(3), (["created"], []))

    def test_quick_execution_marks_only_automatic_transitions(self):
        for cid in range(1, 5):
            self.case(cid, order=cid)
        old = [{"id": "A", "status": "未执行"}, {"id": "B", "status": "通过"}]
        new = [{"id": "A", "status": "不适用", "statusOrigin": "auto-applicability"}, old[1]]
        self.history(1, "reuse_details", json.dumps(old), json.dumps(new))
        self.history(2, "reuse_details", "[]", '[{"id":"pending-new","status":"未执行"}]')
        self.history(3, "reuse_details", json.dumps(old), json.dumps(new), user=99)
        self.history(4, "reuse_details", json.dumps(new), json.dumps(old))
        self.log(1, action="quick_execute_reuse", quick_execute=True, auto_set=1, auto_cleared=1)
        apply_migrations(self.engine)
        self.assertEqual(self.state(1)[1], ["A"])
        self.assertEqual(self.state(2), (["modified"], []))
        self.assertEqual(self.state(3), (["modified"], []))
        self.assertEqual(self.state(4)[1], ["A"])

    def test_append_and_quick_only_marks_new_child_with_automatic_status(self):
        self.case(1)
        self.history(1, "reuse_details", "[]", '[{"id":"A","status":"不适用","statusOrigin":"auto-applicability"},{"id":"B","status":"未执行"}]')
        self.log(1, action="add_exec_reuse_presets", quick_execute=True, auto_set=1)
        apply_migrations(self.engine)
        self.assertEqual(self.state(1)[1], ["A"])

    def test_web_quick_zero_change_and_malformed_legacy_logs_are_not_evidence(self):
        for cid in range(1, 4):
            self.case(cid, order=cid)
            self.history(cid, "reuse_details", '[{"id":"A","status":"未执行"}]',
                         '[{"id":"A","status":"不适用","statusOrigin":"auto-applicability"}]')
        self.log(1, action="quick_execute_reuse", page="tempexec", quick_execute=True, auto_set=1)
        self.log(1, action="quick_execute_reuse", quick_execute=True, auto_set=0, auto_cleared=0)
        self.log(1, changed_fields=None)
        self.log(2, changed_fields=[{"malformed": True}])
        self.log(3, changed_fields="reuse_details")
        apply_migrations(self.engine)
        for cid in range(1, 4):
            self.assertEqual(self.state(cid), (["modified"], []))

    def test_long_running_result_and_quick_batch_keep_real_execution(self):
        self.case(1, set_id=2)
        self.history(1, "remark", "", "真实实测备注", at="2026-11-13 09:50:00")
        self.log(1, changed_fields=["remark"], at="2026-11-13 10:00:00")
        for cid in (2, 3):
            self.case(cid, order=cid)
            self.history(cid, "reuse_details", '[{"id":"A","status":"未执行"}]',
                         '[{"id":"A","status":"不适用","statusOrigin":"auto-applicability"}]',
                         at="2026-11-13 09:45:00")
        self.log(1, action="quick_execute_reuse", quick_execute=True, auto_set=2, auto_cleared=0,
                 at="2026-11-13 10:00:00")
        apply_migrations(self.engine)
        self.assertEqual(self.state(1), (["modified", "executed"], []))
        for cid in (2, 3):
            self.assertEqual(self.state(cid), (["modified", "executed"], ["A"]))

    def test_noop_tool_cannot_borrow_web_history_and_business_log_must_match_latest_group(self):
        self.case(1)
        self.history(1, at="2026-11-13 09:00:00")
        self.log(1, page="tempexec", at="2026-11-13 09:00:01")
        self.log(1, action="mcp_tool_call", tool="record_execution_result", at="2026-11-13 10:00:00")
        self.case(2)
        self.history(2, at="2026-11-13 09:00:00")
        self.history(2, "remark", "", "最新事务备注", at="2026-11-13 09:50:00")
        self.log(2, at="2026-11-13 10:00:00", changed_fields=["status"])
        self.case(3, set_id=2)
        self.history(3, "reuse_details", '[{"id":"A","status":"未执行"}]',
                     '[{"id":"A","status":"不适用","statusOrigin":"auto-applicability"}]')
        self.log(2, action="quick_execute_reuse", quick_execute=True, auto_set=2)
        apply_migrations(self.engine)
        for cid in (1, 2, 3):
            self.assertEqual(self.state(cid), (["modified"], []))

    def test_restore_requires_explicit_same_owner_source_mapping(self):
        self.case(1)
        self.history(1)
        self.log(1)
        with self.engine.begin() as conn:
            conn.exec_driver_sql("INSERT INTO exec_sets VALUES (2,2,1,33,1), (3,99,1,33,1), (4,2,1,34,1), (5,2,1,33,NULL), (6,2,1,33,2)")
        for cid, sid in ((2, 2), (3, 3), (4, 4), (5, 5), (6, 6)):
            self.case(cid, set_id=sid, created="2026-11-14 00:00:00")
        self.case(7, set_id=2, source=99, order=2)
        apply_migrations(self.engine)
        for cid in (1, 2, 6):
            self.assertIn("executed", self.state(cid)[0], cid)
        for cid in (3, 4, 5, 7):
            self.assertNotIn("executed", self.state(cid)[0], cid)

    def test_rearchived_case_keeps_direct_evidence_but_reused_id_does_not(self):
        self.case(1, set_id=77)
        self.history(1)
        self.log(1, exec_set_id=1)
        self.case(2, created="2026-11-14 00:00:00")
        self.history(2)
        self.log(2)
        apply_migrations(self.engine)
        self.assertIn("executed", self.state(1)[0])
        self.assertNotIn("executed", self.state(2)[0])

    def test_unbound_restore_uses_unique_order_and_matching_content_only(self):
        self.case(1, source=None)
        self.history(1)
        self.log(1)
        with self.engine.begin() as conn:
            conn.exec_driver_sql("INSERT INTO exec_sets VALUES (2,2,1,33,1), (3,99,1,33,1), (4,2,1,33,NULL), (5,2,1,33,1)")
        self.case(2, set_id=2, source=None, created="2026-11-14 00:00:00")
        self.case(3, set_id=3, source=None, created="2026-11-14 00:00:00")
        self.case(4, set_id=4, source=None, created="2026-11-14 00:00:00")
        self.case(5, set_id=5, source=None, created="2026-11-14 00:00:00")
        with self.engine.begin() as conn:
            conn.exec_driver_sql("UPDATE exec_cases SET title='不同正文' WHERE id=5")
        self.case(6, source=None, order=2)
        self.history(6)
        self.log(6)
        # Even an unmarked row must participate in source ambiguity checks.
        self.case(7, source=None, order=2, flags=[])
        self.case(8, set_id=2, source=None, order=2, created="2026-11-14 00:00:00")
        apply_migrations(self.engine)
        self.assertIn("executed", self.state(2)[0])
        for cid in (3, 4, 5, 8):
            self.assertNotIn("executed", self.state(cid)[0], cid)

    def test_unique_blank_unbound_restore_preserves_real_execution(self):
        self.case(1, source=None)
        self.history(1)
        self.log(1)
        with self.engine.begin() as conn:
            conn.exec_driver_sql("INSERT INTO exec_sets VALUES (2,2,1,33,1), (3,2,1,33,4), (4,2,1,33,NULL)")
        self.case(2, set_id=2, source=None, created="2026-11-14 00:00:00")
        self.case(3, set_id=4, source=None)
        self.history(3)
        self.log(3)
        self.case(4, set_id=4, source=None, order=2, flags=[])
        self.case(5, set_id=3, source=None, created="2026-11-14 00:00:00")
        with self.engine.begin() as conn:
            conn.exec_driver_sql("UPDATE exec_cases SET title='' WHERE id IN (1,2,3,4,5)")
        apply_migrations(self.engine)
        self.assertIn("executed", self.state(2)[0])
        self.assertNotIn("executed", self.state(5)[0])

    def test_bound_restore_matches_unique_source_after_order_changes(self):
        self.case(1, source=100)
        self.history(1)
        self.log(1)
        with self.engine.begin() as conn:
            conn.exec_driver_sql("INSERT INTO exec_sets VALUES (2,2,1,33,1), (3,2,1,33,4), (4,2,1,33,NULL)")
        self.case(2, set_id=2, source=100, order=99, created="2026-11-14 00:00:00")
        self.case(3, set_id=4, source=200)
        self.history(3)
        self.log(3)
        self.case(4, set_id=4, source=200, order=2, flags=[])
        self.case(5, set_id=3, source=200, order=99, created="2026-11-14 00:00:00")
        apply_migrations(self.engine)
        self.assertIn("executed", self.state(2)[0])
        self.assertNotIn("executed", self.state(5)[0])

    def test_rearchive_quick_requires_explicit_parent_move_evidence(self):
        for cid in (1, 2, 3, 4):
            self.case(cid, set_id=cid, created="2026-11-12 00:00:00")
            self.history(cid, "reuse_details", '[{"id":"A","status":"未执行"}]',
                         '[{"id":"A","status":"不适用","statusOrigin":"auto-applicability"}]')
        with self.engine.begin() as conn:
            conn.exec_driver_sql("INSERT INTO exec_sets VALUES (2,2,1,33,NULL), (3,2,1,33,NULL), (4,2,1,33,NULL)")
        self.log(11, action="quick_execute_reuse", quick_execute=True, auto_set=1)
        self.log(12, action="quick_execute_reuse", quick_execute=True, auto_set=1)
        self.log(13, action="quick_execute_reuse", quick_execute=True, auto_set=1)
        self.log(14, action="quick_execute_reuse", quick_execute=True, auto_set=1)
        self.log(1, action="archive_exec_set", at="2026-11-14 10:00:00", rearchive=True,
                 source_exec_set_id=11, source_archive_id=1, project_id=1, owner_id=2)
        # The legacy log names A twice and never proves which temporary parent moved.
        self.log(2, action="archive_exec_set", at="2026-11-14 10:00:00", rearchive=True,
                 source_archive_id=2, project_id=1)
        self.log(3, action="archive_exec_set", at="2026-11-14 10:00:00", rearchive=True,
                 source_exec_set_id=13, source_archive_id=3, project_id=99, owner_id=2)
        self.log(4, action="archive_exec_set", at="2026-11-12 10:00:00", rearchive=True,
                 source_exec_set_id=14, source_archive_id=4, project_id=1, owner_id=2)
        apply_migrations(self.engine)
        self.assertEqual(self.state(1), (["modified", "executed"], ["A"]))
        for cid in (2, 3, 4):
            self.assertEqual(self.state(cid), (["modified"], []), cid)

    def test_failure_rolls_back_data_schema_and_version_then_retries(self):
        self.case(1)
        with self.engine.begin() as conn:
            conn.exec_driver_sql("CREATE TRIGGER fail_execution_repair BEFORE UPDATE OF ai_operations ON exec_cases BEGIN SELECT RAISE(ABORT, 'test rollback'); END")
        with self.assertRaises(Exception):
            apply_migrations(self.engine)
        with self.engine.connect() as conn:
            self.assertEqual(json.loads(conn.execute(text("SELECT ai_operations FROM case_items")).scalar()), ["created", "modified", "executed"])
            self.assertEqual(conn.execute(text("SELECT COUNT(*) FROM schema_migrations WHERE version=31")).scalar(), 0)
            self.assertNotIn("ai_execution_detail_ids", {col["name"] for col in inspect(conn).get_columns("exec_cases")})
            self.assertNotIn("ai_execution_legacy_provenance", inspect(conn).get_table_names())
        with self.engine.begin() as conn:
            conn.exec_driver_sql("DROP TRIGGER fail_execution_repair")
        apply_migrations(self.engine)
        self.assertEqual(self.state(1), (["modified"], []))

    def test_minimal_legacy_schema_is_supported(self):
        minimal = create_engine("sqlite:///:memory:")
        try:
            with minimal.begin() as conn:
                conn.exec_driver_sql("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)")
                conn.execute(text("INSERT INTO schema_migrations VALUES (:v,'2026-01-01')"), [{"v": v} for v in range(1, 30)])
                for table in ("case_items", "exec_cases"):
                    conn.exec_driver_sql("CREATE TABLE " + table + " (id INTEGER PRIMARY KEY, title TEXT)")
                    conn.exec_driver_sql("INSERT INTO " + table + " VALUES (1,'旧用例')")
            apply_migrations(minimal)
            apply_migrations(minimal)
            with minimal.connect() as conn:
                self.assertEqual(tuple(conn.execute(text("SELECT title,ai_operations,ai_execution_detail_ids FROM exec_cases")).one()), ("旧用例", "[]", "[]"))
        finally:
            minimal.dispose()


if __name__ == "__main__":
    unittest.main()
