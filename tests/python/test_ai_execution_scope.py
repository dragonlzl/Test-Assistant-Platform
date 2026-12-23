"""Execution provenance isolation through MCP/HTTP with a private temporary database."""
import copy
import json
import sqlite3
from contextlib import closing
import unittest

import test_mcp_service as harness


class AiExecutionScopeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        harness.McpServiceTest.setUpClass()

    @classmethod
    def tearDownClass(cls):
        harness.McpServiceTest.tearDownClass()

    def setUp(self):
        self.c = harness.McpServiceTest()
        self.c.setUp()
        self.api, self.tool = self.c.api, self.c.tool
        self.file, _ = self.c.make_file()

    def execution(self, version=None):
        args = self.c.write_args(case_file_id=self.file['id'])
        if version is not None:
            args['version_id'] = version
        return self.tool('create_execution_set', args)['execution_set']

    def rows(self, parent):
        return self.api('exec/sets/' + str(parent['id']) + '/cases')

    def library(self):
        return self.api('case-files/' + str(self.file['id']) + '/items')

    def record(self, row, **fields):
        return self.tool('record_execution_result', self.c.write_args(
            case_id=row['id'], expected_updated_at=row['updated_at'], **fields))

    def test_execution_stays_in_its_owner_and_version_after_shared_content_updates(self):
        first = self.tool('create_version', self.c.write_args(name='8.9.0'))['id']
        second = self.tool('create_version', self.c.write_args(name='9.0.0'))['id']
        own = self.execution(first)
        other_owner = self.api('exec/sets/from-case-file', 'POST', {
            'case_file_id': self.file['id'], 'exec_version_id': first})
        later_version = self.execution(second)
        result = self.record(self.rows(own)[0], status='通过')
        self.assertEqual(result['ai_operations'], ['created', 'executed'])
        self.assertEqual(result['ai_execution_detail_ids'], [])
        self.assertEqual(self.library()[0]['ai_operations'], ['created'])
        for parent in (other_owner, later_version):
            self.assertEqual(self.rows(parent)[0]['ai_operations'], ['created'])
            self.assertEqual(self.rows(parent)[0]['ai_execution_detail_ids'], [])

        # A later shared content mutation must not broadcast the first owner's execution.
        item = self.library()[0]
        edited = self.tool('update_case_item', self.c.write_args(
            case_item_id=item['id'], expected_updated_at=item['updated_at'], changes={'title': '新的标题'}))
        self.assertEqual(edited['ai_operations'], ['created', 'modified'])
        self.assertEqual(self.rows(own)[0]['ai_operations'], ['created', 'modified', 'executed'])
        for parent in (other_owner, later_version):
            self.assertEqual(self.rows(parent)[0]['ai_operations'], ['created', 'modified'])
        # Rebinding through a regular browser edit also cannot copy execution into the library.
        own_row = self.rows(own)[0]
        patched = self.api('exec/cases/' + str(own_row['id']), 'PATCH', {
            'title': '人工编辑的新标题', 'ai_operations': [], 'ai_execution_detail_ids': ['forged']}, token=self.c.web)
        self.assertEqual(patched['ai_operations'], ['created', 'modified', 'executed'])
        self.assertEqual(patched['ai_execution_detail_ids'], [])
        self.assertEqual(self.library()[0]['ai_operations'], ['created', 'modified'])
        self.assertNotIn('executed', self.rows(other_owner)[0]['ai_operations'])

    def test_reuse_ids_only_mark_changed_child_and_survive_human_edits_and_restore(self):
        parent = self.execution()
        self.api('exec/sets/' + str(parent['id']), 'PATCH', {'reuse_enabled': True}, token=self.c.web)
        row = self.rows(parent)[0]
        details = [{'id': 'a', 'text': '皮肤A', 'status': '未执行'},
                   {'id': 'b', 'text': '皮肤B', 'status': '未执行'}]
        row = self.api('exec/cases/' + str(row['id']), 'PATCH', {'reuse_details': details}, token=self.c.web)
        unchanged = self.record(row, reuse_detail_id='a', status='未执行')
        self.assertEqual(unchanged['ai_operations'], ['created'])
        self.assertEqual(unchanged['ai_execution_detail_ids'], [])
        request = self.c.write_args(case_id=row['id'], expected_updated_at=unchanged['updated_at'],
                                    reuse_detail_id='a', status='通过', reuse_note='已实测')
        result = self.tool('record_execution_result', request)
        self.assertEqual(self.tool('record_execution_result', request), result)
        self.assertEqual(result['ai_execution_detail_ids'], ['a'])
        self.assertEqual(result['reuse_details'][1]['status'], '未执行')
        details = copy.deepcopy(result['reuse_details'])
        details[1]['status'] = '通过'
        human = self.api('exec/cases/' + str(row['id']), 'PATCH', {
            'reuse_details': details, 'ai_operations': [], 'ai_execution_detail_ids': []}, token=self.c.web)
        self.assertEqual(human['ai_operations'], ['created', 'executed'])
        self.assertEqual(human['ai_execution_detail_ids'], ['a'])
        forged = self.api('exec/cases/' + str(row['id']), 'PATCH', {
            'remark': '人工备注', 'ai_execution_detail_ids': ['a', 'b']}, token=self.c.web)
        self.assertEqual(forged['ai_execution_detail_ids'], ['a'])
        self.assertEqual(self.library()[0]['ai_operations'], ['created'])

        # A new child is a content operation and must not pick up sibling execution provenance.
        context = self.tool('get_execution_reuse_context', {'project_id': self.c.project, 'exec_set_id': parent['id']})
        self.tool('add_execution_reuse_presets', self.c.write_args(exec_set_id=parent['id'],
            expected_revision=context['revision'], items=[{'text': '皮肤C'}]))
        after = self.rows(parent)[0]
        self.assertEqual(after['ai_operations'], ['created', 'child_added', 'executed'])
        self.assertEqual(after['ai_execution_detail_ids'], ['a'])
        self.assertEqual(self.library()[0]['ai_operations'], ['created', 'child_added'])
        self.api('exec/sets/' + str(parent['id']) + '/archive', 'POST', {'reason': '保留执行来源'}, token=self.c.web)
        archived = self.tool('get_archive', {'project_id': self.c.project, 'exec_set_id': parent['id']})['items'][0]
        self.assertEqual(archived['ai_execution_detail_ids'], ['a'])
        restored = self.api('exec/archives/' + str(parent['id']) + '/restore', 'POST', {})
        restored_row = self.rows({'id': restored['restored_exec_set_id']})[0]
        self.assertEqual(restored_row['ai_operations'], after['ai_operations'])
        self.assertEqual(restored_row['ai_execution_detail_ids'], ['a'])
        self.assertEqual(restored_row['reuse_details'], after['reuse_details'])

    def test_child_provenance_rolls_back_with_failed_receipt(self):
        parent = self.execution()
        self.api('exec/sets/' + str(parent['id']), 'PATCH', {'reuse_enabled': True}, token=self.c.web)
        row = self.rows(parent)[0]
        row = self.api('exec/cases/' + str(row['id']), 'PATCH', {
            'reuse_details': [{'id': 'a', 'text': '皮肤A', 'status': '未执行'}]}, token=self.c.web)
        with closing(sqlite3.connect(self.c.db_file)) as db, db:
            db.execute("CREATE TRIGGER fail_scope_receipt BEFORE INSERT ON mcp_write_receipts BEGIN SELECT RAISE(ABORT, 'scope rollback'); END")
        try:
            self.tool('record_execution_result', self.c.write_args(case_id=row['id'],
                expected_updated_at=row['updated_at'], reuse_detail_id='a', status='通过'), error='CONFLICT')
        finally:
            with closing(sqlite3.connect(self.c.db_file)) as db, db:
                db.execute('DROP TRIGGER fail_scope_receipt')
        self.assertEqual(self.rows(parent)[0], row)
        self.assertEqual(self.library()[0]['ai_operations'], ['created'])

    def test_stale_library_flags_are_filtered_by_create_append_association_and_sync(self):
        item = self.library()[0]
        with closing(sqlite3.connect(self.c.db_file)) as db, db:
            db.execute('UPDATE case_items SET ai_operations=? WHERE id=?',
                       (json.dumps(['created', 'executed']), item['id']))
        parent = self.execution()
        self.assertEqual(self.rows(parent)[0]['ai_operations'], ['created'])
        direct = self.api('exec/sets/' + str(parent['id']) + '/cases', 'POST',
                          {'case_item_id': item['id']}, token=self.c.web, expected=201)
        self.assertEqual(direct['ai_operations'], ['created'])
        self.assertEqual(direct['ai_execution_detail_ids'], [])
        # A fully populated hand-created execution entry binds to an existing stale library row.
        bound = self.api('exec/sets/' + str(parent['id']) + '/cases', 'POST', {
            key: item[key] for key in ('module', 'title', 'priority', 'precondition', 'steps', 'expected')
        }, token=self.c.web, expected=201)
        self.assertEqual(bound['case_item_id'], item['id'])
        self.assertEqual(bound['ai_operations'], ['created'])
        self.assertEqual(self.library()[0]['ai_operations'], ['created'])

        extra = self.api('case-files/import', 'POST', {
            'project_id': self.c.project, 'file_name': '附加库',
            'items': [{'module': '补充', 'title': '附加检查', 'precondition': '已就绪',
                       'steps': '查看', 'expected': '正常', 'priority': 'P1'}]}, token=self.c.web, expected=201)
        extra_item = self.api('case-files/' + str(extra['id']) + '/items')[0]
        with closing(sqlite3.connect(self.c.db_file)) as db, db:
            db.execute('UPDATE case_items SET ai_operations=? WHERE id=?',
                       (json.dumps(['modified', 'executed']), extra_item['id']))
        appended = self.api('exec/sets/' + str(parent['id']) + '/cases/from-library', 'POST',
                            {'case_item_ids': [extra_item['id']]}, token=self.c.web, expected=201)[0]
        self.assertEqual(appended['ai_operations'], ['modified'])
        self.assertEqual(appended['ai_execution_detail_ids'], [])

        self.api('case-files/' + str(self.file['id']) + '/associations', 'POST', {
            'sub_case_file_id': extra['id'], 'selected_case_item_ids': [extra_item['id']]}, token=self.c.web, expected=201)
        version = self.tool('create_version', self.c.write_args(name='关联版本'))['id']
        associated = self.api('exec/sets/from-case-file', 'POST', {
            'case_file_id': self.file['id'], 'exec_version_id': version, 'association_enabled': True}, token=self.c.web)
        associated_rows = self.rows(associated)
        referenced = next(row for row in associated_rows if row['case_item_source_id'] == extra_item['id'])
        self.assertEqual(referenced['ai_operations'], ['modified'])
        self.assertEqual(referenced['ai_execution_detail_ids'], [])
        own = self.record(next(row for row in associated_rows if row['case_item_id'] == item['id']), status='通过')
        self.assertIn('executed', own['ai_operations'])
        changed = self.api('case-files/items/' + str(extra_item['id']), 'PATCH', {'title': '已修改的附加检查'}, token=self.c.web)
        self.assertIn('executed', changed['ai_operations'])  # Fixture remains a legacy dirty library row.
        self.api('exec/sets/' + str(associated['id']) + '/case-library-sync', 'POST', {}, token=self.c.web)
        after = self.rows(associated)
        self.assertEqual(next(row for row in after if row['id'] == own['id'])['ai_operations'], ['created', 'executed'])
        self.assertEqual(next(row for row in after if row['id'] == referenced['id'])['ai_operations'], ['modified'])
        self.assertEqual(next(row for row in after if row['id'] == own['id'])['ai_execution_detail_ids'], [])

    def test_an_unbound_executed_row_does_not_write_execution_back_when_added_to_library(self):
        parent = self.execution()
        blank = self.api('exec/sets/' + str(parent['id']) + '/cases', 'POST', {}, token=self.c.web, expected=201)
        marked = self.record(blank, status='通过')
        self.assertIsNone(marked['case_item_id'])
        added = self.api('exec/cases/' + str(blank['id']), 'PATCH', {
            'module': '新增', 'title': '人工完善后入库', 'priority': 'P1',
            'precondition': '就绪', 'steps': '查看', 'expected': '显示'}, token=self.c.web)
        self.assertIsNotNone(added['case_item_id'])
        self.assertEqual(added['ai_operations'], ['executed'])
        self.assertEqual(next(row for row in self.library() if row['id'] == added['case_item_id'])['ai_operations'], [])


if __name__ == '__main__':
    unittest.main()
