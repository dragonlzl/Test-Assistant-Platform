(function() {
  // 专注区只提供切换入口，当前用例仍由执行核心统一管理。
  function create(options) {
    var container = options.container;
    var state = options.state;
    var api = options.api;
    var escapeHtml = options.escapeHtml;
    var editing = container.classList.contains('is-editing');
    var collapsed = options.collapsed === true;
    var savedScrollTop = options.scrollTop || 0;
    var panel = document.createElement('aside');
    panel.className = 'xmind-focus-panel';
    panel.id = container.id + 'FocusPanel';
    panel.setAttribute('data-mind-controls', '');
    panel.setAttribute('aria-label', '专注区用例切换');
    container.appendChild(panel);
    var toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.className = 'secondary xmind-search-btn xmind-focus-toggle';
    toggleButton.setAttribute('data-xmind-focus-toggle', '');
    toggleButton.setAttribute('aria-controls', panel.id);
    toggleButton.innerHTML = '<span>用例切换</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';
    var searchInput = container.querySelector('[data-mind-search-input]');
    if (searchInput) searchInput.parentNode.insertBefore(toggleButton, searchInput);
    var resizeObserver = null;

    function getFiles() {
      return (Array.isArray(state.tempExecFocus) ? state.tempExecFocus : []).map(function(id) {
        return api.getTempExecFile(id);
      }).filter(Boolean);
    }

    function syncPosition() {
      var controls = container.querySelector('.xmind-structure-controls');
      var top = controls ? controls.offsetTop + controls.offsetHeight + 10 : 64;
      container.classList.toggle('has-stacked-xmind-panels', container.clientWidth <= 640);
      panel.style.top = top + 'px';
      panel.style.maxHeight = 'min(' + (container.clientWidth <= 640 ? 130 : 360) + 'px, calc(100% - ' + (top + 14) + 'px))';
      if (typeof options.onLayout === 'function') options.onLayout();
    }

    function getScrollTop() {
      var list = panel.querySelector('.xmind-focus-list');
      return list && !collapsed ? list.scrollTop : savedScrollTop;
    }

    function syncVisibility() {
      panel.classList.toggle('hidden', collapsed);
      toggleButton.setAttribute('aria-expanded', String(!collapsed));
      var label = collapsed ? '展开用例切换' : '收起用例切换';
      toggleButton.setAttribute('aria-label', label);
      toggleButton.title = label;
      syncPosition();
    }

    function togglePanel() {
      savedScrollTop = getScrollTop();
      collapsed = !collapsed;
      syncVisibility();
      var list = panel.querySelector('.xmind-focus-list');
      if (list && !collapsed) list.scrollTop = savedScrollTop;
    }

    function render() {
      var scrollTop = getScrollTop();
      var files = getFiles();
      var activeId = String(state.tempExecActiveId || '');
      panel.innerHTML = '<div class="xmind-focus-heading"><strong>专注区用例</strong><span>' + files.length + ' 份</span></div>'
        + '<div class="xmind-focus-list">' + files.map(function(file, index) {
          var active = String(file.id) === activeId;
          var count = Array.isArray(file.cases) ? file.cases.length : 0;
          var disabled = editing || file._casesLoading;
          return '<button type="button" class="xmind-focus-item" data-xmind-focus-index="' + index + '" aria-pressed="' + active + '" title="' + escapeHtml(file.name || '未命名用例') + '"' + (disabled ? ' disabled' : '') + '>'
            + '<span class="xmind-focus-item-name">' + escapeHtml(file.name || '未命名用例') + '</span>'
            + '<span class="xmind-focus-item-count">' + (file._casesLoading ? '加载中' : count + ' 条') + '</span>'
            + (active ? '<span class="xmind-focus-current">当前</span>' : '') + '</button>';
        }).join('') + (files.length ? '' : '<div class="xmind-focus-empty">暂无专注用例，可在列表中加入专注区。</div>') + '</div>'
        + '<div class="xmind-focus-hint">' + (editing ? '请先保存或取消编辑后再切换' : '点击切换，与列表同步') + '</div>';
      var list = panel.querySelector('.xmind-focus-list');
      syncPosition();
      savedScrollTop = scrollTop;
      if (list && !collapsed) list.scrollTop = scrollTop;
    }

    function onClick(event) {
      var target = event.target && event.target.closest ? event.target.closest('[data-xmind-focus-index]') : null;
      if (!target || target.disabled || editing) return;
      var file = getFiles()[Number(target.getAttribute('data-xmind-focus-index'))];
      if (!file || file._casesLoading || String(file.id) === String(state.tempExecActiveId || '')) return;
      api.setTempExecActive(file.id);
    }

    panel.addEventListener('click', onClick);
    toggleButton.addEventListener('click', togglePanel);
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(syncPosition);
      resizeObserver.observe(container.querySelector('.xmind-structure-controls'));
      resizeObserver.observe(panel);
    }
    render();
    syncVisibility();
    return {
      render: render,
      getScrollTop: getScrollTop,
      isCollapsed: function() { return collapsed; },
      onEditStateChange: function(editState) {
        var next = Boolean(editState && (editState.editing || editState.pendingSave));
        if (editing === next) return;
        editing = next;
        render();
      },
      destroy: function() {
        if (resizeObserver) resizeObserver.disconnect();
        toggleButton.removeEventListener('click', togglePanel);
        toggleButton.remove();
        panel.removeEventListener('click', onClick);
        panel.remove();
      },
    };
  }

  window.app = window.app || {};
  window.app.tempExecXmindNavigation = { create: create };
})();
