const { test, expect } = require('@playwright/test');

const base = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:8090';
const viewer = '#tempExecXmindStructureViewer';
const statuses = ['通过', '失败', '阻塞', '不适用', '未执行'];

function makeFile(reuse) {
  const cases = [
    { module: '技能', title: '怪弹效果删除', steps: '吞噬怪物A', expected: '不产生怪弹A' },
    { module: '技能', title: '怪弹效果删除', steps: '吞噬怪物B', expected: '不产生怪弹B' },
    { module: '存档', title: '旧档兼容', steps: '读取旧档', expected: '保留存档数据' },
  ].map((item, index) => Object.assign({
    priority: 'P1', preconditions: '使用技能', actual: '未执行', remark: '保留备注', defectLinks: [],
    reuseDetails: reuse ? [
      { id: 'a-' + index, presetId: 'preset-a', text: '皮肤A', status: index === 0 ? '通过' : '未执行', note: '保留子项备注', removed: false },
      { id: 'b-' + index, presetId: 'preset-b', text: '皮肤B', status: '失败', note: '', removed: false },
    ] : [],
  }, item));
  return {
    id: 'xmind-execution', name: '狼人技能执行', cases, reuseEnabled: Boolean(reuse),
    reusePresets: reuse ? [{ id: 'preset-a', text: '皮肤A' }, { id: 'preset-b', text: '皮肤B' }] : [],
  };
}

async function setup(page, file, otherFiles = [], focusIds = []) {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return route.abort();
    if (url.pathname.startsWith('/api/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    return route.fallback();
  });
  await page.addInitScript((data) => {
    localStorage.setItem('tap-e2e-skip-auth', '1');
    localStorage.removeItem('tap-auth-token');
    if (!localStorage.getItem('xmind-execution-seeded')) {
      localStorage.setItem('usecase-temp-exec-v1', JSON.stringify({ files: [data.file].concat(data.otherFiles), versions: [], activeId: data.file.id }));
      localStorage.setItem('tempexec-focus-v1', JSON.stringify(data.focusIds));
      localStorage.setItem('xmind-execution-seeded', '1');
    }
  }, { file, otherFiles, focusIds });
  await page.goto(base + '/case-exec.html');
  await page.waitForFunction(() => window.app && window.app._inited && window.app.tempExecApi);
  await page.evaluate((id) => window.app.tempExecApi.setTempExecActive(id), file.id);
  await openMap(page);
}

async function openMap(page) {
  await page.locator('#tempExecXmindViewBtn').click();
  await expect(page.locator(viewer + ' me-tpc').first()).toBeVisible();
}

function node(page, topic) {
  return page.locator(viewer + ' me-tpc').filter({ has: page.getByText(topic, { exact: true }) }).first();
}

function badge(page, topic) {
  return node(page, topic).locator('.xmind-execution-badge');
}

async function readAppearance(page) {
  return page.locator(viewer).evaluate((el) => ({
    text: Array.from(el.querySelectorAll('me-tpc > .text')).map((text) => ({
      topic: text.textContent,
      color: getComputedStyle(text).color,
      background: getComputedStyle(text).backgroundColor,
    })),
    strokes: Array.from(el.querySelectorAll('svg.subLines path, svg.lines path')).map((path) => path.getAttribute('stroke')),
  }));
}

async function openNodeMenu(page, topic) {
  const search = page.locator(viewer + ' [data-mind-search-input]');
  await search.fill(topic);
  await expect(node(page, topic)).toHaveClass(/xmind-search-active/);
  await node(page, topic).click({ button: 'right' });
  const menu = page.locator('.xmind-node-context-menu.is-open');
  await expect(menu).toBeVisible();
  return menu;
}

async function execute(page, topic, label) {
  const menu = await openNodeMenu(page, topic);
  await menu.getByRole('button', { name: label, exact: true }).click();
  await expect(page.locator(viewer + ' .xmind-execution-message')).toContainText('已更新');
}

async function readCases(page, id) {
  return page.evaluate((fileId) => window.app.tempExecApi.getTempExecFile(fileId || 'xmind-execution').cases, id);
}

function contextRow(page, label) {
  return page.locator(viewer + ' .xmind-execution-row[title="' + label + '"]');
}

function focusFile(page, name) {
  return page.locator(viewer + ' .xmind-focus-panel').getByTitle(name, { exact: true });
}

function makeFocusFile(id, name, reuse) {
  return Object.assign(makeFile(reuse), { id, name });
}

async function expectCurrentFile(page, file) {
  await expect(page.locator('#xmindStructureDrawerTitle')).toHaveText('XMind 用例结构 - ' + file.name);
  await expect(node(page, file.name)).toBeVisible();
  await expect(focusFile(page, file.name)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tempExecView table')).toHaveAttribute('data-resizable-id', 'temp-exec-' + file.id);
  expect(await page.evaluate(() => window.app.state.tempExecActiveId)).toBe(file.id);
}

function resultHeader(page, status) {
  return page.locator(viewer + ' [data-xmind-execution-locate="' + status + '"]');
}

async function openResultLinks(page, topic) {
  await page.locator(viewer + ' [data-mind-search-input]').fill(topic);
  await expect(node(page, topic)).toHaveClass(/xmind-search-active/);
  await badge(page, topic).click({ button: 'right' });
  const menu = page.locator('.xmind-node-context-menu.is-open');
  await expect(menu.getByRole('button')).toHaveCount(1);
  await menu.getByRole('button', { name: '添加链接', exact: true }).click();
  return page.getByRole('dialog', { name: '执行结果链接', exact: true });
}

async function fillResultLinks(dialog, links) {
  await dialog.getByRole('textbox').first().fill(links[0]);
  for (const link of links.slice(1)) {
    await dialog.getByRole('button', { name: '＋ 添加更多链接' }).click();
    await dialog.getByRole('textbox').last().fill(link);
  }
}

test('结果链接支持多条草稿、打开、校验、保存气泡和取消编辑', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await setup(page, makeFile(false));
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  const before = await readCases(page);
  let dialog = await openResultLinks(page, '不产生怪弹A');
  await fillResultLinks(dialog, ['https://issues.example.com/BUG-123', 'wiki.example.com/evidence']);
  expect(await readCases(page)).toEqual(before);
  await page.evaluate(() => { window.__openedResultLinks = []; window.open = (...args) => window.__openedResultLinks.push(args); });
  await dialog.locator('[data-result-link-open]').last().click();
  expect(await page.evaluate(() => window.__openedResultLinks)).toEqual([['https://wiki.example.com/evidence', '_blank', 'noopener,noreferrer']]);
  await dialog.getByRole('textbox').first().fill('javascript:alert(1)');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('第 1 条链接无效');
  expect(await readCases(page)).toEqual(before);
  await dialog.getByRole('textbox').first().fill('https://issues.example.com/BUG-123');
  await page.screenshot({ path: testInfo.outputPath('result-links-dialog-light.png') });
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveText('2');
  await page.screenshot({ path: testInfo.outputPath('result-links-badges.png') });
  const saved = await readCases(page);
  expect(saved[0].defectLinks.map((link) => link.url)).toEqual(['https://issues.example.com/BUG-123', 'wiki.example.com/evidence']);
  expect(saved[0].actual).toBe('未执行');
  expect(saved.slice(1)).toEqual(before.slice(1));
  await badge(page, '不产生怪弹A').click();
  dialog = page.getByRole('dialog', { name: '执行结果链接' });
  await expect(dialog.getByRole('textbox')).toHaveCount(2);
  await dialog.locator('[data-result-link-remove]').first().click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await readCases(page)).toEqual(saved);
  await badge(page, '不产生怪弹A').focus();
  await page.keyboard.press('Enter');
  dialog = page.getByRole('dialog', { name: '执行结果链接' });
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-result-link-remove]').first().click();
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveText('1');
  await page.locator('#closeXmindStructureDrawerBtn').click();
  await page.locator('[data-temp-defect-toggle][data-index="0"]').click();
  await expect(page.locator('[data-temp-defect-link][data-index="0"]')).toHaveValue('wiki.example.com/evidence');
});

test('复用结果链接按子项切换，列表展开后在子项下方展示并共享编辑面板', async ({ page }, testInfo) => {
  const file = makeFile(true);
  file.cases[0].defectLinks = [{ id: 'common', url: 'https://common.example.com' }];
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await contextRow(page, '皮肤A').click();
  let dialog = await openResultLinks(page, '不产生怪弹A');
  await expect(dialog.locator('.result-links-scope')).toHaveText('皮肤A');
  await fillResultLinks(dialog, ['https://a.example.com/1', 'https://a.example.com/2']);
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveText('2');
  await contextRow(page, '皮肤B').click();
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveCount(0);
  dialog = await openResultLinks(page, '不产生怪弹A');
  await expect(dialog.locator('.result-links-scope')).toHaveText('皮肤B');
  await fillResultLinks(dialog, ['https://b.example.com/1']);
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveText('1');
  await contextRow(page, '皮肤A').click();
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveText('2');
  await page.locator('#closeXmindStructureDrawerBtn').click();
  const row = page.locator('[data-temp-case-row][data-index="0"]');
  const rowHeight = (await row.boundingBox()).height;
  await expect(row.locator('td.defect > *')).toHaveCount(1);
  await expect(row.locator('[data-temp-result-links]')).toHaveCount(0);
  await row.locator('[data-temp-reuse-panel]').click();
  const panel = page.locator('[data-temp-reuse-panel-container][data-index="0"]');
  const aEntry = panel.locator('.reuse-entry[data-detail="a-0"]');
  const bEntry = panel.locator('.reuse-entry[data-detail="b-0"]');
  await expect(aEntry.locator('.reuse-result-link')).toHaveCount(2);
  await expect(bEntry.locator('.reuse-result-link')).toHaveText('https://b.example.com/1↗');
  const linkButton = panel.locator('[data-temp-reuse-links]');
  const addButton = panel.locator('[data-temp-reuse-add]');
  const linkBox = await linkButton.boundingBox();
  const addBox = await addButton.boundingBox();
  expect(linkBox.x + linkBox.width).toBeLessThan(addBox.x);
  expect(Math.abs(linkBox.y - addBox.y)).toBeLessThan(1);
  expect(await linkButton.evaluate((el) => el.className)).toBe(await addButton.evaluate((el) => el.className));
  await linkButton.click();
  dialog = page.getByRole('dialog', { name: '执行结果链接' });
  await expect(dialog.locator('[data-result-links-target] strong')).toHaveText(['皮肤A', '皮肤B']);
  await dialog.locator('[data-result-links-target="1"]').click();
  dialog = page.getByRole('dialog', { name: '执行结果链接' });
  await expect(dialog.locator('.result-links-scope')).toHaveText('皮肤B');
  await dialog.getByRole('textbox').fill('https://b.example.com/updated');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(bEntry.locator('.reuse-result-link')).toHaveAttribute('href', 'https://b.example.com/updated');
  const aLinks = aEntry.getByRole('button', { name: '编辑皮肤A的缺陷链接', exact: true });
  await page.locator('[data-temp-reuse-status][data-detail="a-0"]').selectOption('阻塞');
  await expect(aEntry.locator('.reuse-result-link')).toHaveCount(2);
  await page.locator('[data-temp-reuse-text][data-detail="a-0"]').fill('皮肤A更新');
  await page.locator('[data-temp-reuse-text][data-detail="a-0"]').blur();
  await expect(aEntry.getByRole('button', { name: '编辑皮肤A更新的缺陷链接', exact: true })).toBeVisible();
  await page.locator('[data-temp-reuse-text][data-detail="a-0"]').fill('皮肤A');
  await page.locator('[data-temp-reuse-text][data-detail="a-0"]').blur();
  await page.locator('[data-temp-reuse-status][data-detail="a-0"]').selectOption('通过');
  await aLinks.click();
  await expect(page.getByRole('dialog', { name: '执行结果链接' }).getByRole('textbox')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.screenshot({ path: testInfo.outputPath('result-links-under-reuse-items.png'), fullPage: true });
  await row.locator('[data-temp-reuse-panel]').click();
  expect(Math.abs((await row.boundingBox()).height - rowHeight)).toBeLessThan(1);
  await expect(page.locator('.reuse-result-links:visible')).toHaveCount(0);
  await row.locator('[data-temp-defect-toggle]').click();
  await expect(page.locator('[data-temp-defect-link][data-index="0"]')).toHaveValue('https://common.example.com');
  const saved = (await readCases(page))[0];
  expect(saved.defectLinks.map((link) => link.url)).toEqual(['https://common.example.com']);
  expect(saved.reuseDetails.map((detail) => detail.defectLinks.map((link) => link.url))).toEqual([
    ['https://a.example.com/1', 'https://a.example.com/2'], ['https://b.example.com/updated'],
  ]);
  expect(saved.reuseDetails.map((detail) => detail.status)).toEqual(['通过', '失败']);
  await page.reload();
  await page.waitForFunction(() => window.app && window.app._inited && window.app.tempExecApi);
  await page.evaluate(() => window.app.tempExecApi.setTempExecActive('xmind-execution'));
  expect((await readCases(page))[0].reuseDetails).toEqual(saved.reuseDetails);
  await openMap(page);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await contextRow(page, '皮肤B').click();
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveText('1');
  await page.locator(viewer + ' [data-mind-search-input]').fill('不产生怪弹A');
  await badge(page, '不产生怪弹A').click();
  dialog = page.getByRole('dialog', { name: '执行结果链接' });
  await expect(dialog.getByRole('textbox')).toHaveValue('https://b.example.com/updated');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.screenshot({ path: testInfo.outputPath('result-links-dialog-dark.png') });
  await dialog.locator('[data-result-link-remove]').click();
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveCount(0);
  await contextRow(page, '皮肤A').click();
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveText('2');
});

test('列表展开区缺陷链接按钮可为指定子项添加多条链接，排除移除子项且保持主行紧凑', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const file = makeFile(true);
  file.cases[0].reuseDetails.push({ id: 'removed', text: '已移除子项', status: '失败', removed: true, defectLinks: [{ id: 'removed-link', url: 'https://removed.example.com' }] });
  file.cases[1].reuseDetails = [];
  await setup(page, file);
  await page.locator('#closeXmindStructureDrawerBtn').click();
  const row = page.locator('[data-temp-case-row][data-index="0"]');
  await expect(row.locator('[data-temp-defect-toggle]')).toHaveText('缺陷链接');
  await expect(row.locator('[data-temp-defect-toggle]')).not.toHaveClass(/filled/);
  const beforeHeight = (await row.boundingBox()).height;
  await row.locator('[data-temp-reuse-panel]').click();
  let panel = page.locator('[data-temp-reuse-panel-container][data-index="0"]');
  await expect(panel.locator('.reuse-result-links')).toHaveCount(0);
  await panel.getByRole('button', { name: '缺陷链接', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: '执行结果链接' });
  await expect(dialog.locator('[data-result-links-target] strong')).toHaveText(['皮肤A', '皮肤B']);
  await dialog.locator('[data-result-links-target="1"]').click();
  await fillResultLinks(dialog, ['https://issues.example.com/BUG-456', 'https://issues.example.com/very-long-path/' + 'a'.repeat(180)]);
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  const bEntry = panel.locator('.reuse-entry[data-detail="b-0"]');
  await expect(bEntry.locator('.reuse-result-link')).toHaveCount(2);
  await expect(row.locator('[data-temp-defect-toggle]')).toHaveText('链接已填');
  await expect(row.locator('[data-temp-defect-toggle]')).toHaveClass(/filled/);
  await row.locator('[data-temp-defect-toggle]').click();
  const commonPanel = page.locator('[data-temp-defect-panel][data-index="0"]');
  await expect(commonPanel).toBeVisible();
  await expect(commonPanel.locator('.reuse-empty')).toHaveCount(0);
  await expect(commonPanel.getByRole('button', { name: '＋ 添加通用链接' })).toBeVisible();
  await row.locator('[data-temp-defect-toggle]').click();
  await expect(panel).toHaveCount(0);
  await row.locator('[data-temp-reuse-panel]').click();
  await expect(panel.locator('.reuse-entry[data-detail="a-0"] .reuse-result-links')).toHaveCount(0);
  const subitemBox = await bEntry.locator('input').first().boundingBox();
  const linksBox = await bEntry.locator('.reuse-result-links').boundingBox();
  expect(linksBox.y).toBeGreaterThanOrEqual(subitemBox.y + subitemBox.height);
  expect(await bEntry.locator('.reuse-result-link').last().evaluate((el) => el.clientWidth <= 340)).toBe(true);
  await expect(bEntry.locator('.reuse-result-link').first()).toHaveAttribute('target', '_blank');
  await expect(bEntry.locator('.reuse-result-link').first()).toHaveAttribute('rel', 'noopener noreferrer');
  await page.screenshot({ path: testInfo.outputPath('reuse-links-expanded-light.png'), fullPage: true });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.screenshot({ path: testInfo.outputPath('reuse-links-expanded-dark.png'), fullPage: true });
  await bEntry.getByRole('button', { name: '编辑皮肤B的缺陷链接' }).click();
  dialog = page.getByRole('dialog', { name: '执行结果链接' });
  await expect(dialog.locator('.result-links-scope')).toHaveText('皮肤B');
  await dialog.locator('[data-result-link-remove]').first().click();
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(bEntry.locator('.reuse-result-link')).toHaveCount(1);
  await row.locator('[data-temp-reuse-panel]').click();
  expect(Math.abs((await row.boundingBox()).height - beforeHeight)).toBeLessThan(1);
  await expect(row.locator('[data-temp-defect-toggle]')).toHaveText('链接已填');
  await expect(row.locator('[data-temp-defect-toggle]')).toHaveClass(/filled/);
  await expect(row.locator('td.defect > *')).toHaveCount(1);
  await page.locator('[data-temp-case-row][data-index="1"] [data-temp-reuse-panel]').click();
  panel = page.locator('[data-temp-reuse-panel-container][data-index="1"]');
  await expect(panel.getByRole('button', { name: '缺陷链接', exact: true })).toBeDisabled();
  await openMap(page);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await contextRow(page, '皮肤B').click();
  await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveText('1');
  await page.locator('#closeXmindStructureDrawerBtn').click();
  await row.locator('[data-temp-reuse-panel]').click();
  await bEntry.getByRole('button', { name: '编辑皮肤B的缺陷链接' }).click();
  dialog = page.getByRole('dialog', { name: '执行结果链接' });
  await dialog.locator('[data-result-link-remove]').click();
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(row.locator('[data-temp-defect-toggle]')).toHaveText('缺陷链接');
  await expect(row.locator('[data-temp-defect-toggle]')).not.toHaveClass(/filled/);
});

test('外部缺陷链接按钮同步展开收起有链接的复用实际结果，并支持批量选择', async ({ page }) => {
  const file = makeFile(true);
  file.cases[0].reuseDetails[1].defectLinks = [{ id: 'b-link', url: 'https://b.example.com/issue' }];
  file.cases[1].defectLinks = [{ id: 'common', url: 'https://common.example.com/issue' }];
  file.cases[2].reuseDetails[0].removed = true;
  file.cases[2].reuseDetails[0].defectLinks = [{ id: 'removed-link', url: 'https://removed.example.com' }];
  file.cases[2].reuseDetails[1].defectLinks = [{ id: 'empty-link', url: '  ' }];
  await setup(page, file);
  await page.locator('#closeXmindStructureDrawerBtn').click();
  const before = await readCases(page);
  const rows = [0, 1, 2].map((index) => page.locator('[data-temp-case-row][data-index="' + index + '"]'));
  const panel = (index) => page.locator('[data-temp-reuse-panel-container][data-index="' + index + '"]');
  const common = (index) => page.locator('[data-temp-defect-panel][data-index="' + index + '"]');
  await expect(panel(0)).toHaveCount(0);
  await rows[0].locator('[data-temp-defect-toggle]').click();
  await expect(common(0)).toBeVisible();
  await expect(panel(0)).toBeVisible();
  await expect(panel(0).locator('.reuse-entry[data-detail="b-0"] .reuse-result-link')).toHaveAttribute('href', 'https://b.example.com/issue');
  await rows[0].locator('[data-temp-defect-toggle]').click();
  await expect(common(0)).not.toBeVisible();
  await expect(panel(0)).toHaveCount(0);
  await rows[0].locator('[data-temp-reuse-panel]').click();
  await expect(panel(0)).toBeVisible();
  await rows[0].locator('[data-temp-defect-toggle]').click();
  await expect(panel(0)).toBeVisible();
  await rows[0].locator('[data-temp-defect-toggle]').click();
  await expect(common(0)).not.toBeVisible();
  await expect(panel(0)).toHaveCount(0);
  await rows[0].locator('[data-temp-defect-toggle]').click();
  await expect(panel(0)).toBeVisible();
  await rows[1].locator('[data-temp-defect-toggle]').click();
  await expect(common(1)).toBeVisible();
  await expect(panel(1)).toHaveCount(0);
  await rows[2].locator('[data-temp-defect-toggle]').click();
  await expect(common(2)).toBeVisible();
  await expect(panel(2)).toHaveCount(0);
  await rows[0].locator('[data-temp-select]').check();
  await rows[1].locator('[data-temp-select]').check();
  await rows[1].locator('[data-temp-defect-toggle]').click();
  await expect(common(0)).not.toBeVisible();
  await expect(common(1)).not.toBeVisible();
  await expect(panel(0)).toHaveCount(0);
  await expect(panel(1)).toHaveCount(0);
  await rows[1].locator('[data-temp-defect-toggle]').click();
  await expect(common(0)).toBeVisible();
  await expect(common(1)).toBeVisible();
  await expect(panel(0)).toBeVisible();
  await expect(panel(1)).toHaveCount(0);
  expect(await readCases(page)).toEqual(before);
});

test('重复结构和折叠结果先选择具体用例，链接仅保存到所选用例', async ({ page }) => {
  const file = makeFile(false);
  file.cases = Array.from({ length: 3 }, () => Object.assign({}, file.cases[0]));
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  let dialog = await openResultLinks(page, '不产生怪弹A');
  await expect(dialog.locator('[data-result-links-target]')).toHaveCount(3);
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
  await dialog.locator('[data-result-links-target="1"]').click();
  await fillResultLinks(dialog, ['https://second.example.com']);
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  const cases = await readCases(page);
  expect(cases.map((item) => item.defectLinks.length)).toEqual([0, 1, 0]);
  await page.locator(viewer + ' [data-mind-search-input]').fill('怪弹效果删除');
  await node(page, '怪弹效果删除').locator('..').locator('me-epd').click();
  await expect(badge(page, '怪弹效果删除').locator('.xmind-execution-link-count')).toHaveText('1');
  await badge(page, '怪弹效果删除').click();
  dialog = page.getByRole('dialog', { name: '执行结果链接' });
  await expect(dialog.locator('[data-result-links-target]')).toHaveCount(3);
  await dialog.locator('[data-result-links-target="1"]').click();
  await expect(dialog.getByRole('textbox')).toHaveValue('https://second.example.com');
});

test('链接面板阻止已移除子项、已变更用例和外部更新的旧草稿写入', async ({ page }) => {
  await setup(page, makeFile(true));
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await contextRow(page, '皮肤A').click();
  let dialog = await openResultLinks(page, '不产生怪弹A');
  await fillResultLinks(dialog, ['https://stale.example.com']);
  await page.evaluate(() => { window.app.tempExecApi.getTempExecFile('xmind-execution').cases[0].reuseDetails[0].removed = true; });
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('子项已移除');
  expect((await readCases(page))[0].reuseDetails[0].defectLinks).toBeUndefined();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await page.evaluate(() => { window.app.tempExecApi.getTempExecFile('xmind-execution').cases[0].reuseDetails[0].removed = false; });
  dialog = await openResultLinks(page, '不产生怪弹A');
  await fillResultLinks(dialog, ['https://stale.example.com']);
  await page.evaluate(() => { window.app.tempExecApi.getTempExecFile('xmind-execution').cases[0].reuseDetails[0].defectLinks = [{ id: 'external', url: 'https://external.example.com' }]; });
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('链接已被其他操作修改');
  await page.evaluate(() => window.app.tempExecApi.getTempExecFile('xmind-execution').cases.reverse());
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('用例已变化');
});

async function expectLocatedCase(page, expected, index) {
  const located = page.locator(viewer + ' me-tpc.xmind-execution-located');
  await expect(located).toHaveCount(1);
  await expect(located).toHaveAttribute('data-xmind-execution-case-index', String(index));
  await expect(located.locator(':scope > .text')).toHaveText(expected);
  await expect.poll(async () => {
    const nodeBox = await located.boundingBox();
    const canvasBox = await page.locator(viewer + ' [data-mind-canvas]').boundingBox();
    return Math.max(Math.abs(nodeBox.x + nodeBox.width / 2 - canvasBox.x - canvasBox.width / 2),
      Math.abs(nodeBox.y + nodeBox.height / 2 - canvasBox.y - canvasBox.height / 2));
  }).toBeLessThan(80);
}

test('结果标题支持五种结果逐条定位、循环和键盘操作，不修改执行数据', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const file = makeFile(false);
  file.cases = Array.from({ length: 10 }, (_, index) => Object.assign({}, file.cases[0], {
    module: '模块' + index % 4, title: '用例' + index, steps: '操作' + index,
    expected: '定位结果' + index, actual: statuses[index % 5],
  }));
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  const before = await readCases(page);
  const appearance = await readAppearance(page);
  for (const [index, status] of statuses.entries()) {
    await resultHeader(page, status).click();
    await expectLocatedCase(page, file.cases[index].expected, index);
    await expect(page.locator(viewer + ' .xmind-execution-message')).toContainText(status + ' 1/2');
    await resultHeader(page, status).click();
    await expectLocatedCase(page, file.cases[index + 5].expected, index + 5);
    await expect(page.locator(viewer + ' .xmind-execution-message')).toContainText(status + ' 2/2');
    await resultHeader(page, status).click();
    await expectLocatedCase(page, file.cases[index].expected, index);
  }
  await resultHeader(page, '通过').focus();
  await page.keyboard.press('Enter');
  await expectLocatedCase(page, file.cases[0].expected, 0);
  await page.keyboard.press('Space');
  await expectLocatedCase(page, file.cases[5].expected, 5);
  expect(await readCases(page)).toEqual(before);
  expect(await readAppearance(page)).toEqual(appearance);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await expect(page.locator(viewer + ' .xmind-execution-located')).toHaveCount(0);
});

test('结果标题按当前复用子项定位，排除移除和缺失子项且无匹配时提示', async ({ page }) => {
  const file = makeFile(true);
  file.reusePresets = [];
  file.cases.forEach((item) => item.reuseDetails.forEach((detail) => { delete detail.presetId; }));
  file.cases[1].reuseDetails[0].removed = true;
  file.cases[2].reuseDetails = file.cases[2].reuseDetails.slice(1);
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await resultHeader(page, '通过').click();
  await expect(page.locator(viewer + ' .xmind-execution-message')).toContainText('请先选择复用子项');
  await contextRow(page, '皮肤A').click();
  await resultHeader(page, '通过').click();
  await expectLocatedCase(page, file.cases[0].expected, 0);
  const transform = await page.locator(viewer + ' .map-canvas').evaluate((el) => el.style.transform);
  await resultHeader(page, '未执行').click();
  await expect(page.locator(viewer + ' .xmind-execution-message')).toContainText('暂无未执行用例');
  await expect(page.locator(viewer + ' .xmind-execution-located')).toHaveCount(0);
  expect(await page.locator(viewer + ' .map-canvas').evaluate((el) => el.style.transform)).toBe(transform);
  await contextRow(page, '皮肤B').click();
  for (let index = 0; index < 4; index += 1) {
    await resultHeader(page, '失败').click();
    await expectLocatedCase(page, file.cases[index % 3].expected, index % 3);
    await expect(page.locator(viewer + ' .xmind-execution-message')).toContainText('失败 ' + ((index % 3) + 1) + '/3');
  }
  await contextRow(page, '皮肤A').click();
  await expect(page.locator(viewer + ' .xmind-execution-located')).toHaveCount(0);
  await resultHeader(page, '通过').click();
  await expectLocatedCase(page, file.cases[0].expected, 0);
});

test('结果标题自动展开折叠分支，快速连点定位稳定且结果修改后跳过已变化用例', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const file = makeFile(false);
  file.cases[0].actual = '失败';
  file.cases[1].actual = '失败';
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  const search = page.locator(viewer + ' [data-mind-search-input]');
  await search.fill('怪弹效果删除');
  await node(page, '怪弹效果删除').locator('..').locator('me-epd').click();
  await expect(node(page, file.cases[0].expected)).toHaveCount(0);
  await search.fill('');
  await resultHeader(page, '失败').click();
  await expectLocatedCase(page, file.cases[0].expected, 0);
  await resultHeader(page, '失败').click();
  await resultHeader(page, '失败').click();
  await page.waitForTimeout(220);
  await expectLocatedCase(page, file.cases[0].expected, 0);
  await page.locator(viewer + ' .xmind-execution-located').click({ button: 'right' });
  await page.locator('.xmind-node-context-menu.is-open').getByRole('button', { name: '通过', exact: true }).click();
  await resultHeader(page, '失败').click();
  await expectLocatedCase(page, file.cases[1].expected, 1);
  await expect(page.locator(viewer + ' .xmind-execution-message')).toContainText('失败 1/1');
  await expect(page.locator(viewer + ' me-tpc.selected')).toHaveCount(0);
  await page.locator(viewer + ' [data-mind-action="drawer-fullscreen"]').click();
  await page.locator(viewer + ' [data-mind-action="zoom-in"]').click();
  const scale = await page.locator(viewer + ' .map-canvas').evaluate((el) => el.style.transform.match(/scale\(([^)]+)/)[1]);
  await resultHeader(page, '失败').click();
  await expectLocatedCase(page, file.cases[1].expected, 1);
  expect(await page.locator(viewer + ' .map-canvas').evaluate((el) => el.style.transform.match(/scale\(([^)]+)/)[1])).toBe(scale);
  await page.screenshot({ path: testInfo.outputPath('xmind-result-locate.png') });
});

test('结果标题按真实用例计数，重复结构逐条轮转且切换用例后重新开始', async ({ page }) => {
  const file = makeFile(false);
  file.cases = Array.from({ length: 3 }, () => Object.assign({}, file.cases[0], { actual: '失败' }));
  const other = makeFocusFile('locate-other', '其他用例', false);
  await setup(page, file, [other], [file.id, other.id]);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  for (let index = 0; index < 4; index += 1) {
    await resultHeader(page, '失败').click();
    await expectLocatedCase(page, file.cases[0].expected, index % 3);
    await expect(page.locator(viewer + ' .xmind-execution-message')).toContainText('失败 ' + ((index % 3) + 1) + '/3');
  }
  await focusFile(page, other.name).click();
  await expectCurrentFile(page, other);
  await expect(page.locator(viewer + ' .xmind-execution-located')).toHaveCount(0);
  await resultHeader(page, '未执行').click();
  await expectLocatedCase(page, other.cases[0].expected, 0);
  await focusFile(page, file.name).click();
  await expectCurrentFile(page, file);
  await resultHeader(page, '失败').click();
  await expectLocatedCase(page, file.cases[0].expected, 0);
  await expect(page.locator(viewer + ' .xmind-execution-message')).toContainText('失败 1/3');
});

test('专注区名称与条数同一行，搜索框左侧按钮可展开收起且切换后保持状态', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const first = makeFocusFile('focus-inline', '新皮肤', false);
  const second = makeFocusFile('focus-inline-long', '2026年11月狼人技能优化及历史存档兼容性验证', false);
  await setup(page, first, [second], [first.id, second.id]);
  const toggle = page.locator(viewer + ' [data-xmind-focus-toggle]');
  const panel = page.locator(viewer + ' .xmind-focus-panel');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(await toggle.evaluate((el) => el.nextElementSibling.hasAttribute('data-mind-search-input'))).toBe(true);
  expect(await toggle.getAttribute('aria-controls')).toBe(await panel.getAttribute('id'));
  async function checkInlineRows() {
    const layouts = await page.locator(viewer + ' .xmind-focus-item').evaluateAll((items) => items.map((item) => {
      const name = item.querySelector('.xmind-focus-item-name');
      const count = item.querySelector('.xmind-focus-item-count');
      const nameBox = name.getBoundingClientRect();
      const countBox = count.getBoundingClientRect();
      return {
        height: item.getBoundingClientRect().height,
        centerDifference: Math.abs(nameBox.top + nameBox.height / 2 - countBox.top - countBox.height / 2),
        gap: countBox.left - nameBox.right,
        countVisible: countBox.right <= item.getBoundingClientRect().right,
      };
    }));
    expect(layouts.every((item) => item.height <= 40 && item.centerDifference < 1 && item.gap >= 7 && item.countVisible)).toBe(true);
  }
  await checkInlineRows();
  await toggle.click();
  await expect(panel).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await page.evaluate((id) => window.app.tempExecApi.setTempExecActive(id), second.id);
  await expectCurrentFile(page, second);
  await expect(toggle).toHaveCount(1);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).toBeHidden();
  await expect(page.locator(viewer + ' [data-xmind-execution-toggle]')).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(panel).toBeVisible();
  await checkInlineRows();
  await expect(focusFile(page, second.name)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(panel).toBeHidden();
  await page.keyboard.press('Space');
  await expect(panel).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('xmind-focus-inline-toggle.png') });
});

test('窄屏收起专注区后统计面板上移，全屏与展开后仍可切换用例', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 900 });
  const first = makeFile(false);
  const second = makeFocusFile('focus-narrow', '武器进化皮肤', false);
  await setup(page, first, [second], [first.id, second.id]);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  const toggle = page.locator(viewer + ' [data-xmind-focus-toggle]');
  const panel = page.locator(viewer + ' .xmind-focus-panel');
  const stats = page.locator(viewer + ' .xmind-execution-panel');
  await expect.poll(async () => {
    const statsBox = await stats.boundingBox();
    const panelBox = await panel.boundingBox();
    return statsBox.y - panelBox.y - panelBox.height;
  }).toBeGreaterThanOrEqual(9);
  const expandedBox = await stats.boundingBox();
  await toggle.click();
  await expect(panel).toBeHidden();
  await expect.poll(async () => expandedBox.y - (await stats.boundingBox()).y).toBeGreaterThan(60);
  const toggleBox = await toggle.boundingBox();
  const searchBox = await page.locator(viewer + ' [data-mind-search-input]').boundingBox();
  expect(toggleBox.x + toggleBox.width).toBeLessThan(searchBox.x);
  expect(Math.abs(toggleBox.y - searchBox.y)).toBeLessThan(2);
  await page.locator(viewer + ' [data-mind-action="drawer-fullscreen"]').click();
  await expect(panel).toBeHidden();
  await toggle.click();
  await expect(panel).toBeVisible();
  await focusFile(page, second.name).click();
  await expectCurrentFile(page, second);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});

test('专注区用例在导图左上切换，与列表当前项及刷新恢复同步', async ({ page }) => {
  const first = makeFile(false);
  const second = makeFocusFile('focus-second', '背包用例', false);
  second.cases[0].title = '背包格子';
  const outside = makeFocusFile('outside', '未加入专注区', false);
  await setup(page, first, [second, outside], [second.id, first.id]);
  await expect(page.locator(viewer + ' .xmind-focus-item-name')).toHaveText([second.name, first.name]);
  await expect(focusFile(page, first.name)).toHaveAttribute('aria-pressed', 'true');
  await expect(focusFile(page, second.name)).toContainText('3 条');
  await focusFile(page, second.name).click();
  await expectCurrentFile(page, second);
  await expect(page.locator(viewer + ' [data-xmind-execution-toggle]')).toHaveAttribute('aria-pressed', 'false');
  await expect(node(page, '背包格子')).toHaveCount(1);
  await expect(page.locator('#tempExecViewFocusBlock [data-temp-file="' + second.id + '"]')).toHaveClass(/active/);
  await page.locator('#closeXmindStructureDrawerBtn').click();
  await expect(page.locator('#xmindStructureDrawer')).not.toHaveClass(/\bopen\b/);
  await page.locator('#tempExecViewFocusBlock [data-temp-file="' + first.id + '"]').click();
  await openMap(page);
  await expectCurrentFile(page, first);
  await focusFile(page, second.name).click();
  await expectCurrentFile(page, second);
  await page.reload();
  await page.waitForFunction(() => window.app && window.app._inited && window.app.tempExecApi);
  await openMap(page);
  await expectCurrentFile(page, second);
});

test('执行模式切换普通和复用用例保持模式，每份用例子项及结果独立', async ({ page }) => {
  const first = makeFile(true);
  const second = makeFocusFile('reuse-second', '武器用例', true);
  const normal = makeFocusFile('normal-third', '普通用例', false);
  await setup(page, first, [second, normal], [first.id, second.id, normal.id]);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await contextRow(page, '皮肤A').click();
  const beforeFirst = await readCases(page, first.id);
  await focusFile(page, second.name).click();
  await expectCurrentFile(page, second);
  await expect(page.locator(viewer + ' [data-xmind-execution-toggle]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(viewer + ' [data-mind-action="edit-enter"]')).toBeDisabled();
  await expect(page.locator(viewer + ' .xmind-execution-current')).toContainText('请选择复用子项');
  await expect(page.locator(viewer + ' .xmind-execution-badge')).toHaveCount(0);
  await contextRow(page, '皮肤B').click();
  await execute(page, second.name, '全部阻塞');
  expect((await readCases(page, second.id)).map((item) => item.reuseDetails[1].status)).toEqual(['阻塞', '阻塞', '阻塞']);
  expect(await readCases(page, first.id)).toEqual(beforeFirst);
  await focusFile(page, normal.name).click();
  await expectCurrentFile(page, normal);
  await expect(contextRow(page, '全部用例')).toHaveAttribute('aria-pressed', 'true');
  await execute(page, '旧档兼容', '通过');
  expect((await readCases(page, normal.id))[2].actual).toBe('通过');
  await focusFile(page, first.name).click();
  await expectCurrentFile(page, first);
  await expect(contextRow(page, '皮肤A')).toHaveAttribute('aria-pressed', 'true');
  await expect(badge(page, '不产生怪弹A')).toHaveAttribute('data-execution-status', '通过');
  await focusFile(page, second.name).click();
  await expectCurrentFile(page, second);
  await expect(contextRow(page, '皮肤B')).toHaveAttribute('aria-pressed', 'true');
  await expect(badge(page, '不产生怪弹A')).toHaveAttribute('data-execution-status', '阻塞');
});

test('列表切换和专注区增删实时同步导图，空用例可切换且编辑时保护内容', async ({ page }) => {
  const first = makeFile(false);
  const second = makeFocusFile('focus-new', '新专注用例', false);
  const empty = makeFocusFile('focus-empty', '空用例', false);
  await setup(page, first, [second, empty], [first.id]);
  await page.locator(viewer + ' [data-mind-action="edit-enter"]').click();
  await expect(focusFile(page, first.name)).toBeDisabled();
  await expect(page.locator(viewer + ' .xmind-focus-hint')).toContainText('保存或取消编辑');
  await page.locator(viewer + ' [data-mind-action="edit-cancel"]').click();
  await expect(focusFile(page, first.name)).toBeEnabled();
  await page.evaluate((id) => window.app.tempExecApi.addTempExecFocus(id), second.id);
  await expectCurrentFile(page, second);
  await page.evaluate((id) => window.app.tempExecApi.removeTempExecFocus(id, false), first.id);
  await expect(page.locator(viewer + ' .xmind-focus-item-name')).toHaveText([second.name]);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await page.evaluate((id) => {
    window.app.tempExecApi.getTempExecFile(id).cases = [];
    window.app.tempExecApi.addTempExecFocus(id);
  }, empty.id);
  await expectCurrentFile(page, empty);
  await expect(page.locator(viewer + ' me-tpc')).toHaveCount(1);
  await expect(page.locator(viewer + ' [data-xmind-execution-toggle]')).toHaveAttribute('aria-pressed', 'true');
  await expect(contextRow(page, '全部用例')).toContainText('0 条');
  await page.evaluate(([firstId, secondId]) => {
    window.app.tempExecApi.setTempExecActive(firstId);
    window.app.tempExecApi.setTempExecActive(secondId);
  }, [first.id, second.id]);
  await expectCurrentFile(page, second);
  await page.evaluate((ids) => ids.forEach((id) => window.app.tempExecApi.removeTempExecFocus(id, false)), [second.id, empty.id]);
  await expect(page.locator(viewer + ' .xmind-focus-empty')).toContainText('暂无专注用例');
});

test('专注区长列表独立滚动，切换保留全屏和滚动位置，窄屏面板不重叠', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const first = makeFile(false);
  const others = Array.from({ length: 30 }, (_, i) => makeFocusFile('focus-' + i, '专注用例 ' + (i + 1), false));
  await setup(page, first, others, [first.id].concat(others.map((file) => file.id)));
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await page.locator(viewer + ' [data-mind-action="drawer-fullscreen"]').click();
  const panel = page.locator(viewer + ' .xmind-focus-panel');
  const before = await panel.boundingBox();
  await page.locator(viewer + ' [data-mind-action="zoom-in"]').click();
  const after = await panel.boundingBox();
  expect(Math.abs(before.x - after.x)).toBeLessThan(2);
  expect(Math.abs(before.y - after.y)).toBeLessThan(2);
  expect(after.height).toBeLessThanOrEqual(361);
  const list = page.locator(viewer + ' .xmind-focus-list');
  await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const scrollTop = await list.evaluate((el) => el.scrollTop);
  await page.locator(viewer + ' [data-xmind-focus-toggle]').click();
  await expect(panel).toBeHidden();
  await page.locator(viewer + ' [data-xmind-focus-toggle]').click();
  await expect(panel).toBeVisible();
  expect(await list.evaluate((el) => el.scrollTop)).toBe(scrollTop);
  await focusFile(page, others[29].name).click();
  await expectCurrentFile(page, others[29]);
  await expect(page.locator('#xmindStructureDrawer')).toHaveClass(/xmind-drawer-fullscreen/);
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect.poll(() => focusFile(page, others[29].name).evaluate((el) => getComputedStyle(el).color)).toBe('rgb(229, 231, 235)');
  await expect.poll(() => focusFile(page, others[28].name).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(26, 34, 49)');
  await page.screenshot({ path: testInfo.outputPath('xmind-focus-execution-dark.png') });
  for (const width of [640, 480]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => {
      const focusBox = await panel.boundingBox();
      const statsBox = await page.locator(viewer + ' .xmind-execution-panel').boundingBox();
      return statsBox.y - focusBox.y - focusBox.height;
    }).toBeGreaterThanOrEqual(9);
    const box = await panel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
});

test('执行切换读取已保存结构，目标用例有编辑草稿时仍保持执行并保留草稿', async ({ page }) => {
  const first = makeFile(false);
  const second = makeFocusFile('with-draft', '有草稿用例', false);
  await setup(page, first, [second], [first.id, second.id]);
  await page.evaluate((file) => {
    const api = window.app.mindElixirCoreApi;
    const baseData = api.buildMindDataFromCases(file.cases, { rootTitle: file.name, fallbackModule: '执行模块' });
    const currentData = JSON.parse(JSON.stringify(baseData));
    currentData.nodeData.topic = '尚未保存的草稿';
    localStorage.setItem('tap-temp-exec-xmind-edit-' + file.id, JSON.stringify({ editing: true, baseData, currentData }));
  }, second);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await focusFile(page, second.name).click();
  await expectCurrentFile(page, second);
  await expect(page.locator(viewer)).not.toHaveClass(/is-editing/);
  await expect(page.locator(viewer + ' [data-xmind-execution-toggle]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate((id) => localStorage.getItem('tap-temp-exec-xmind-edit-' + id), second.id)).toContain('尚未保存的草稿');
  await page.locator('#closeXmindStructureDrawerBtn').click();
  await openMap(page);
  await expect(page.locator(viewer)).toHaveClass(/is-editing/);
  await expect(node(page, '尚未保存的草稿')).toBeVisible();
});

test('普通用例可逐项执行五种结果，精确命中节点并与编辑互斥', async ({ page }) => {
  const file = makeFile(false);
  await setup(page, file);
  const toggle = page.locator(viewer + ' [data-xmind-execution-toggle]');
  const edit = page.locator(viewer + ' [data-mind-action="edit-enter"]');
  const appearance = await readAppearance(page);
  expect(await toggle.evaluate((el) => el.nextElementSibling.getAttribute('data-mind-action'))).toBe('edit-enter');
  await expect(page.locator(viewer + ' .xmind-execution-panel')).toBeHidden();
  await edit.click();
  await expect(toggle).toBeDisabled();
  await page.locator(viewer + ' [data-mind-action="edit-cancel"]').click();
  await expect(toggle).toBeEnabled();
  await toggle.click();
  await expect(edit).toBeDisabled();
  await expect(contextRow(page, '全部用例')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => {
    window.app.tempExecApi.toggleTempExecSelection('xmind-execution', 0, true);
    window.app.tempExecApi.toggleTempExecSelection('xmind-execution', 2, true);
  });
  for (const status of statuses) {
    const menu = await openNodeMenu(page, '读取旧档');
    await expect(menu.getByRole('button')).toHaveCount(5);
    await expect(menu.getByRole('button', { name: status, exact: true })).toHaveAttribute('data-execution-status', status);
    await menu.getByRole('button', { name: status, exact: true }).click();
    await expect.poll(async () => (await readCases(page)).map((item) => item.actual)).toEqual(['未执行', '未执行', status]);
    await expect(badge(page, '保留存档数据')).toHaveAttribute('data-execution-status', status);
    await expect(badge(page, '保留存档数据')).toHaveAttribute('aria-label', '执行结果：' + status);
    await expect(badge(page, '旧档兼容')).toHaveCount(0);
    await expect(page.locator(viewer + ' .xmind-execution-badge')).toHaveCount(3);
    await page.locator(viewer + ' [data-mind-search-input]').fill('');
    await page.locator(viewer + ' [data-mind-canvas]').click({ position: { x: 20, y: 400 } });
    expect(await readAppearance(page)).toEqual(appearance);
    const statusIndex = statuses.indexOf(status);
    await expect(contextRow(page, '全部用例').locator('[data-execution-status]').nth(statusIndex)).toHaveText(status === '未执行' ? '3' : '1');
  }
  await toggle.click();
  await expect(edit).toBeEnabled();
  await expect(page.locator(viewer + ' .xmind-execution-badge')).toHaveCount(0);
  expect(await readAppearance(page)).toEqual(appearance);
});

test('分叉节点与根节点只提供全部结果，末端节点仅执行对应分支', async ({ page }) => {
  await setup(page, makeFile(false));
  const appearance = await readAppearance(page);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  let menu = await openNodeMenu(page, '怪弹效果删除');
  await expect(menu.getByRole('button')).toHaveText(['全部通过', '全部阻塞', '全部失败', '全部不适用', '全部未执行']);
  await menu.getByRole('button', { name: '全部阻塞', exact: true }).click();
  await expect.poll(async () => (await readCases(page)).map((item) => item.actual)).toEqual(['阻塞', '阻塞', '未执行']);
  await execute(page, '不产生怪弹A', '失败');
  await expect.poll(async () => (await readCases(page)).map((item) => item.actual)).toEqual(['失败', '阻塞', '未执行']);
  await expect(badge(page, '怪弹效果删除')).toHaveCount(0);
  await expect(badge(page, '不产生怪弹A')).toHaveAttribute('data-execution-status', '失败');
  await expect(badge(page, '不产生怪弹B')).toHaveAttribute('data-execution-status', '阻塞');
  menu = await openNodeMenu(page, '狼人技能执行');
  await expect(menu.getByRole('button', { name: '通过', exact: true })).toHaveCount(0);
  await menu.getByRole('button', { name: '全部不适用', exact: true }).click();
  await expect.poll(async () => (await readCases(page)).map((item) => item.actual)).toEqual(['不适用', '不适用', '不适用']);
  await page.locator(viewer + ' [data-mind-search-input]').fill('');
  await page.locator(viewer + ' [data-mind-canvas]').click({ position: { x: 20, y: 400 } });
  expect(await readAppearance(page)).toEqual(appearance);
});

test('复用执行必须选择子项，切换只读取对应结果且保留其他子项和备注', async ({ page }) => {
  const file = makeFile(true);
  file.cases[0].reuseDetails[0].statusOrigin = 'auto';
  file.cases[0].reuseDetails[0].statusOriginProfile = 'skin';
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await expect(page.locator(viewer + ' .xmind-execution-current')).toContainText('请选择复用子项');
  const disabledMenu = await openNodeMenu(page, '狼人技能执行');
  await expect(disabledMenu.locator('button:disabled')).toHaveCount(5);
  await page.keyboard.press('Escape');
  await contextRow(page, '皮肤A').click();
  await expect(contextRow(page, '皮肤A')).toHaveAttribute('aria-pressed', 'true');
  await expect(badge(page, '不产生怪弹A')).toHaveAttribute('data-execution-status', '通过');
  const beforeSwitch = await readCases(page);
  await contextRow(page, '皮肤B').click();
  await expect(page.locator(viewer + ' .xmind-execution-current')).toContainText('皮肤B');
  await expect(badge(page, '不产生怪弹A')).toHaveAttribute('data-execution-status', '失败');
  expect(await readCases(page)).toEqual(beforeSwitch);
  await execute(page, '不产生怪弹A', '通过');
  let cases = await readCases(page);
  expect(cases[0].reuseDetails.map((detail) => detail.status)).toEqual(['通过', '通过']);
  expect(cases[1].reuseDetails.map((detail) => detail.status)).toEqual(['未执行', '失败']);
  expect(cases[0].actual).toBe('通过');
  await contextRow(page, '皮肤A').click();
  await execute(page, '狼人技能执行', '全部阻塞');
  cases = await readCases(page);
  expect(cases.map((item) => item.reuseDetails[0].status)).toEqual(['阻塞', '阻塞', '阻塞']);
  expect(cases.map((item) => item.reuseDetails[1].status)).toEqual(['通过', '失败', '失败']);
  expect(cases[0].reuseDetails[0].statusOrigin).toBeUndefined();
  expect(cases[0].reuseDetails[0].note).toBe('保留子项备注');
  expect(cases[0].remark).toBe('保留备注');
  await expect(contextRow(page, '皮肤A').locator('[data-execution-status="阻塞"]')).toHaveText('3');
});

test('复用面板排除移除和缺失子项，兼容无预设自建子项', async ({ page }) => {
  const file = makeFile(true);
  file.reusePresets = [];
  file.cases.forEach((item) => item.reuseDetails.forEach((detail) => { delete detail.presetId; }));
  file.cases[1].reuseDetails[0].removed = true;
  file.cases[2].reuseDetails = file.cases[2].reuseDetails.slice(1);
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await expect(page.locator(viewer + ' .xmind-execution-row')).toHaveCount(2);
  await contextRow(page, '皮肤A').click();
  await expect(page.locator(viewer + ' .xmind-execution-hint')).toContainText('2 条用例无此子项');
  await expect(badge(page, '不产生怪弹B')).toHaveAttribute('data-execution-status', 'missing');
  await expect(badge(page, '不产生怪弹B')).toHaveText('无此子项');
  await execute(page, '狼人技能执行', '全部未执行');
  const cases = await readCases(page);
  expect(cases[0].reuseDetails[0].status).toBe('未执行');
  expect(cases[1].reuseDetails[0].removed).toBe(true);
  expect(cases[2].reuseDetails).toHaveLength(1);
  expect(cases.map((item) => item.reuseDetails[item.reuseDetails.length - 1].status)).toEqual(['失败', '失败', '失败']);
});

test('结果跨关闭和刷新保存，固定面板在缩放全屏及深色主题下保持可操作', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await setup(page, makeFile(true));
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await contextRow(page, '皮肤A').click();
  await execute(page, '旧档兼容', '通过');
  const panel = page.locator(viewer + ' .xmind-execution-panel');
  const before = await panel.boundingBox();
  await page.locator(viewer + ' [data-mind-action="zoom-in"]').click();
  await page.locator(viewer + ' [data-mind-action="zoom-out"]').click();
  const after = await panel.boundingBox();
  expect(Math.abs(before.x - after.x)).toBeLessThan(2);
  expect(Math.abs(before.y - after.y)).toBeLessThan(2);
  await page.locator(viewer + ' [data-mind-action="drawer-fullscreen"]').click();
  await expect(panel).toBeVisible();
  const fullPanel = await panel.boundingBox();
  expect(fullPanel.x + fullPanel.width).toBeLessThan(1600);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(badge(page, '保留存档数据')).toHaveAttribute('data-execution-status', '通过');
  await expect.poll(async () => badge(page, '保留存档数据').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(134, 239, 172)');
  expect(await node(page, '保留存档数据').locator('.text').evaluate((el) => getComputedStyle(el).color)).not.toBe('rgb(134, 239, 172)');
  await contextRow(page, '皮肤B').click();
  await expect(badge(page, '保留存档数据')).toHaveAttribute('data-execution-status', '失败');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await contextRow(page, '皮肤A').click();
  await page.locator(viewer + ' [data-mind-action="zoom-fit"]').click();
  await page.screenshot({ path: testInfo.outputPath('xmind-execution.png') });
  await page.locator('#closeXmindStructureDrawerBtn').click();
  await expect(page.locator('.xmind-node-context-menu.is-open')).toHaveCount(0);
  await openMap(page);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await contextRow(page, '皮肤A').click();
  await expect(badge(page, '保留存档数据')).toHaveAttribute('data-execution-status', '通过');
  await page.reload();
  await page.waitForFunction(() => window.app && window.app._inited && window.app.tempExecApi);
  await page.evaluate(() => window.app.tempExecApi.setTempExecActive('xmind-execution'));
  await openMap(page);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await contextRow(page, '皮肤A').click();
  await expect(badge(page, '保留存档数据')).toHaveAttribute('data-execution-status', '通过');
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await page.locator(viewer + ' [data-mind-action="edit-enter"]').click();
  const cached = await page.evaluate(() => localStorage.getItem('tap-temp-exec-xmind-edit-xmind-execution'));
  expect(cached).not.toContain('branchColor');
  expect(cached).not.toContain('xmind-execution-badge');
});

test('结果标签跟随左右分支展示，不改变正文和分支配色或遮挡内容', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 2200, height: 1100 });
  const file = makeFile(false);
  const modules = ['怪弹系统删除', '技能强化', '新增饱腹值', '其他'];
  const titles = ['效果验证', '旧档兼容', '边界验证'];
  file.cases = modules.reduce((cases, module, moduleIndex) => cases.concat(titles.map((title, index) => ({
    module,
    title: module + title,
    priority: 'P1',
    preconditions: '进入关卡',
    steps: '释放技能，观察角色状态',
    expected: ['不产生额外怪弹', '存档数据正常保留', '边界状态下正常生效'][index] + ' ' + (moduleIndex + 1),
    actual: statuses[(moduleIndex * 3 + index) % statuses.length],
    reuseDetails: [],
  }))), []);
  await setup(page, file);
  const appearance = await readAppearance(page);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await expect(page.locator(viewer + ' .xmind-execution-badge')).toHaveCount(12);
  expect(await readAppearance(page)).toEqual(appearance);
  const geometry = await page.locator(viewer + ' .xmind-execution-badge').evaluateAll((badges) => badges.map((badge) => {
    const text = badge.parentElement.querySelector('.text');
    const textRect = text.getBoundingClientRect();
    const badgeRect = badge.getBoundingClientRect();
    const main = badge.closest('me-main');
    const left = Boolean(main && main.classList.contains('lhs'));
    return { left, gap: left ? textRect.left - badgeRect.right : badgeRect.left - textRect.right };
  }));
  expect(geometry.some((item) => item.left)).toBe(true);
  expect(geometry.some((item) => !item.left)).toBe(true);
  expect(geometry.every((item) => item.gap > 1)).toBe(true);
  await page.locator(viewer + ' [data-mind-action="drawer-fullscreen"]').click();
  await page.locator(viewer + ' [data-mind-action="zoom-fit"]').click();
  await page.waitForTimeout(150);
  await page.locator(viewer + ' [data-mind-action="zoom-out"]').click();
  await page.locator(viewer + ' [data-mind-action="zoom-out"]').click();
  await page.waitForTimeout(150);
  await page.screenshot({ path: testInfo.outputPath('xmind-execution-badges-light.png') });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(page.locator(viewer + ' .xmind-execution-badge')).toHaveCount(12);
  await expect.poll(() => badge(page, file.cases[0].expected).evaluate((el) => getComputedStyle(el).color)).toBe('rgb(134, 239, 172)');
  await page.screenshot({ path: testInfo.outputPath('xmind-execution-badges-dark.png') });
});

test('折叠节点显示汇总标记，展开后恢复末端标记且切换结果不跳动', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const file = makeFile(false);
  file.cases[0].actual = '通过';
  file.cases[1].actual = '失败';
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await expect(badge(page, '怪弹效果删除')).toHaveCount(0);
  const search = page.locator(viewer + ' [data-mind-search-input]');
  await search.fill('怪弹效果删除');
  await expect(node(page, '怪弹效果删除')).toHaveClass(/xmind-search-active/);
  const expander = node(page, '怪弹效果删除').locator('..').locator('me-epd');
  await expander.click();
  await expect(badge(page, '怪弹效果删除')).toHaveText('结果不一');
  await expect(badge(page, '怪弹效果删除')).toHaveAttribute('title', /通过 1 条，失败 1 条/);
  await expect(badge(page, '不产生怪弹A')).toHaveCount(0);
  await execute(page, '怪弹效果删除', '全部通过');
  await expect(badge(page, '怪弹效果删除')).toHaveText('通过');
  await expander.click();
  await expect(badge(page, '怪弹效果删除')).toHaveCount(0);
  await expect(badge(page, '不产生怪弹A')).toHaveText('通过');
  await expect(badge(page, '不产生怪弹B')).toHaveText('通过');
  await search.fill('不产生怪弹A');
  await expect(node(page, '不产生怪弹A')).toHaveClass(/xmind-search-active/);
  const before = await node(page, '不产生怪弹A').boundingBox();
  await execute(page, '不产生怪弹A', '不适用');
  await expect(badge(page, '不产生怪弹A')).toHaveText('不适用');
  const after = await node(page, '不产生怪弹A').boundingBox();
  expect(Math.abs(before.width - after.width)).toBeLessThan(1);
  expect(Math.abs(before.height - after.height)).toBeLessThan(1);
  expect(Math.abs(before.x - after.x)).toBeLessThan(1);
  expect(Math.abs(before.y - after.y)).toBeLessThan(1);
  await badge(page, '不产生怪弹A').click({ button: 'right' });
  await expect(page.locator('.xmind-node-context-menu.is-open').getByRole('button', { name: '添加链接', exact: true })).toBeVisible();
});

test('大量复用子项在固定面板内滚动和切换，不移动导图视口', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const file = makeFile(true);
  for (let index = 0; index < 30; index += 1) {
    file.reusePresets.push({ id: 'extra-' + index, text: '扩展皮肤' + index });
    file.cases.forEach((item, rowIndex) => item.reuseDetails.push({
      id: 'extra-' + index + '-' + rowIndex, presetId: 'extra-' + index, text: '扩展皮肤' + index, status: '未执行', removed: false,
    }));
  }
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  const list = page.locator(viewer + ' [data-xmind-execution-list]');
  await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  const map = page.locator(viewer + ' .map-canvas');
  const transform = await map.evaluate((el) => el.style.transform);
  await list.hover();
  await page.mouse.wheel(0, 500);
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await map.evaluate((el) => el.style.transform)).toBe(transform);
  await contextRow(page, '扩展皮肤29').click();
  await expect(page.locator(viewer + ' .xmind-execution-current')).toContainText('扩展皮肤29');
  await expect(contextRow(page, '扩展皮肤29')).toHaveAttribute('aria-pressed', 'true');
  const panelRect = await page.locator(viewer + ' .xmind-execution-panel').boundingBox();
  const viewerRect = await page.locator(viewer).boundingBox();
  expect(panelRect.y + panelRect.height).toBeLessThanOrEqual(viewerRect.y + viewerRect.height);
});

test('完全相同的结构仍执行全部记录，空复用配置不允许写入总结果', async ({ page }) => {
  const file = makeFile(false);
  file.cases = [file.cases[0], Object.assign({}, file.cases[0])];
  await setup(page, file);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await execute(page, '不产生怪弹A', '全部通过');
  expect((await readCases(page)).map((item) => item.actual)).toEqual(['通过', '通过']);
  await page.locator('#closeXmindStructureDrawerBtn').click();
  await page.evaluate(() => {
    const file = window.app.tempExecApi.getTempExecFile('xmind-execution');
    file.reuseEnabled = true;
    file.reusePresets = [];
    file.cases.forEach((item) => { item.reuseDetails = []; });
  });
  await openMap(page);
  await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
  await expect(page.locator(viewer + ' .xmind-execution-empty')).toBeVisible();
  const menu = await openNodeMenu(page, '狼人技能执行');
  await expect(menu.locator('button:disabled')).toHaveCount(5);
  expect((await readCases(page)).map((item) => item.actual)).toEqual(['通过', '通过']);
});

for (const reuse of [false, true]) {
  test((reuse ? '复用' : '普通') + '结果链接通过 PATCH 保存、合并结果更新，刷新恢复且失败可重试', async ({ page }) => {
    const file = makeFile(reuse);
    const now = new Date().toISOString();
    const patches = [];
    let failWrites = false;
    let holdNextWrite = false;
    let releaseWrite;
    const dbCases = file.cases.map((item, index) => Object.assign({}, item, {
      id: 91001 + index, exec_set_id: 910, status: item.actual, precondition: item.preconditions,
      reuse_details: item.reuseDetails, defect_links: [], order_no: index + 1, created_at: now, updated_at: now,
    }));
    await page.addInitScript(() => localStorage.setItem('tap-auth-token', 'xmind-links-mock'));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.fallback();
      const respond = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/users/me') return respond(200, { id: 91, username: 'mock-executor', role: 'admin', level: 'leader' });
      if (url.pathname === '/api/projects') return respond(200, [{ id: 9, name: '元气骑士' }]);
      if (url.pathname === '/api/exec/sets') return respond(200, url.searchParams.get('status_filter') === 'archived' ? [] : [{
        id: 910, project_id: 9, name: file.name, status: 'active', reuse_enabled: reuse, reuse_presets: file.reusePresets,
        created_at: now, updated_at: now,
      }]);
      if (url.pathname === '/api/exec/sets/910/cases') return respond(200, dbCases);
      if (/^\/api\/exec\/cases\/\d+$/.test(url.pathname) && route.request().method() === 'PATCH') {
        const payload = JSON.parse(route.request().postData());
        patches.push({ id: Number(url.pathname.split('/').pop()), payload });
        if (failWrites) return respond(500, { detail: '模拟链接保存失败' });
        if (holdNextWrite) {
          holdNextWrite = false;
          await new Promise((resolve) => { releaseWrite = resolve; });
        }
        const saved = dbCases.find((item) => item.id === patches[patches.length - 1].id);
        Object.assign(saved, payload);
        return respond(200, saved);
      }
      return respond(200, []);
    });
    async function loadAndOpen() {
      await page.waitForFunction(() => window.app && window.app._inited && window.app.tempExecApi);
      await page.evaluate(async () => {
        await window.app.tempExecApi.loadTempExecState();
        window.app.tempExecApi.setTempExecActive('910');
      });
      await openMap(page);
      await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
      if (reuse) await contextRow(page, '皮肤A').click();
    }
    await page.goto(base + '/case-exec.html');
    await loadAndOpen();
    let dialog = await openResultLinks(page, '不产生怪弹A');
    await fillResultLinks(dialog, ['https://saved.example.com/1', 'https://saved.example.com/2']);
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    // 与链接共享同一批 PATCH 时，结果更新也必须保留链接保存回调。
    await page.evaluate((isReuse) => {
      const api = window.app.tempExecApi;
      const item = api.getTempExecFile('910').cases[0];
      api.updateTempExecExecutionResults('910', [{ index: 0, item, detailId: isReuse ? 'a-0' : null }], '阻塞');
    }, reuse);
    await expect(dialog).toHaveCount(0);
    expect(patches).toHaveLength(1);
    expect(patches[0].id).toBe(91001);
    const payload = patches[0].payload;
    const links = reuse ? payload.reuse_details[0].defectLinks : payload.defect_links;
    expect(links.map((link) => link.url)).toEqual(['https://saved.example.com/1', 'https://saved.example.com/2']);
    if (reuse) {
      expect(payload.reuse_details.map((detail) => detail.status)).toEqual(['阻塞', '失败']);
      expect(payload.reuse_details[1].defectLinks).toBeUndefined();
      expect(payload.defect_links).toBeUndefined();
    } else expect(payload.status).toBe('阻塞');
    await page.reload();
    await loadAndOpen();
    await expect(badge(page, '不产生怪弹A').locator('.xmind-execution-link-count')).toHaveText('2');
    dialog = await openResultLinks(page, '不产生怪弹A');
    await expect(dialog.getByRole('textbox').first()).toHaveValue('https://saved.example.com/1');
    await dialog.getByRole('textbox').first().fill('https://retry.example.com');
    failWrites = true;
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('模拟链接保存失败');
    const failedItem = (await readCases(page, '910'))[0];
    expect((reuse ? failedItem.reuseDetails[0] : failedItem).defectLinks[0].url).toBe('https://saved.example.com/1');
    await expect(dialog.getByRole('textbox').first()).toHaveValue('https://retry.example.com');
    failWrites = false;
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const savedItem = (await readCases(page, '910'))[0];
    expect((reuse ? savedItem.reuseDetails[0] : savedItem).defectLinks[0].url).toBe('https://retry.example.com');
    expect(patches).toHaveLength(3);
    holdNextWrite = true;
    await page.evaluate((isReuse) => {
      const api = window.app.tempExecApi;
      const item = api.getTempExecFile('910').cases[0];
      api.updateTempExecExecutionResults('910', [{ index: 0, item, detailId: isReuse ? 'a-0' : null }], '通过');
    }, reuse);
    await expect.poll(() => patches.length).toBe(4);
    dialog = await openResultLinks(page, '不产生怪弹A');
    await dialog.getByRole('textbox').first().fill('https://ordered.example.com');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await page.waitForTimeout(450);
    expect(patches).toHaveLength(4);
    releaseWrite();
    await expect(dialog).toHaveCount(0);
    expect(patches).toHaveLength(5);
    const ordered = patches[4].payload;
    expect((reuse ? ordered.reuse_details[0].defectLinks : ordered.defect_links)[0].url).toBe('https://ordered.example.com');
    if (reuse) expect(ordered.reuse_details.map((detail) => detail.status)).toEqual(['通过', '失败']);
  });

  test((reuse ? '复用' : '普通') + '执行通过原有 PATCH 保存准确目标、刷新恢复并展示保存错误', async ({ page }) => {
    const file = makeFile(reuse);
    const patches = [];
    let failWrites = false;
    const now = new Date().toISOString();
    const dbCases = file.cases.map((item, index) => Object.assign({}, item, {
      id: 91001 + index, exec_set_id: 910, status: item.actual, precondition: item.preconditions,
      reuse_details: item.reuseDetails, defect_links: [], order_no: index + 1, created_at: now, updated_at: now,
    }));
    await page.addInitScript(() => { localStorage.setItem('tap-auth-token', 'xmind-execution-mock'); });
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.fallback();
      const respond = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/users/me') return respond(200, { id: 91, username: 'mock-executor', role: 'admin', level: 'leader' });
      if (url.pathname === '/api/projects') return respond(200, [{ id: 9, name: '元气骑士' }]);
      if (url.pathname === '/api/exec/sets') return respond(200, url.searchParams.get('status_filter') === 'archived' ? [] : [{
        id: 910, project_id: 9, name: file.name, status: 'active', reuse_enabled: reuse, reuse_presets: file.reusePresets,
        created_at: now, updated_at: now,
      }]);
      if (url.pathname === '/api/exec/sets/910/cases') return respond(200, dbCases);
      if (/^\/api\/exec\/cases\/\d+$/.test(url.pathname) && route.request().method() === 'PATCH') {
        const payload = JSON.parse(route.request().postData());
        patches.push({ id: Number(url.pathname.split('/').pop()), payload });
        if (failWrites) return respond(500, { detail: '模拟保存失败' });
        const saved = dbCases.find((item) => item.id === patches[patches.length - 1].id);
        Object.assign(saved, payload);
        return respond(200, saved);
      }
      return respond(200, []);
    });
    await page.goto(base + '/case-exec.html');
    await page.waitForFunction(() => window.app && window.app._inited && window.app.tempExecApi);
    await page.evaluate(async () => {
      await window.app.tempExecApi.loadTempExecState();
      window.app.tempExecApi.setTempExecActive('910');
    });
    await openMap(page);
    await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
    if (reuse) await contextRow(page, '皮肤A').click();
    await execute(page, '不产生怪弹A', '通过');
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0].id).toBe(91001);
    if (reuse) {
      expect(patches[0].payload.reuse_details.map((detail) => detail.status)).toEqual(['通过', '失败']);
      expect(patches[0].payload.status).toBe('失败');
    } else {
      expect(patches[0].payload).toEqual({ status: '通过' });
    }
    await page.reload();
    await page.waitForFunction(() => window.app && window.app._inited && window.app.tempExecApi);
    await page.evaluate(async () => {
      await window.app.tempExecApi.loadTempExecState();
      window.app.tempExecApi.setTempExecActive('910');
    });
    await openMap(page);
    await page.locator(viewer + ' [data-xmind-execution-toggle]').click();
    if (reuse) await contextRow(page, '皮肤A').click();
    await expect(badge(page, '不产生怪弹A')).toHaveAttribute('data-execution-status', '通过');
    const restored = (await readCases(page, '910'))[0];
    expect(reuse ? restored.reuseDetails[0].status : restored.actual).toBe('通过');
    failWrites = true;
    await execute(page, '不产生怪弹A', '未执行');
    await expect.poll(() => patches.length).toBe(2);
    await expect(page.locator(viewer + ' .xmind-execution-message.is-error')).toContainText('模拟保存失败');
  });
}
