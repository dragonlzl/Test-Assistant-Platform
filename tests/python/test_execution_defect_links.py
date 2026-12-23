"""Exercise MCP defect links through HTTP with the harness's temporary SQLite database."""
import concurrent.futures
import json
import sqlite3
import unittest
from contextlib import closing

import test_mcp_service as harness


RECORD = 'record_execution_result'
FIRST = 'https://tracker.test/issues/1?view=full#details'
SECOND = 'http://tracker.test/issues/2'
BARE = 'tracker.test/issues/3'


class ExecutionDefectLinksTest(unittest.TestCase):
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
        parent = self.tool('create_execution_set', self.c.write_args(case_file_id=self.file['id']))['execution_set']
        self.target = {'project_id': self.c.project, 'exec_set_id': parent['id']}
        self.set_path = 'exec/sets/' + str(parent['id'])
        self.row = self.read()

    def read(self):
        return self.tool('get_execution_cases', self.target)['items'][0]

    def args(self, row, **fields):
        return self.c.write_args(case_id=row['id'], expected_updated_at=row['updated_at'], **fields)

    def assert_result_unchanged(self, before, after):
        for key in ('status', 'executor_id', 'actual_result', 'remark', 'failure_evidence',
                    'ai_operations', 'ai_execution_detail_ids'):
            self.assertEqual(before[key], after[key], key)

    def test_schema_legacy_field_result_and_replace_clear(self):
        catalog = self.c.rpc('tools/list')[1]['result']['tools']
        tool = next(t for t in catalog if t['name'] == RECORD)
        schema = tool['inputSchema']
        field = schema['properties']['defect_links']
        self.assertEqual(field['type'], 'array')
        self.assertIn('defect_links', tool['description'])
        self.assertIn('替换', field['description'])
        self.assertIn([], field['examples'])
        self.assertIn('defect_link', schema['properties'])
        self.assertNotIn('status', schema['required'])
        legacy = self.tool(RECORD, self.args(self.row, status='通过', defect_link=SECOND))
        self.assertEqual(legacy['defect_link'], SECOND)
        legacy = self.tool(RECORD, self.args(legacy, status='阻塞'))
        self.assertEqual(self.read()['defect_link'], SECOND)
        row = self.tool(RECORD, self.args(legacy, status='失败', actual_result='登录后未进入首页。',
                        defect_links=['  ' + FIRST + ' ', {'id': 'bug2', 'url': SECOND + ' '},
                                      {'url': FIRST}, {'url': BARE}, SECOND]))
        links = row['defect_links']
        self.assertEqual([item['url'] for item in links], [FIRST, SECOND, BARE])
        self.assertEqual(links[1]['id'], 'bug2')
        self.assertTrue(all(item['id'] for item in links))
        self.assertEqual(len({item['id'] for item in links}), 3)
        self.assertIsNone(row['defect_link'])
        self.assertEqual(len(row['failure_evidence']), 1)
        self.assertEqual(self.read()['defect_links'], links)
        self.assertEqual(self.api(self.set_path + '/cases', token=self.c.web)[0]['defect_links'], links)
        replaced = self.tool(RECORD, self.args(row, defect_links=[BARE, FIRST]))
        self.assertEqual(replaced['defect_links'], [links[2], links[0]])
        self.assert_result_unchanged(row, replaced)
        passed = self.tool(RECORD, self.args(replaced, status='通过'))
        self.assertEqual(passed['defect_links'], replaced['defect_links'])
        cleared = self.tool(RECORD, self.args(passed, defect_links=[]))
        self.assert_result_unchanged(passed, cleared)
        self.assertEqual(self.read()['defect_links'], [])
        self.assertIsNone(self.read()['defect_link'])

    def test_link_only_replay_conflicts_history_and_audit(self):
        args = self.args(self.row, defect_links=[FIRST])
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            saved, replay, other = pool.map(lambda _: self.tool(RECORD, args), range(3))
        self.assertEqual(saved, replay)
        self.assertEqual(saved, other)
        self.tool(RECORD, {**args, 'defect_links': [SECOND]}, error='CONFLICT')
        self.tool(RECORD, self.args(self.row, defect_links=[]), error='CONFLICT')
        current = self.read()
        self.assertEqual(self.tool(RECORD, self.args(current, defect_links=[FIRST, FIRST])), current)
        self.assert_result_unchanged(self.row, current)
        self.assertEqual(current['defect_links'], saved['defect_links'])
        with closing(sqlite3.connect(self.c.db_file)) as db:
            history = db.execute('SELECT field_changed, new_value, changed_by FROM exec_case_history '
                                 'WHERE exec_case_id=?', (current['id'],)).fetchall()
            logs = db.execute("SELECT detail FROM operation_logs WHERE action='update_exec_case' "
                              "AND target_type='exec_case' AND target_id=? AND user_id=?",
                              (current['id'], self.c.user)).fetchall()
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0][0], 'defect_links')
        self.assertEqual(json.loads(history[0][1]), saved['defect_links'])
        self.assertEqual(history[0][2], self.c.user)
        self.assertEqual(len(logs), 1)
        detail = json.loads(logs[0][0])
        self.assertEqual(detail['changed_fields'], ['defect_links'])
        self.assertTrue(detail['links_only'])
        self.assertFalse(detail['result_only'])
        self.assertNotIn('status', detail)

    def test_invalid_inputs_and_readonly_leave_existing_links_untouched(self):
        self.tool(RECORD, self.args(self.row, defect_links=[FIRST]))
        row = self.read()
        invalid = (None, FIRST, [None], [1], [{}], [{'url': 1}], [{'url': FIRST, 'id': []}],
                   [{'id': 'same', 'url': FIRST}, {'id': 'same', 'url': SECOND}],
                   [' '], ['not a link'], ['https://'], ['https://:8080'], ['http://example.org:65536'],
                   ['https://.'], [FIRST + 'x' * 2048], [{'url': FIRST, 'title': 'unsupported'}],
                   ['ftp://tracker.test/1'], [SECOND, 'javascript:alert(1)'])
        for links in invalid:
            with self.subTest(links=links):
                self.tool(RECORD, self.args(row, status='通过', defect_links=links), error='INVALID_ARGUMENT')
        for fields in ({}, {'defect_link': FIRST}, {'defect_link': FIRST, 'defect_links': [], 'status': '通过'},
                       {'defect_link': 'https://', 'status': '通过'}, {'status': None, 'defect_links': []},
                       {'status': '失败', 'defect_links': [SECOND]},
                       {'defect_links': [], 'reuse_detail_id': 'a'}, {'defect_links': [], 'remark': '备注'},
                       {'defect_links': [], 'actual_result': '已显示'}, {'defect_links': [], 'reuse_note': '备注'},
                       {'defect_links': [], 'failure_evidence': {'reason': '登录后未进入首页。'}}):
            with self.subTest(fields=fields):
                self.tool(RECORD, self.args(row, **fields), error='INVALID_ARGUMENT')
        readonly = self.api('mcp-tokens', 'POST', {'name': 'links-readonly', 'read_only': True},
                            token=self.c.web, expected=201)['token']
        self.assertNotIn(RECORD, [t['name'] for t in self.c.rpc('tools/list', token=readonly)[1]['result']['tools']])
        self.tool(RECORD, self.args(row, defect_links=[]), token=readonly, error='PERMISSION_DENIED')
        self.assertEqual(self.read(), row)

    def test_no_writes_to_another_owner_or_shared_case_and_recheck_on_replay(self):
        other = self.api('exec/sets/from-case-file', 'POST', {'case_file_id': self.file['id']})
        path = 'exec/sets/' + str(other['id']) + '/cases'
        other_row = self.api(path)[0]
        self.tool(RECORD, self.args(other_row, defect_links=[FIRST]), error='PERMISSION_DENIED')
        item = self.api('case-files/' + str(self.file['id']) + '/items')[0]
        self.tool('update_case_item', self.c.write_args(case_item_id=item['id'],
                  expected_updated_at=item['updated_at'], changes={'defect_links': [FIRST]}), error='INVALID_ARGUMENT')
        args = self.args(self.row, defect_links=[FIRST])
        self.tool(RECORD, args)
        self.assertEqual(self.api(path)[0], other_row)
        self.assertEqual(self.api('case-files/' + str(self.file['id']) + '/items')[0], item)
        self.api('users/assign-projects', 'POST', {'user_id': self.c.user, 'project_ids': []})
        self.tool(RECORD, args, error='PERMISSION_DENIED')

    def test_reuse_general_and_detail_links_are_independent_through_archive_restore(self):
        self.api(self.set_path, 'PATCH', {'reuse_enabled': True}, token=self.c.web)
        details = [{'id': 'a', 'text': 'A', 'status': '不适用', 'statusOrigin': 'auto-applicability',
                    'statusOriginProfile': 'profile-a', 'note': '保留备注'},
                   {'id': 'b', 'text': 'B', 'status': '未执行', 'defectLinks': [{'id': 'b1', 'url': SECOND}]},
                   {'id': 'removed', 'text': 'C', 'status': '未执行', 'removed': True}]
        self.api('exec/cases/' + str(self.row['id']), 'PATCH', {'reuse_details': details}, token=self.c.web)
        row = self.read()
        for fields in ({'status': '通过'}, {'reuse_detail_id': 'missing'}, {'reuse_detail_id': 'removed'}):
            self.tool(RECORD, self.args(row, defect_links=[FIRST], **fields), error='INVALID_ARGUMENT')
        main = self.tool(RECORD, self.args(row, defect_links=[FIRST]))
        self.assertEqual(main['reuse_details'], details)
        self.assertEqual(main['defect_links'][0]['url'], FIRST)
        revision = self.tool('get_execution_reuse_context', self.target)['revision']
        child = self.tool(RECORD, self.args(main, reuse_detail_id='a', defect_links=[BARE, BARE]))
        self.assertNotEqual(self.tool('get_execution_reuse_context', self.target)['revision'], revision)
        self.tool('quick_execute_reuse', self.c.write_args(exec_set_id=self.target['exec_set_id'],
                  expected_revision=revision), error='CONFLICT')
        self.assert_result_unchanged(row, child)
        self.assertEqual(child['defect_links'], main['defect_links'])
        links = child['reuse_details'][0]['defectLinks']
        self.assertEqual([item['url'] for item in links], [BARE])
        self.assertEqual(child['reuse_details'], [{**details[0], 'defectLinks': links}, *details[1:]])
        cleared = self.tool(RECORD, self.args(child, reuse_detail_id='a', defect_links=[]))
        self.assertEqual(cleared['reuse_details'][0]['defectLinks'], [])
        failed = self.tool(RECORD, self.args(cleared, status='失败', reuse_detail_id='a',
                           actual_result='点击登录后没有响应。', defect_links=[SECOND, FIRST]))
        self.assertEqual(failed['status'], '失败')
        self.assertEqual(failed['failure_evidence'][0]['reuse_detail_id'], 'a')
        self.assertEqual(failed['ai_execution_detail_ids'], ['a'])
        self.assertNotIn('statusOrigin', failed['reuse_details'][0])
        self.assertEqual([item['url'] for item in failed['reuse_details'][0]['defectLinks']], [SECOND, FIRST])
        self.assertEqual(failed['reuse_details'][1:], details[1:])
        self.assertEqual(self.read()['reuse_details'], failed['reuse_details'])
        self.api(self.set_path + '/archive', 'POST', {'reason': '保留失败记录'}, token=self.c.web)
        archived = self.tool('get_archive', self.target)['items'][0]
        self.tool(RECORD, self.args(archived, defect_links=[]), error='INVALID_ARGUMENT')
        restored = self.api('exec/archives/' + str(self.target['exec_set_id']) + '/restore', 'POST', {})
        copied = self.api('exec/sets/' + str(restored['restored_exec_set_id']) + '/cases', token=self.c.web)[0]
        for saved in (archived, copied):
            self.assertEqual(saved['defect_links'], main['defect_links'])
            self.assertEqual(saved['reuse_details'], failed['reuse_details'])

    def test_receipt_failure_rolls_back_result_links_evidence_and_history(self):
        args = self.args(self.row, status='失败', actual_result='登录后未进入首页。', defect_links=[FIRST])
        with closing(sqlite3.connect(self.c.db_file)) as db, db:
            db.execute("CREATE TRIGGER fail_links_receipt BEFORE INSERT ON mcp_write_receipts "
                       "BEGIN SELECT RAISE(ABORT, 'test receipt failure'); END")
        try:
            self.tool(RECORD, args, error='CONFLICT')
        finally:
            with closing(sqlite3.connect(self.c.db_file)) as db, db:
                db.execute('DROP TRIGGER fail_links_receipt')
        self.assertEqual(self.read(), self.row)
        with closing(sqlite3.connect(self.c.db_file)) as db:
            self.assertIsNone(db.execute('SELECT 1 FROM exec_case_history WHERE exec_case_id=?',
                                         (self.row['id'],)).fetchone())
        self.assertEqual(self.tool(RECORD, args)['defect_links'][0]['url'], FIRST)
