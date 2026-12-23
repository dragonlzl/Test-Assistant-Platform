(function() {
  var activeEditor = null;
  var linkIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 12 4-4m-6.5 1.5-1 1a3.54 3.54 0 0 0 5 5l2-2m-1-7 1-1a3.54 3.54 0 0 1 5 5l-2 2"/></svg>';

  // 列表和导图共享草稿面板；只有保存才写入对应的用例/子项。
  function open(options) {
    if (activeEditor) return activeEditor;
    var api = options.api;
    var escapeHtml = options.escapeHtml;
    var targets = options.targets || [];
    var choosingReuse = options.targetKind === 'reuse';
    if (!targets.length) return null;
    var target = null;
    var originalLinks = [];
    var saving = false;
    var closed = false;
    var previousFocus = document.activeElement;
    var previousOverflow = document.body.style.overflow;
    var overlay = document.createElement('div');
    overlay.className = 'result-links-overlay';
    overlay.setAttribute('data-mind-controls', '');
    overlay.innerHTML = '<section class="result-links-dialog" role="dialog" aria-modal="true" aria-labelledby="resultLinksTitle">'
      + '<div class="result-links-header"><div class="result-links-icon">' + linkIcon + '</div>'
      + '<div><h2 id="resultLinksTitle">执行结果链接</h2><p>为当前执行结果记录相关链接</p></div>'
      + '<button type="button" class="result-links-close" data-result-links-close aria-label="关闭链接面板">×</button></div>'
      + '<div class="result-links-body"></div><div class="result-links-error" role="alert"></div>'
      + '<div class="result-links-footer"><span data-result-links-count></span><button type="button" class="secondary" data-result-links-close>取消</button>'
      + '<button type="button" class="result-links-save" data-result-links-save>保存</button></div></section>';
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    var body = overlay.querySelector('.result-links-body');
    var errorBox = overlay.querySelector('.result-links-error');
    var saveButton = overlay.querySelector('[data-result-links-save]');
    var counter = overlay.querySelector('[data-result-links-count]');

    function showError(error) {
      errorBox.textContent = error && error.message ? error.message : String(error || '链接保存失败，请重试');
    }

    function readDraft() {
      return Array.prototype.map.call(body.querySelectorAll('[data-result-link-row]'), function(row) {
        return { id: row.getAttribute('data-link-id') || '', url: row.querySelector('input').value.trim() };
      });
    }

    function updateCount() {
      var count = readDraft().filter(function(link) { return link.url; }).length;
      counter.textContent = target ? count + ' 个链接' : (choosingReuse ? '先选择一个子项' : '先选择一条用例');
      Array.prototype.forEach.call(body.querySelectorAll('[data-result-link-row]'), function(row, index) {
        row.querySelector('.result-link-number').textContent = index + 1;
        row.querySelector('input').setAttribute('aria-label', '链接 ' + (index + 1));
        row.querySelector('[data-result-link-open]').disabled = !row.querySelector('input').value.trim();
      });
    }

    function appendRow(link, focus) {
      var row = document.createElement('div');
      row.className = 'result-link-row';
      row.setAttribute('data-result-link-row', '');
      row.setAttribute('data-link-id', link && link.id ? link.id : '');
      row.innerHTML = '<span class="result-link-number"></span><input type="url" placeholder="粘贴链接，或输入网址" autocomplete="off" spellcheck="false">'
        + '<button type="button" class="result-link-open" data-result-link-open title="在新标签页打开">打开 ↗</button>'
        + '<button type="button" class="result-link-remove" data-result-link-remove aria-label="删除此链接">×</button>';
      row.querySelector('input').value = link && link.url ? link.url : '';
      body.querySelector('.result-links-list').appendChild(row);
      updateCount();
      if (focus) row.querySelector('input').focus();
    }

    function chooseTarget(index) {
      try {
        var nextTarget = targets[index];
        var context = api.getTempExecResultLinks(options.fileId, nextTarget);
        target = nextTarget;
        originalLinks = context.links;
        body.innerHTML = '<div class="result-links-context"><span class="result-links-scope">' + linkIcon + escapeHtml(context.label) + '</span>'
          + '<span class="result-links-status" data-execution-status="' + escapeHtml(context.status || '未执行') + '">' + escapeHtml(context.status || '未执行') + '</span></div>'
          + '<div class="result-links-case"><strong>' + escapeHtml(target.item.title || '未命名用例') + '</strong>'
          + '<span>' + escapeHtml(target.item.expected || '') + '</span></div>'
          + '<div class="result-links-list"></div><button type="button" class="result-link-add" data-result-link-add>＋ 添加更多链接</button>';
        (originalLinks.length ? originalLinks : [{ url: '' }]).forEach(function(link) { appendRow(link, false); });
        errorBox.textContent = '';
        saveButton.disabled = false;
        body.querySelector('input').focus();
      } catch (error) {
        showError(error);
      }
    }

    function close(force) {
      if (closed || (saving && force !== true)) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocus, true);
      overlay.remove();
      document.body.style.overflow = previousOverflow;
      activeEditor = null;
      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus({ preventScroll: true });
    }

    function setSaving(value) {
      saving = value;
      overlay.setAttribute('aria-busy', String(value));
      Array.prototype.forEach.call(overlay.querySelectorAll('button, input'), function(control) { control.disabled = value; });
      saveButton.textContent = value ? '保存中…' : '保存';
      if (!value) updateCount();
    }

    function save() {
      if (!target || saving) return;
      errorBox.textContent = '';
      var draft = readDraft();
      var invalid = draft.findIndex(function(link) { return link.url && !api.normalizeTempExecResultLinkUrl(link.url); });
      if (invalid !== -1) {
        showError('第 ' + (invalid + 1) + ' 条链接无效，请输入 http 或 https 链接');
        body.querySelectorAll('input')[invalid].focus();
        return;
      }
      try {
        setSaving(true);
        Promise.resolve(api.saveTempExecResultLinks(options.fileId, target, draft, originalLinks)).then(function() {
          if (closed) return;
          if (typeof options.onSaved === 'function') options.onSaved();
          close(true);
        }).catch(function(error) {
          if (closed) return;
          setSaving(false);
          showError('保存失败：' + (error && error.message ? error.message : '请重试'));
          saveButton.focus();
        });
      } catch (error) {
        setSaving(false);
        showError(error);
      }
    }

    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
      } else if (event.key === 'Tab') {
        var controls = Array.prototype.filter.call(overlay.querySelectorAll('button:not(:disabled), input:not(:disabled)'), function(control) { return control.getClientRects().length; });
        var first = controls[0];
        var last = controls[controls.length - 1];
        if (!first || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
          event.preventDefault();
          if (first) (event.shiftKey ? last : first).focus();
        }
      } else if (event.key === 'Enter' && event.target.tagName === 'INPUT') {
        event.preventDefault();
        save();
      }
    }

    function onFocus(event) {
      if (!closed && !overlay.contains(event.target)) overlay.querySelector('button').focus();
    }

    overlay.addEventListener('click', function(event) {
      if (event.target === overlay || event.target.closest('[data-result-links-close]')) { close(); return; }
      if (saving) return;
      var choice = event.target.closest('[data-result-links-target]');
      if (choice) { chooseTarget(Number(choice.getAttribute('data-result-links-target'))); return; }
      if (event.target.closest('[data-result-link-add]')) { appendRow({ url: '' }, true); return; }
      var row = event.target.closest('[data-result-link-row]');
      if (row && event.target.closest('[data-result-link-remove]')) {
        row.remove();
        if (!body.querySelector('input')) appendRow({ url: '' }, true);
        else body.querySelector('input').focus();
        updateCount();
      } else if (row && event.target.closest('[data-result-link-open]')) {
        var url = api.normalizeTempExecResultLinkUrl(row.querySelector('input').value);
        if (!url) { showError('请填写有效的 http 或 https 链接'); return; }
        errorBox.textContent = '';
        window.open(url, '_blank', 'noopener,noreferrer');
      } else if (event.target.closest('[data-result-links-save]')) save();
    });
    overlay.addEventListener('input', function() { errorBox.textContent = ''; updateCount(); });
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus, true);
    activeEditor = { close: function() { close(true); } };
    if (targets.length === 1) chooseTarget(0);
    else {
      saveButton.disabled = true;
      body.innerHTML = '<p class="result-links-picker-hint">' + (choosingReuse ? '选择要添加或编辑缺陷链接的子项。' : '此结果对应多条用例，请选择要编辑链接的用例。') + '</p>'
        + '<div class="result-links-picker">' + targets.map(function(entry, index) {
          var context;
          try { context = api.getTempExecResultLinks(options.fileId, entry); } catch (error) { return ''; }
          var count = context.links.filter(function(link) { return link.url.trim(); }).length;
          return '<button type="button" data-result-links-target="' + index + '"><span class="result-link-number">' + (choosingReuse ? index + 1 : entry.index + 1) + '</span>'
            + '<span><strong>' + escapeHtml(choosingReuse ? context.label : entry.item.title || '未命名用例') + '</strong><small>' + escapeHtml(choosingReuse ? context.status || '未执行' : context.label + ' · ' + (entry.item.expected || '')) + '</small></span>'
            + '<span>' + count + ' 个链接 ›</span></button>';
        }).join('') + '</div>';
      updateCount();
      overlay.querySelector('button').focus();
    }
    return activeEditor;
  }

  window.app = window.app || {};
  window.app.tempExecResultLinks = { open: open };
})();
