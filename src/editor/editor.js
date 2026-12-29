(() => {
  'use strict';

  const DRAFT_KEY = 'logitsmd-editor-draft';
  const ICONS = {
    check: '<svg class="icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    x: '<svg class="icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>'
  };

  const els = {
    source: document.getElementById('source'),
    editorMeta: document.getElementById('editor-meta'),
    results: document.getElementById('results'),
    test: document.getElementById('test-btn'),
    run: document.getElementById('run-btn'),
    loadExample: document.getElementById('load-example'),
    previewState: document.getElementById('preview-state'),
    openTab: document.getElementById('open-tab'),
    previewEmpty: document.getElementById('preview-empty'),
    previewLoading: document.getElementById('preview-loading'),
    frame: document.getElementById('preview-frame')
  };

  const state = {
    ready: false,
    source: '',
    example: '',
    testedSource: null,
    testOk: false,
    hadTest: false,
    busy: false,
    renderedSource: null,
    previewUrl: null,
    awaitingFrame: false,
    runFailed: false
  };

  const canRun = () =>
    state.ready && !state.busy && state.testOk && state.testedSource === state.source;

  function makeIcon(name) {
    const template = document.createElement('template');
    template.innerHTML = ICONS[name];
    return template.content.firstElementChild;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // ----- Results strip ------------------------------------------------------

  function summaryText(summary) {
    const blocks = summary.blocks?.length ?? 0;
    const practices = summary.practices ?? 0;
    return [
      `${summary.title || summary.id} (${summary.id})`,
      `version ${summary.version}`,
      `renderer ${summary.rendererVersion}`,
      `${blocks} block${blocks === 1 ? '' : 's'}`,
      `${practices} practice`
    ].join(' · ');
  }

  function goToLine(line) {
    const lines = els.source.value.split('\n');
    const index = Math.max(0, Math.min(lines.length - 1, line - 1));
    let start = 0;
    for (let i = 0; i < index; i++) start += lines[i].length + 1;
    const end = start + lines[index].length;
    els.source.focus();
    els.source.setSelectionRange(start, end);
    const style = getComputedStyle(els.source);
    const lineHeight = parseFloat(style.lineHeight) || 21;
    const paddingTop = parseFloat(style.paddingTop) || 16;
    const visible = Math.max(0, els.source.clientHeight - paddingTop * 2);
    els.source.scrollTop = Math.max(0, index * lineHeight - visible / 2 + lineHeight / 2);
  }

  function renderResults(view) {
    const box = els.results;
    box.dataset.kind = view.kind;
    box.replaceChildren();

    if (view.kind === 'idle') {
      box.append(el('p', 'result-line', 'Not tested yet — write a lesson, then run Test.'));
      return;
    }
    if (view.kind === 'stale') {
      box.append(el('p', 'result-line', 'Source changed since the last test — run Test again to unlock Run.'));
      return;
    }
    if (view.kind === 'pending') {
      const head = el('div', 'result-head');
      head.append(el('span', 'spinner'), el('p', 'result-title', 'Running tests…'));
      box.append(head);
      return;
    }
    if (view.kind === 'passed') {
      const head = el('div', 'result-head');
      head.append(makeIcon('check'), el('p', 'result-title', 'Tests passed'));
      box.append(head, el('p', 'result-body', summaryText(view.summary)));
      return;
    }

    // failed
    const errors = view.errors ?? [];
    const head = el('div', 'result-head');
    head.append(makeIcon('x'), el('p', 'result-title', `Tests failed · ${errors.length} error${errors.length === 1 ? '' : 's'}`));
    box.append(head);

    const list = el('ul', 'error-list');
    for (const error of errors) {
      const line = Number.isFinite(error?.line) ? error.line : null;
      const item = line != null ? el('button', 'error-item') : el('div', 'error-item');
      if (line != null) {
        item.type = 'button';
        item.title = `Jump to line ${line}`;
        item.addEventListener('click', () => goToLine(line));
        item.append(el('span', 'error-line', `Line ${line}`));
      }
      item.append(el('span', 'error-message', String(error?.message ?? 'Unknown error')));
      const li = el('li');
      li.append(item);
      list.append(li);
    }
    box.append(list);
  }

  // ----- Controls & state ---------------------------------------------------

  function syncControls() {
    els.run.disabled = !canRun();
    els.test.disabled = !state.ready || state.busy;
    els.loadExample.disabled = !state.ready || state.busy;

    let runTitle;
    if (canRun()) runTitle = 'Render the preview (Ctrl+Shift+Enter)';
    else if (state.testOk && state.testedSource !== state.source) runTitle = 'Source changed — run Test again to unlock Run';
    else if (state.busy) runTitle = 'Working…';
    else runTitle = 'Run Test first — the preview only renders after tests pass';
    els.run.title = runTitle;
  }

  function syncPreviewState() {
    let value;
    if (state.awaitingFrame) value = 'running';
    else if (state.runFailed) value = 'failed';
    else if (state.renderedSource == null) value = 'idle';
    else if (state.source !== state.renderedSource) value = 'outdated';
    else value = 'ready';
    const labels = {idle: 'Not run', running: 'Rendering…', ready: 'Rendered', outdated: 'Outdated', failed: 'Failed'};
    els.previewState.dataset.state = value;
    els.previewState.textContent = labels[value];
  }

  function setBusy(value) {
    state.busy = value;
    els.test.setAttribute('aria-busy', value ? 'true' : 'false');
    els.run.setAttribute('aria-busy', value ? 'true' : 'false');
    syncControls();
  }

  function updateMeta() {
    const source = els.source.value;
    const lines = source.length ? source.split('\n').length : 0;
    els.editorMeta.textContent = `${lines} line${lines === 1 ? '' : 's'} · ${source.length.toLocaleString()} chars`;
  }

  function resetPreviewView() {
    state.renderedSource = null;
    state.previewUrl = null;
    state.awaitingFrame = false;
    state.runFailed = false;
    els.frame.hidden = true;
    els.frame.removeAttribute('src');
    els.previewLoading.hidden = true;
    els.previewEmpty.hidden = false;
    els.openTab.hidden = true;
    els.openTab.removeAttribute('href');
  }

  // ----- Draft persistence --------------------------------------------------

  function readDraft() {
    try {
      return window.localStorage.getItem(DRAFT_KEY);
    } catch {
      return null;
    }
  }

  function saveDraft() {
    try {
      window.localStorage.setItem(DRAFT_KEY, state.source);
    } catch {
      // Private mode or storage full: editing still works without a draft.
    }
  }

  // ----- Source changes -----------------------------------------------------

  function invalidateTest() {
    state.testedSource = null;
    state.testOk = false;
    state.runFailed = false;
  }

  function onSourceChanged() {
    state.source = els.source.value;
    updateMeta();
    saveDraft();
    if (state.testedSource !== state.source) {
      const hadTest = state.hadTest;
      invalidateTest();
      if (state.ready) renderResults({kind: hadTest ? 'stale' : 'idle'});
    }
    syncControls();
    syncPreviewState();
  }

  function setSource(text) {
    els.source.value = text;
    state.source = text;
    state.hadTest = false;
    invalidateTest();
    resetPreviewView();
    updateMeta();
    saveDraft();
  }

  // ----- Test & Run ---------------------------------------------------------

  async function runTest() {
    if (!state.ready || state.busy) return;
    const source = els.source.value;
    setBusy(true);
    renderResults({kind: 'pending'});

    let data = null;
    let fetchError = '';
    try {
      const response = await fetch('/api/test', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({source})
      });
      data = await response.json();
    } catch (error) {
      fetchError = `Could not reach the editor server: ${error?.message ?? error}`;
    }
    setBusy(false);

    // Ignore a response for text that has since been edited.
    if (els.source.value !== source) {
      syncControls();
      syncPreviewState();
      return;
    }

    state.hadTest = true;
    state.testedSource = source;
    state.runFailed = false;
    if (data && data.ok) {
      state.testOk = true;
      renderResults({kind: 'passed', summary: data.summary});
    } else {
      state.testOk = false;
      const errors = data?.errors?.length ? data.errors : [{line: null, message: fetchError || 'Tests failed.'}];
      renderResults({kind: 'failed', errors});
    }
    syncControls();
    syncPreviewState();
  }

  async function runPreview() {
    if (!canRun()) return;
    const source = state.source;
    setBusy(true);
    state.awaitingFrame = true;
    state.runFailed = false;
    els.previewEmpty.hidden = true;
    els.previewLoading.hidden = false;
    syncPreviewState();

    let response = null;
    let data = null;
    let fetchError = '';
    try {
      response = await fetch('/api/run', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({source})
      });
      data = await response.json();
    } catch (error) {
      fetchError = `Could not reach the editor server: ${error?.message ?? error}`;
    }

    if (response && response.ok && data && data.ok) {
      state.renderedSource = source;
      state.previewUrl = data.previewUrl;
      els.frame.hidden = false;
      els.previewLoading.hidden = false;
      els.openTab.href = data.previewUrl;
      els.openTab.hidden = false;
      els.frame.src = data.previewUrl;
      if (els.source.value === source) {
        state.testedSource = source;
        state.testOk = true;
        renderResults({kind: 'passed', summary: data.summary});
      }
    } else {
      state.awaitingFrame = false;
      state.runFailed = true;
      els.previewLoading.hidden = true;
      if (state.renderedSource == null) els.previewEmpty.hidden = false;
      const errors = data?.errors?.length
        ? data.errors
        : [{line: null, message: fetchError || `Run failed (${response?.status ?? 'network error'}).`}];
      if (els.source.value === source) {
        state.testedSource = source;
        state.testOk = false;
        renderResults({kind: 'failed', errors});
      }
    }

    setBusy(false);
    syncControls();
    syncPreviewState();
  }

  function loadExample() {
    if (!state.ready || state.busy || !state.example) return;
    setSource(state.example);
    renderResults({kind: 'idle'});
    syncControls();
    syncPreviewState();
    els.source.focus();
  }

  // ----- Wiring -------------------------------------------------------------

  els.frame.addEventListener('load', () => {
    if (!state.awaitingFrame) return;
    state.awaitingFrame = false;
    els.previewLoading.hidden = true;
    syncPreviewState();
  });

  els.source.addEventListener('input', onSourceChanged);
  els.test.addEventListener('click', runTest);
  els.run.addEventListener('click', runPreview);
  els.loadExample.addEventListener('click', loadExample);

  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      if (!state.ready) return;
      event.preventDefault();
      if (event.shiftKey) {
        if (canRun()) runPreview();
      } else if (!state.busy) {
        runTest();
      }
    }
  });

  async function boot() {
    try {
      const response = await fetch('/api/meta');
      if (!response.ok) throw new Error(`meta request failed (${response.status})`);
      const meta = await response.json();
      state.example = meta.example?.source ?? '';
      state.ready = true;
      const initial = readDraft();
      setSource(initial == null ? state.example : initial);
      renderResults({kind: 'idle'});
      syncPreviewState();
      syncControls();
    } catch (error) {
      state.ready = false;
      renderResults({
        kind: 'failed',
        errors: [{line: null, message: `Could not load the editor: ${error?.message ?? error}`}]
      });
      syncControls();
      syncPreviewState();
    }
  }

  boot();
})();
