const { test, expect } = require('@playwright/test');

const base = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:8090';

async function openExecution(page, reuseEnabled) {
  const now = new Date().toISOString();
  const user = { id: 79, username: 'ai_execution_scope', role: 'user', level: 'member' };
  const project = { id: 9, name: '执行来源隔离', description: '' };
  const makeSet = (id, name) => ({
    id, name, project_id: project.id, version_id: 890, case_file_id: 501,
    status: 'active', reuse_enabled: reuseEnabled, reuse_presets: [],
    created_at: now, updated_at: now,
  });
  const sets = [makeSet(9790, '本次执行'), makeSet(9791, '另一个执行集')];
  const makeCase = (id, execSetId, aiOperations, aiDetailIds) => ({
    id, exec_set_id: execSetId, case_item_id: 101, module: '皮肤', title: '解锁皮肤',
    priority: 'P1', precondition: '', steps: '点击解锁', expected: '解锁成功',
    status: '未执行', remark: '', defect_links: [], order_no: 1,
    ai_operations: aiOperations, ai_execution_detail_ids: aiDetailIds,
    reuse_details: reuseEnabled ? [
      { id: 'skin-a', text: '皮肤A', note: '', status: '未执行', removed: false },
      { id: 'skin-b', text: '皮肤B', note: '', status: '未执行', removed: false },
      { id: 'removed-a', text: '已移除皮肤', note: '', status: '不适用', removed: true },
    ] : [],
    created_at: now, updated_at: now,
  });
  const cases = {
    9790: [makeCase(979001, 9790, ['created', 'executed'], ['skin-a', 'removed-a'])],
    9791: [makeCase(979101, 9791, [], [])],
  };
  const patches = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('http://localhost') || url.startsWith('http://127.0.0.1')) return route.fallback();
    return route.abort();
  });
  await page.route('**/api/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const respond = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/api/users/me') return respond(user);
    if (pathname === '/api/projects') return respond([project]);
    if (pathname === '/api/projects/9/versions') return respond([{ id: 890, name: '8.9.0' }]);
    if (pathname === '/api/exec/sets' && method === 'GET') {
      const status = new URL(route.request().url()).searchParams.get('status_filter');
      return respond(status === 'archived' ? [] : sets);
    }
    const caseListMatch = pathname.match(/^\/api\/exec\/sets\/(\d+)\/cases$/);
    if (caseListMatch && method === 'GET') return respond(cases[caseListMatch[1]] || []);
    const syncMatch = pathname.match(/^\/api\/exec\/sets\/(\d+)\/case-library-sync$/);
    if (syncMatch) return respond({ exec_set_id: Number(syncMatch[1]), case_file_id: 501,
      ever_changed: false, has_new_diff: false, should_auto_popup: false,
      summary: { added: 0, updated: 0, deleted: 0 }, diff: [] });
    const patchMatch = pathname.match(/^\/api\/exec\/cases\/(\d+)$/);
    if (patchMatch && method === 'PATCH') {
      const payload = route.request().postDataJSON();
      const row = Object.values(cases).flat().find((item) => item.id === Number(patchMatch[1]));
      patches.push({ caseId: row.id, payload });
      Object.assign(row, payload);
      return respond(row);
    }
    return respond([]);
  });
  await page.addInitScript(() => {
    localStorage.setItem('tap-auth-token', 'ai-execution-scope-token');
    sessionStorage.setItem('usecase-active-tab', 'tempexec');
  });
  await page.goto(base + '/case-exec.html?tab=tempexec');
  await page.waitForFunction(() => window.app && window.app._inited === true && window.app.tempExecApi);
  await page.evaluate(async () => {
    await window.app.tempExecApi.loadTempExecState();
    window.app.tempExecApi.setTempExecActive('9790');
  });
  await expect(page.locator('#tempExecView tr.case-row')).toHaveCount(1);
  return { patches, cases };
}

async function selectManualResult(page, locator, value) {
  const response = page.waitForResponse((item) => item.url().includes('/api/exec/cases/') && item.request().method() === 'PATCH');
  await locator.selectOption(value);
  await response;
}

test('复用AI执行只标实际子项，人工修改保留且另一个执行集不继承', async ({ page }) => {
  const { patches } = await openExecution(page, true);
  await expect(page.locator('#tempExecView td.ai-operations [data-ai-operation="executed"]')).toHaveCount(1);
  await page.locator('[data-temp-reuse-panel="9790"][data-index="0"]').click();
  const panel = page.locator('[data-temp-reuse-panel-container="9790"][data-index="0"]');
  const first = panel.locator('.reuse-entry[data-detail="skin-a"]');
  const sibling = panel.locator('.reuse-entry[data-detail="skin-b"]');
  await expect(first.locator('[data-ai-operation="executed"]')).toHaveText('AI执行');
  await expect(sibling.locator('[data-ai-operation]')).toHaveCount(0);
  await expect(panel.locator('.reuse-entry')).toHaveCount(2);
  await expect(panel.locator('.reuse-entry[data-detail="removed-a"]')).toHaveCount(0);
  await expect.poll(() => first.evaluate((entry) => {
    const status = entry.querySelector('select').getBoundingClientRect();
    const tag = entry.querySelector('.reuse-ai-execution').getBoundingClientRect();
    return tag.left >= status.right && Math.abs(tag.top + tag.height / 2 - status.top - status.height / 2) <= 1;
  })).toBe(true);

  const cacheIds = await page.evaluate(() => {
    const api = window.app.tempExecApi;
    const file = api.serializeSingleTempExecFile(api.getTempExecFile('9790'));
    return api.normalizeTempExecCases(file.cases, file.id)[0].aiExecutionDetailIds;
  });
  expect(cacheIds).toEqual(['skin-a', 'removed-a']);
  await selectManualResult(page, first.locator('select'), '通过');
  await selectManualResult(page, sibling.locator('select'), '通过');
  await expect(first.locator('[data-ai-operation="executed"]')).toHaveCount(1);
  await expect(sibling.locator('[data-ai-operation]')).toHaveCount(0);
  expect(patches).toHaveLength(2);
  patches.forEach((entry) => {
    expect(entry.payload).not.toHaveProperty('ai_operations');
    expect(entry.payload).not.toHaveProperty('ai_execution_detail_ids');
  });

  await page.evaluate(() => window.app.tempExecApi.setTempExecActive('9791'));
  await expect(page.locator('#tempExecView td.ai-operations')).toBeEmpty();
  await page.locator('[data-temp-reuse-panel="9791"][data-index="0"]').click();
  await expect(page.locator('[data-temp-reuse-panel-container="9791"] [data-ai-operation]')).toHaveCount(0);
  await page.evaluate(() => window.app.tempExecApi.setTempExecActive('9790'));
  await expect(page.locator('#tempExecView td.ai-operations [data-ai-operation="executed"]')).toHaveCount(1);
  await page.reload();
  await page.waitForFunction(() => window.app && window.app._inited === true && window.app.tempExecApi);
  await page.evaluate(() => window.app.tempExecApi.setTempExecActive('9790'));
  const expanded = page.locator('[data-temp-reuse-panel-container="9790"]');
  if (!await expanded.count()) await page.locator('[data-temp-reuse-panel="9790"][data-index="0"]').click();
  await expect(expanded.locator('.reuse-entry[data-detail="skin-a"] [data-ai-operation="executed"]')).toHaveCount(1);
  await expect(expanded.locator('.reuse-entry[data-detail="skin-b"] [data-ai-operation]')).toHaveCount(0);
});

test('普通用例人工执行不新增AI执行，已有实际AI来源在手改和刷新后保留', async ({ page }) => {
  await openExecution(page, false);
  await selectManualResult(page, page.locator('[data-temp-result="9790"]').first(), '通过');
  await expect(page.locator('#tempExecView td.ai-operations [data-ai-operation="executed"]')).toHaveCount(1);
  await page.evaluate(() => window.app.tempExecApi.setTempExecActive('9791'));
  await expect(page.locator('#tempExecView td.ai-operations')).toBeEmpty();
  await selectManualResult(page, page.locator('[data-temp-result="9791"]').first(), '通过');
  await expect(page.locator('#tempExecView td.ai-operations')).toBeEmpty();
  await page.reload();
  await page.waitForFunction(() => window.app && window.app._inited === true && window.app.tempExecApi);
  await page.evaluate(() => window.app.tempExecApi.setTempExecActive('9790'));
  await expect(page.locator('#tempExecView td.ai-operations [data-ai-operation="executed"]')).toHaveCount(1);
  await page.evaluate(() => window.app.tempExecApi.setTempExecActive('9791'));
  await expect(page.locator('#tempExecView td.ai-operations')).toBeEmpty();
});
