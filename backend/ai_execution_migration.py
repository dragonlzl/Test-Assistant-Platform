"""Repair legacy execution provenance from object-local audit evidence only.

This module deliberately uses the migration connection rather than ORM models: it
must also run while upgrading databases whose schema predates the current models.
It never changes results, histories, receipts, or timestamps.
"""
import json
from collections import defaultdict
from datetime import datetime, timezone

from sqlalchemy import inspect, text


RESULT_FIELDS = {"status", "actual_result", "remark", "defect_link", "reuse_details"}
QUICK_ACTIONS = {"quick_execute_reuse", "update_exec_reuse_presets", "add_exec_reuse_presets"}


def _json(value, default):
    if isinstance(value, type(default)):
        return value
    try:
        parsed = json.loads(value)
        return parsed if isinstance(parsed, type(default)) else default
    except (TypeError, ValueError):
        return default


def _time(value):
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _at_or_before(earlier, later):
    return earlier is not None and later is not None and earlier <= later


def _detail_changes(history, quick=False):
    old = {str(item["id"]): item for item in _json(history["old_value"], [])
           if isinstance(item, dict) and item.get("id") is not None}
    changed = set()
    for item in _json(history["new_value"], []):
        if not isinstance(item, dict) or item.get("id") is None or item.get("removed"):
            continue
        detail_id = str(item["id"])
        previous = old.get(detail_id)
        # An appended pending child is not execution. For add+quick, only its
        # actual automatic applicability transition establishes execution.
        if previous is None:
            if quick and item.get("statusOrigin") == "auto-applicability":
                changed.add(detail_id)
            continue
        keys = ("status", "statusOrigin", "statusOriginProfile") if quick else (
            "status", "note", "statusOrigin", "statusOriginProfile")
        if any(previous.get(key) != item.get(key) for key in keys):
            if not quick or (previous.get("statusOrigin") == "auto-applicability"
                             or item.get("statusOrigin") == "auto-applicability"):
                changed.add(detail_id)
    return changed


def _quick_counts(history, changed):
    counts = {"auto_set": 0, "auto_cleared": 0}
    for item in _json(history["new_value"], []):
        if isinstance(item, dict) and str(item.get("id")) in changed:
            key = "auto_set" if item.get("statusOrigin") == "auto-applicability" else "auto_cleared"
            counts[key] += 1
    return counts


def repair_ai_execution_provenance(conn):
    """Called inside apply_migrations' transaction; safe to repeat before commit."""
    inspector = inspect(conn)
    tables = set(inspector.get_table_names())
    columns = {name: {col["name"] for col in inspector.get_columns(name)}
               for name in tables & {"case_items", "exec_cases", "exec_sets", "operation_logs",
                                     "exec_case_history", "exec_failure_evidence"}}

    if {"id", "ai_operations"} <= columns.get("case_items", set()):
        for row in conn.execute(text("SELECT id, ai_operations FROM case_items")).mappings():
            flags = _json(row["ai_operations"], [])
            if "executed" in flags:
                conn.execute(text("UPDATE case_items SET ai_operations=:flags WHERE id=:id"),
                             {"id": row["id"], "flags": json.dumps([flag for flag in flags if flag != "executed"], ensure_ascii=False)})
    if not {"id", "ai_operations", "ai_execution_detail_ids"} <= columns.get("exec_cases", set()):
        return

    conn.execute(text("CREATE TABLE IF NOT EXISTS ai_execution_legacy_provenance ("
                      "exec_case_id INTEGER PRIMARY KEY, ai_operations TEXT NOT NULL, "
                      "ai_execution_detail_ids TEXT NOT NULL)"))
    all_cases = {row["id"]: dict(row) for row in conn.execute(text("SELECT * FROM exec_cases")).mappings()}
    cases = {cid: row for cid, row in all_cases.items() if "executed" in _json(row["ai_operations"], [])}
    if not cases:
        return
    # Keep original JSON, including uncertain legacy marks, for recovery/audit.
    # No FK: a deleted execution must not silently erase this repair snapshot.
    for cid, row in cases.items():
        flags, ids = row["ai_operations"], row["ai_execution_detail_ids"]
        conn.execute(text("INSERT OR IGNORE INTO ai_execution_legacy_provenance "
                          "(exec_case_id, ai_operations, ai_execution_detail_ids) VALUES (:id,:flags,:ids)"),
                     {"id": cid, "flags": flags if isinstance(flags, str) else json.dumps(flags, ensure_ascii=False),
                      "ids": ids if isinstance(ids, str) else json.dumps(ids, ensure_ascii=False)})
    sets = ({row["id"]: dict(row) for row in conn.execute(text("SELECT * FROM exec_sets")).mappings()}
            if "exec_sets" in tables else {})
    proven, detail_ids = set(), defaultdict(set)
    histories = defaultdict(lambda: defaultdict(list))
    if {"exec_case_id", "changed_at", "changed_by", "field_changed", "old_value", "new_value"} <= columns.get("exec_case_history", set()):
        for row in conn.execute(text("SELECT * FROM exec_case_history")).mappings():
            cid, at = row["exec_case_id"], _time(row["changed_at"])
            if cid in cases and at and row["old_value"] != row["new_value"]:
                histories[cid][(row["changed_by"], at)].append(dict(row))

    # These immutable snapshots are written exclusively by the MCP result path,
    # and are copied only when restoring that same archive's results.
    if {"exec_case_id", "reuse_detail_id"} <= columns.get("exec_failure_evidence", set()):
        for row in conn.execute(text("SELECT exec_case_id, reuse_detail_id FROM exec_failure_evidence")).mappings():
            cid = row["exec_case_id"]
            if cid in cases:
                proven.add(cid)
                if row["reuse_detail_id"] is not None:
                    detail_ids[cid].add(str(row["reuse_detail_id"]))

    required_logs = {"action", "target_type", "target_id", "user_id", "result", "detail", "created_at"}
    if required_logs <= columns.get("operation_logs", set()):
        moves = defaultdict(list)
        for event in conn.execute(text("SELECT * FROM operation_logs WHERE result='success' AND action='archive_exec_set'")).mappings():
            move = _json(event["detail"], {})
            target = sets.get(event["target_id"], {})
            source_set_id, at = move.get("source_exec_set_id"), _time(event["created_at"])
            if (event["target_type"] == "exec_set" and move.get("rearchive") is True and target
                    and isinstance(source_set_id, int) and source_set_id != event["target_id"]
                    and move.get("source_archive_id") == event["target_id"]
                    and move.get("owner_id") is not None and move["owner_id"] == target.get("created_by")
                    and move.get("project_id") == target.get("project_id") and at is not None):
                moves[source_set_id].append((event["target_id"], at))
        logs = conn.execute(text("SELECT * FROM operation_logs WHERE result='success' AND action IN "
                                 "('update_exec_case','quick_execute_reuse','update_exec_reuse_presets','add_exec_reuse_presets')")).mappings()
        for log in logs:
            detail, at = _json(log["detail"], {}), _time(log["created_at"])
            if detail.get("page") != "mcp" or at is None:
                continue
            cid = log["target_id"]
            if log["action"] == "update_exec_case":
                if log["target_type"] != "exec_case" or cid not in cases or detail.get("result_only") is not True:
                    continue
                created = _time(cases[cid].get("created_at"))
                if created is not None and at < created:
                    continue  # Do not follow a deleted SQLite ID into a newer case.
                raw_fields = detail.get("changed_fields")
                fields = {field for field in raw_fields if isinstance(field, str)} & RESULT_FIELDS if isinstance(raw_fields, list) else set()
                matches = [(stamp, group) for (user, stamp), group in histories[cid].items()
                           if user == log["user_id"] and _at_or_before(stamp, at)
                           and (created is None or stamp >= created)]
                if not fields or not matches:
                    continue
                _, group = max(matches, key=lambda match: match[0])
                if fields != {item["field_changed"] for item in group} & RESULT_FIELDS:
                    continue
                proven.add(cid)
                for item in group:
                    if item["field_changed"] == "reuse_details":
                        detail_ids[cid].update(_detail_changes(item))
            elif log["action"] in QUICK_ACTIONS:
                if log["target_type"] != "exec_set" or not detail.get("quick_execute"):
                    continue
                expected = {key: detail.get(key, 0) for key in ("auto_set", "auto_cleared")}
                if any(not isinstance(value, int) or value < 0 for value in expected.values()) or not any(expected.values()):
                    continue
                matches = []
                for case_id, case in cases.items():
                    created = _time(case.get("created_at"))
                    if case.get("exec_set_id") != log["target_id"]:
                        # Re-archive moves the original rows (and their history)
                        # back to the archive, deleting the temporary parent.
                        # Only an explicit successful B -> A move can bridge
                        # that parent-ID difference; names/shared sources cannot.
                        if created is None or created > at or not any(
                                target_id == case.get("exec_set_id") and at <= moved_at
                                for target_id, moved_at in moves[log["target_id"]]):
                            continue
                    for (user, stamp), group in histories[case_id].items():
                        if user == log["user_id"] and _at_or_before(stamp, at) and (created is None or stamp >= created):
                            matches.append((stamp, case_id, group))
                if not matches:
                    continue
                # mutate_reuse uses one timestamp for the complete atomic batch.
                # Processing up to 2000 rows can take arbitrarily longer than a
                # fixed seconds window; the success business log follows that
                # batch in the serialized write transaction.
                batch_stamp = max(match[0] for match in matches)
                actual = {"auto_set": 0, "auto_cleared": 0}
                batch = []
                for stamp, case_id, group in matches:
                    if stamp != batch_stamp:
                        continue
                    if {item["field_changed"] for item in group} - {"status", "reuse_details"}:
                        continue
                    for item in group:
                        if item["field_changed"] == "reuse_details":
                            changed = _detail_changes(item, quick=True)
                            if changed:
                                counts = _quick_counts(item, changed)
                                for key in actual:
                                    actual[key] += counts[key]
                                batch.append((case_id, changed))
                if actual != expected:
                    continue
                for case_id, changed in batch:
                    proven.add(case_id)
                    detail_ids[case_id].update(changed)

    # Restore is an explicit continuation of the same owner's archived results.
    # A fresh execution set has no restored_from_id and never enters this path.
    by_set = defaultdict(list)
    for row in all_cases.values():
        by_set[row.get("exec_set_id")].append(row)
    progress = True
    while progress:
        progress = False
        for cid, row in cases.items():
            parent = sets.get(row.get("exec_set_id"), {})
            source = sets.get(parent.get("restored_from_id"), {})
            if not source or parent.get("created_by") is None:
                continue
            if any(parent.get(key) != source.get(key) for key in ("created_by", "project_id", "version_id")):
                continue
            source_id = row.get("case_item_source_id") or row.get("case_item_id")
            candidates = [old for old in by_set[source["id"]]
                          if (old.get("case_item_source_id") or old.get("case_item_id")) == source_id]
            if source_id is None:
                if row.get("order_no") is None:
                    continue
                candidates = [old for old in candidates if old.get("order_no") == row["order_no"]]
            if len(candidates) != 1 or candidates[0]["id"] not in proven:
                continue
            old = candidates[0]
            if source_id is None:
                # 未绑定条目也会被归档原样复制；只在上述明确的同归属恢复链内，
                # 用唯一顺序和完整用例正文确认来源，不能将新轮次按顺序认作旧执行。
                content = ("module", "title", "expected", "priority", "precondition", "steps")
                if any(row.get(key) != old.get(key) for key in content):
                    continue
                text_fields = ("module", "title", "expected", "precondition", "steps")
                if not any(str(row.get(key) or "").strip() for key in text_fields):
                    blank_sources = [item for item in by_set[source["id"]]
                                     if not (item.get("case_item_source_id") or item.get("case_item_id"))
                                     and not any(str(item.get(key) or "").strip() for key in text_fields)]
                    if len(blank_sources) != 1:
                        continue
            before = (cid in proven, len(detail_ids[cid]))
            proven.add(cid)
            # IDs are preserved by archive restore. Never map by child text.
            detail_ids[cid].update(detail_ids[old["id"]])
            if before != (True, len(detail_ids[cid])):
                progress = True

    for cid, row in cases.items():
        flags = [flag for flag in _json(row["ai_operations"], []) if flag != "executed"]
        if cid in proven:
            flags.append("executed")
        conn.execute(text("UPDATE exec_cases SET ai_operations=:flags, ai_execution_detail_ids=:details WHERE id=:id"),
                     {"id": cid, "flags": json.dumps(flags, ensure_ascii=False),
                      "details": json.dumps(sorted(detail_ids[cid]), ensure_ascii=False)})
