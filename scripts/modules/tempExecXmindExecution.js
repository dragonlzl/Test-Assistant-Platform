(function() {
  var statuses = ['通过', '失败', '阻塞', '不适用', '未执行'];
  var actionNames = ['passed', 'failed', 'blocked', 'unspecified', 'pending'];
  var badgeIcons = {
    '通过': '<circle cx="8" cy="8" r="6.25"/><path d="m5 8 2 2 4-4"/>',
    '失败': '<circle cx="8" cy="8" r="6.25"/><path d="m5.75 5.75 4.5 4.5m0-4.5-4.5 4.5"/>',
    '阻塞': '<circle cx="8" cy="8" r="6.25"/><path d="M8 4.75v3.5m0 2.75v.25"/>',
    '不适用': '<circle cx="8" cy="8" r="6.25"/><path d="m3.5 12.5 9-9"/>',
    '未执行': '<circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.25 1.5"/>',
    mixed: '<path d="M5.5 4h7m-7 4h7m-7 4h7M2 4h.25M2 8h.25M2 12h.25"/>',
    missing: '<path d="M4.5 2.5h6l2 2v9h-9v-11Z"/><path d="M6 8h4"/>',
  };

  function normalizeStatus(value) {
    return statuses.indexOf(value) !== -1 ? value : '未执行';
  }

  // 仅管理导图的执行视图，实际结果交由执行核心统一保存。
  function create(options) {
    var container = options.container;
    var mindApi = options.mindApi;
    var api = options.api;
    var escapeHtml = options.escapeHtml;
    var instance = null;
    var button = null;
    var panel = null;
    var editing = false;
    var executing = false;
    var destroyed = false;
    var selectedKey = options.initialState && options.initialState.selectedKey ? String(options.initialState.selectedKey) : '';
    var contexts = [];
    var pathIndex = new Map();
    var badgeById = new Map();
    var indexedCases = null;
    var rows = [];
    var resizeObserver = null;
    var decorating = false;
    var message = '';
    var messageError = false;
    var location = null;
    var centerFrame = 0;
    var centerTimer = 0;
    var linkEditor = null;

    function clearLocatedNode() {
      if (centerFrame) window.cancelAnimationFrame(centerFrame);
      if (centerTimer) clearTimeout(centerTimer);
      centerFrame = 0;
      centerTimer = 0;
      Array.prototype.forEach.call(container.querySelectorAll('.xmind-execution-located'), function(node) {
        node.classList.remove('xmind-execution-located');
        node.removeAttribute('data-xmind-execution-case-index');
      });
    }

    function getFile() {
      return api.getTempExecFile(options.fileId);
    }

    function hideMenu() {
      if (mindApi && typeof mindApi.hideOpenContextMenu === 'function') mindApi.hideOpenContextMenu();
    }

    function readRows() {
      var file = getFile();
      if (!file) return [];
      var cases = Array.isArray(file.cases) ? file.cases : [];
      if (indexedCases === cases && rows.length === cases.length) return rows;
      location = null;
      clearLocatedNode();
      indexedCases = cases;
      pathIndex = new Map();
      var paths = mindApi.buildPathsFromCases(cases, { fallbackModule: '执行模块' });
      rows = cases.map(function(item, index) {
        var path = paths[index] || [];
        var row = { item: item, index: index, path: path };
        for (var depth = 0; depth <= path.length; depth += 1) {
          var key = JSON.stringify(path.slice(0, depth));
          if (!pathIndex.has(key)) pathIndex.set(key, []);
          pathIndex.get(key).push(row);
        }
        return row;
      });
      return rows;
    }

    // 预设按 ID 对齐；自建子项按名称及同名出现次序对齐，删除的子项不参与执行。
    function readContexts() {
      var file = getFile();
      var currentRows = readRows();
      var grouped = new Map();
      if (!file) return [];
      if (!file.reuseEnabled) {
        contexts = [{ key: 'total', label: '全部用例', entries: new Map() }];
        selectedKey = 'total';
        return contexts;
      }
      function ensureContext(key, label) {
        if (!grouped.has(key)) grouped.set(key, { key: key, label: label, entries: new Map() });
        return grouped.get(key);
      }
      (Array.isArray(file.reusePresets) ? file.reusePresets : []).forEach(function(preset) {
        if (!preset || !preset.id) return;
        ensureContext(JSON.stringify(['preset', String(preset.id), 0]), String(preset.text || '未命名子项'));
      });
      currentRows.forEach(function(row) {
        var occurrences = new Map();
        (Array.isArray(row.item.reuseDetails) ? row.item.reuseDetails : []).forEach(function(detail) {
          if (!detail || detail.removed) return;
          var label = String(detail.text || '').trim() || '未命名子项';
          var identity = detail.presetId ? ['preset', String(detail.presetId)] : ['text', label];
          var base = JSON.stringify(identity);
          var occurrence = occurrences.get(base) || 0;
          occurrences.set(base, occurrence + 1);
          var key = JSON.stringify(identity.concat([occurrence]));
          ensureContext(key, label).entries.set(row.index, detail);
        });
      });
      contexts = Array.from(grouped.values());
      if (!contexts.some(function(context) { return context.key === selectedKey; })) selectedKey = '';
      return contexts;
    }

    function currentContext() {
      return contexts.find(function(context) { return context.key === selectedKey; }) || null;
    }

    function targetsForPath(path) {
      readContexts();
      var file = getFile();
      var context = currentContext();
      if (!file || !context) return [];
      return (pathIndex.get(JSON.stringify(path || [])) || []).map(function(row) {
        var detail = file.reuseEnabled ? context.entries.get(row.index) : null;
        if (file.reuseEnabled && !detail) return null;
        return { index: row.index, item: row.item, detailId: detail ? detail.id : null, reuseEnabled: Boolean(file.reuseEnabled) };
      }).filter(Boolean);
    }

    function statusForRow(row, context, reuseEnabled) {
      if (!reuseEnabled) return normalizeStatus(row.item.actual);
      var detail = context && context.entries.get(row.index);
      return detail ? normalizeStatus(detail.status) : '';
    }

    function syncPanelPosition() {
      if (!panel) return;
      var controls = container.querySelector('[data-mind-controls]');
      var top = controls ? controls.offsetTop + controls.offsetHeight + 10 : 64;
      var focusPanel = container.querySelector('.xmind-focus-panel');
      if (container.clientWidth <= 640 && focusPanel && focusPanel.offsetHeight > 0) top += focusPanel.offsetHeight + 10;
      panel.style.top = String(top) + 'px';
      panel.style.maxHeight = 'calc(100% - ' + String(top + 14) + 'px)';
    }

    function renderPanel() {
      if (!panel) return;
      var file = getFile();
      var context = currentContext();
      var previousList = panel.querySelector('[data-xmind-execution-list]');
      var scrollTop = previousList ? previousList.scrollTop : 0;
      var selectedLabel = context ? context.label : '请选择复用子项';
      var headers = statuses.map(function(status) {
        return '<button type="button" class="xmind-execution-locate" data-xmind-execution-locate="' + status + '" data-execution-status="' + status + '"'
          + ' aria-pressed="' + String(Boolean(location && location.status === status && location.contextKey === selectedKey)) + '"'
          + ' title="点击逐个定位' + status + '用例">' + status + '</button>';
      }).join('');
      var items = contexts.map(function(entry, index) {
        var counts = [0, 0, 0, 0, 0];
        rows.forEach(function(row) {
          var status = statusForRow(row, entry, file && file.reuseEnabled);
          if (status) counts[statuses.indexOf(status)] += 1;
        });
        var total = counts.reduce(function(sum, count) { return sum + count; }, 0);
        var countHtml = counts.map(function(count, statusIndex) {
          return '<span data-execution-status="' + statuses[statusIndex] + '" aria-label="' + statuses[statusIndex] + ' ' + count + ' 条">' + count + '</span>';
        }).join('');
        return '<button type="button" class="xmind-execution-row" data-xmind-execution-context="' + index + '" aria-pressed="' + String(entry.key === selectedKey) + '" title="' + escapeHtml(entry.label) + '">'
          + '<span class="xmind-execution-row-label">' + escapeHtml(entry.label) + '<small>' + total + ' 条</small></span>' + countHtml + '</button>';
      }).join('');
      var missing = context && file && file.reuseEnabled ? rows.length - context.entries.size : 0;
      panel.innerHTML = '<div class="xmind-execution-heading"><strong>执行统计</strong><span>右键节点设置结果</span></div>'
        + '<div class="xmind-execution-current" aria-live="polite">当前执行：<strong>' + escapeHtml(selectedLabel) + '</strong></div>'
        + '<div class="xmind-execution-columns"><span>' + (file && file.reuseEnabled ? '复用子项' : '用例范围') + '</span>' + headers + '</div>'
        + '<div class="xmind-execution-list" data-xmind-execution-list>' + (items || '<div class="xmind-execution-empty">暂无复用子项，请先在列表添加子项。</div>') + '</div>'
        + (file && file.reuseEnabled ? '<div class="xmind-execution-hint">' + (context ? '点击子项可随时切换' : '请先点击一个子项开始执行')
          + (missing ? '；' + missing + ' 条用例无此子项，不参与本次执行' : '') + '</div>' : '')
        + '<div class="xmind-execution-message' + (messageError ? ' is-error' : '') + '" role="status">' + escapeHtml(message) + '</div>';
      var list = panel.querySelector('[data-xmind-execution-list]');
      if (list) list.scrollTop = scrollTop;
      syncPanelPosition();
    }

    // 标签作为文字的独立兄弟元素参与布局，避免覆盖内容，也不写入导图数据。
    function decorateNodes() {
      if (!container || destroyed || decorating) return;
      decorating = true;
      var layoutChanged = false;
      Array.prototype.forEach.call(container.querySelectorAll('me-tpc'), function(node) {
        var nodeData = node.nodeObj;
        var descriptor = executing && nodeData ? badgeById.get(String(nodeData.id)) : null;
        var children = nodeData && Array.isArray(nodeData.children) ? nodeData.children : [];
        var showBadge = descriptor && (!children.length || nodeData.expanded === false);
        var badge = node.querySelector('.xmind-execution-badge');
        if (!showBadge) {
          if (badge) {
            badge.remove();
            node.removeAttribute('data-xmind-execution-marked');
            layoutChanged = true;
          }
          return;
        }
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'xmind-execution-badge';
          var main = node.closest('me-main');
          if (main && main.classList.contains('lhs')) node.insertBefore(badge, node.firstChild);
          else node.appendChild(badge);
          node.setAttribute('data-xmind-execution-marked', '');
          layoutChanged = true;
        }
        if (badge.getAttribute('data-execution-status') !== descriptor.status) {
          badge.setAttribute('data-execution-status', descriptor.status);
          badge.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' + badgeIcons[descriptor.status] + '</svg>'
            + '<span class="xmind-execution-badge-label">' + escapeHtml(descriptor.label) + '</span>';
        }
        var bubble = badge.querySelector('.xmind-execution-link-count');
        if (descriptor.linkCount) {
          if (!bubble) {
            bubble = document.createElement('span');
            bubble.className = 'xmind-execution-link-count';
            badge.appendChild(bubble);
          }
          bubble.textContent = descriptor.linkCount;
          badge.setAttribute('data-xmind-result-links', '');
          badge.setAttribute('role', 'button');
          badge.setAttribute('tabindex', '0');
        } else {
          if (bubble) bubble.remove();
          badge.removeAttribute('data-xmind-result-links');
          badge.removeAttribute('role');
          badge.removeAttribute('tabindex');
        }
        badge.__tapExecutionPath = descriptor.path;
        badge.setAttribute('aria-label', '执行结果：' + descriptor.label + (descriptor.linkCount ? '，' + descriptor.linkCount + ' 个链接，点击编辑' : ''));
        badge.title = descriptor.title;
      });
      // 首次添加或折叠展开后按新尺寸重连，结果切换使用固定宽度，无需重排。
      if (layoutChanged && instance && typeof instance.linkDiv === 'function') instance.linkDiv();
      decorating = false;
    }

    function paint() {
      badgeById.clear();
      if (executing && instance) {
        var file = getFile();
        var context = currentContext();
        function visit(node, path) {
          if (!node) return;
          var descendants = pathIndex.get(JSON.stringify(path)) || [];
          var results = new Set();
          descendants.forEach(function(row) { results.add(context ? statusForRow(row, context, file && file.reuseEnabled) : ''); });
          var status = results.size === 1 ? Array.from(results)[0] : 'mixed';
          if (context && descendants.length) {
            var counts = new Map();
            descendants.forEach(function(row) {
              var result = statusForRow(row, context, file && file.reuseEnabled) || '无此子项';
              counts.set(result, (counts.get(result) || 0) + 1);
            });
            var detail = Array.from(counts.entries()).map(function(entry) { return entry[0] + ' ' + entry[1] + ' 条'; }).join('，');
            var linkCount = descendants.reduce(function(total, row) {
              var owner = file.reuseEnabled ? context.entries.get(row.index) : row.item;
              return total + (owner && Array.isArray(owner.defectLinks) ? owner.defectLinks : []).filter(function(link) {
                return link && String(link.url || '').trim();
              }).length;
            }, 0);
            badgeById.set(String(node.id), {
              status: status || 'missing',
              label: status === 'mixed' ? '结果不一' : (status || '无此子项'),
              path: path,
              linkCount: linkCount,
              title: context.label + ' · ' + descendants.length + ' 条用例\n' + detail + '\n右键结果添加链接' + (linkCount ? '；点击编辑 ' + linkCount + ' 个链接' : ''),
            });
          }
          (Array.isArray(node.children) ? node.children : []).forEach(function(child) {
            visit(child, path.concat([String(child.topic || '').trim()]));
          });
        }
        visit(instance.nodeData, []);
      }
      decorateNodes();
    }

    function syncButtons() {
      if (!button) return;
      button.disabled = editing;
      button.textContent = executing ? '退出执行' : '执行模式';
      button.setAttribute('aria-pressed', String(executing));
      var editButton = container.querySelector('[data-mind-action="edit-enter"]');
      if (editButton) editButton.disabled = executing;
    }

    function toggleExecution() {
      if (destroyed || editing) return;
      hideMenu();
      location = null;
      clearLocatedNode();
      executing = !executing;
      message = '';
      messageError = false;
      container.classList.toggle('is-executing', executing);
      panel.classList.toggle('hidden', !executing);
      if (executing) {
        readContexts();
        renderPanel();
      }
      syncButtons();
      paint();
    }

    // 按完整路径找到用例末端，并仅展开通往目标的折叠分支。
    function revealCaseNode(row) {
      var node = instance && instance.nodeData;
      for (var depth = 0; node && depth < row.path.length; depth += 1) {
        if (node.expanded === false && typeof instance.expandNode === 'function') {
          var parent = instance.findEle(node.id);
          if (parent) instance.expandNode(parent, true);
        }
        var topic = row.path[depth];
        node = (Array.isArray(node.children) ? node.children : []).find(function(child) {
          return child && String(child.topic || '').trim() === topic;
        });
      }
      return node ? instance.findEle(node.id) : null;
    }

    function locateResult(status) {
      if (!executing || editing || destroyed || statuses.indexOf(status) === -1) return;
      hideMenu();
      readContexts();
      var file = getFile();
      var context = currentContext();
      var matches = context ? rows.filter(function(row) {
        return statusForRow(row, context, file && file.reuseEnabled) === status;
      }) : [];
      var lastIndex = location && location.contextKey === selectedKey && location.status === status ? location.caseIndex : -1;
      var nextIndex = matches.findIndex(function(row) { return row.index > lastIndex; });
      if (nextIndex < 0) nextIndex = 0;
      clearLocatedNode();
      messageError = false;
      location = { contextKey: selectedKey, status: status, caseIndex: -1 };
      if (!context || !matches.length) {
        message = !context ? '请先选择复用子项，再定位执行结果' : '当前' + (file && file.reuseEnabled ? '子项' : '用例') + '暂无' + status + '用例';
        renderPanel();
        return;
      }
      var row = matches[nextIndex];
      var node = revealCaseNode(row);
      if (!node) {
        message = '未找到对应用例节点，请重新打开导图';
        renderPanel();
        return;
      }
      if (typeof instance.clearSelection === 'function') instance.clearSelection();
      paint();
      node.classList.add('xmind-execution-located');
      node.setAttribute('data-xmind-execution-case-index', String(row.index));
      location.caseIndex = row.index;
      message = '已定位：' + status + ' ' + (nextIndex + 1) + '/' + matches.length + ' · 用例 ' + (row.index + 1) + '：' + String(row.item.title || '未命名用例');
      instance.__tapViewportInteracted = true;
      var center = function() {
        if (!destroyed && executing && node.isConnected && node.classList.contains('xmind-execution-located')) {
          mindApi.centerMindNode(instance, node.nodeObj.id);
        }
      };
      renderPanel();
      center();
      centerFrame = window.requestAnimationFrame(center);
      // 等待展开及搜索定位的延迟布局完成，快速连点时旧任务会被取消。
      centerTimer = setTimeout(center, 160);
    }

    function onPanelClick(event) {
      var locateButton = event.target && event.target.closest ? event.target.closest('[data-xmind-execution-locate]') : null;
      if (locateButton) {
        locateResult(locateButton.getAttribute('data-xmind-execution-locate'));
        var currentButton = panel.querySelector('[data-xmind-execution-locate="' + locateButton.getAttribute('data-xmind-execution-locate') + '"]');
        if (currentButton) currentButton.focus({ preventScroll: true });
        return;
      }
      var target = event.target && event.target.closest ? event.target.closest('[data-xmind-execution-context]') : null;
      if (!executing || !target) return;
      var context = contexts[Number(target.getAttribute('data-xmind-execution-context'))];
      if (!context) return;
      hideMenu();
      location = null;
      clearLocatedNode();
      message = '';
      messageError = false;
      selectedKey = context.key;
      readContexts();
      renderPanel();
      paint();
      var selected = panel.querySelector('[data-xmind-execution-context][aria-pressed="true"]');
      if (selected) selected.focus({ preventScroll: true });
    }

    function showError(error) {
      if (destroyed) return;
      messageError = true;
      message = '结果保存失败：' + (error && error.message ? error.message : '请重试');
      renderPanel();
      if (typeof options.showToast === 'function') options.showToast(message, 'err', 5000);
    }

    function getNodeActions(meta) {
      if (!executing || editing || !meta) return [];
      var targets = targetsForPath(meta.path);
      meta.executionContextKey = selectedKey;
      var badgeTarget = meta.interactionTarget && meta.interactionTarget.closest ? meta.interactionTarget.closest('.xmind-execution-badge') : null;
      if (badgeTarget) return [{ id: 'result-add-links', label: '添加链接', disabled: !targets.length }];
      var related = pathIndex.get(JSON.stringify(meta.path || [])) || [];
      var all = related.length > 1;
      // 即使多个用例的结构完全相同，也按真实用例数展示批量操作。
      return [0, 2, 1, 3, 4].map(function(index) {
        return {
          id: 'execute-' + actionNames[index],
          label: (all ? '全部' : '') + statuses[index],
          executionStatus: statuses[index],
          disabled: !targets.length,
        };
      });
    }

    function onNodeAction(actionId, meta) {
      if (!executing || editing || destroyed || !meta) return;
      if (meta.executionContextKey !== selectedKey) return;
      if (actionId === 'result-add-links') {
        openResultLinks(meta.path);
        return;
      }
      var statusIndex = actionNames.indexOf(String(actionId || '').replace(/^execute-/, ''));
      if (statusIndex < 0 || String(actionId).indexOf('execute-') !== 0) return;
      try {
        var targets = targetsForPath(meta.path);
        if (!targets.length) return;
        var updated = api.updateTempExecExecutionResults(options.fileId, targets, statuses[statusIndex], { onError: showError });
        clearLocatedNode();
        messageError = false;
        message = '已更新 ' + updated + ' 条用例为' + statuses[statusIndex];
        readContexts();
        renderPanel();
        paint();
      } catch (error) {
        showError(error);
      }
    }

    function onEditStateChange(state) {
      editing = Boolean(state && (state.editing || state.pendingSave));
      syncButtons();
    }

    function openResultLinks(path) {
      if (!executing || editing || destroyed) return;
      hideMenu();
      linkEditor = window.app.tempExecResultLinks.open({
        api: api,
        fileId: options.fileId,
        targets: targetsForPath(path),
        escapeHtml: escapeHtml,
        onSaved: function() {
          if (destroyed) return;
          message = '链接已保存';
          messageError = false;
          readContexts();
          renderPanel();
          paint();
        },
      });
    }

    function onBadgeInteraction(event) {
      var badge = event.target && event.target.closest ? event.target.closest('[data-xmind-result-links]') : null;
      if (!executing || !badge || !container.contains(badge)) return;
      if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type !== 'dblclick') openResultLinks(badge.__tapExecutionPath);
    }

    function attach(mindInstance) {
      instance = mindInstance;
      var editGroup = container.querySelector('.xmind-edit-group');
      if (!editGroup) return;
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary xmind-edit-btn xmind-execution-toggle';
      button.setAttribute('data-xmind-execution-toggle', '');
      editGroup.insertBefore(button, editGroup.firstChild);
      button.addEventListener('click', toggleExecution);
      panel = document.createElement('aside');
      panel.className = 'xmind-execution-panel hidden';
      panel.setAttribute('data-mind-controls', '');
      panel.setAttribute('aria-label', 'XMind 执行统计');
      container.appendChild(panel);
      panel.addEventListener('click', onPanelClick);
      document.addEventListener('click', onBadgeInteraction, true);
      document.addEventListener('dblclick', onBadgeInteraction, true);
      document.addEventListener('keydown', onBadgeInteraction, true);
      if (instance.bus && typeof instance.bus.addListener === 'function') instance.bus.addListener('linkDiv', decorateNodes);
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(syncPanelPosition);
        resizeObserver.observe(container.querySelector('.xmind-structure-controls'));
      }
      syncButtons();
      if (options.initialState && options.initialState.executing && !editing) toggleExecution();
    }

    function destroy() {
      if (linkEditor) linkEditor.close();
      document.removeEventListener('click', onBadgeInteraction, true);
      document.removeEventListener('dblclick', onBadgeInteraction, true);
      document.removeEventListener('keydown', onBadgeInteraction, true);
      executing = false;
      clearLocatedNode();
      hideMenu();
      decorateNodes();
      badgeById.clear();
      destroyed = true;
      if (resizeObserver) resizeObserver.disconnect();
      if (instance && instance.bus && typeof instance.bus.removeListener === 'function') instance.bus.removeListener('linkDiv', decorateNodes);
      if (button) button.removeEventListener('click', toggleExecution);
      if (panel) panel.removeEventListener('click', onPanelClick);
    }

    return {
      attach: attach,
      destroy: destroy,
      isExecuting: function() { return executing; },
      getViewState: function() { return { executing: executing, selectedKey: selectedKey }; },
      syncPanelPosition: syncPanelPosition,
      getNodeActions: getNodeActions,
      onNodeAction: onNodeAction,
      onEditStateChange: onEditStateChange,
    };
  }

  window.app = window.app || {};
  window.app.tempExecXmindExecution = { create: create };
})();
