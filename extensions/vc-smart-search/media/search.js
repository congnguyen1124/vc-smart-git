/* global acquireVsCodeApi */
(() => {
  const vscode = acquireVsCodeApi();
  const byId = (id) => document.getElementById(id);
  const query = byId('query');
  const scope = byId('scope');
  const mask = byId('mask');
  const ignored = byId('ignored');
  const count = byId('count');
  const status = byId('status');
  const results = byId('results');
  const preview = byId('preview');
  const open = byId('open');
  const split = byId('split');
  const toggles = ['case', 'word', 'regex'].map(byId);
  const saved = vscode.getState() ?? {};
  let items = [];
  let active = -1;
  let request = Date.now();
  let timer;
  let previewTimer;
  let hasConfiguration = false;
  let searchPending = false;

  query.value = saved.text ?? '';
  mask.value = saved.mask ?? '';
  ignored.checked = saved.includeIgnored ?? false;
  toggles.forEach((toggle, index) => {
    toggle.setAttribute('aria-pressed', String(saved.toggles?.[index] === true));
    toggle.addEventListener('click', () => {
      toggle.setAttribute('aria-pressed', String(!pressed(toggle)));
      schedule();
      query.focus();
    });
  });

  function pressed(element) {
    return element.getAttribute('aria-pressed') === 'true';
  }

  function schedule(delay = 160) {
    if (!hasConfiguration) return;
    clearTimeout(timer);
    request++;
    searchPending = true;
    showResults([], query.value ? 'Searching…' : 'Enter text to search saved files in the project.');
    count.textContent = '';
    const options = {
      text: query.value,
      scope: Number(scope.value),
      mask: mask.value,
      includeIgnored: ignored.checked,
      toggles: toggles.map(pressed),
    };
    vscode.setState(options);
    timer = setTimeout(() => {
      searchPending = false;
      const [matchCase, wholeWord, regex] = options.toggles;
      vscode.postMessage({ type: 'search', request, ...options, matchCase, wholeWord, regex });
    }, delay);
  }

  function appendMatch(element, text, start, end) {
    if (end <= start || start >= text.length) {
      element.textContent = text;
      return;
    }
    start = Math.max(0, start);
    element.append(text.slice(0, start));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, end);
    element.append(mark, text.slice(end));
  }

  function showResults(nextItems, message) {
    items = nextItems;
    active = -1;
    clearTimeout(previewTimer);
    status.hidden = !message;
    status.textContent = message;
    results.replaceChildren();
    results.scrollTop = 0;
    query.setAttribute('aria-expanded', String(items.length > 0));
    query.removeAttribute('aria-activedescendant');
    for (const item of items) {
      const row = document.createElement('li');
      row.id = `match-${item.id}`;
      row.dataset.id = String(item.id);
      row.title = `${item.label}:${item.line}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      const snippet = document.createElement('span');
      snippet.className = 'snippet';
      appendMatch(snippet, item.snippet, item.snippetStart, item.snippetEnd);
      const position = document.createElement('span');
      position.className = 'position';
      position.textContent = `${item.file}:${item.line}`;
      row.append(snippet, position);
      results.append(row);
    }
    if (items.length) {
      select(0);
    } else {
      open.disabled = split.disabled = true;
      byId('file').textContent = 'Preview';
      byId('path').textContent = '';
      preview.textContent = 'Select a result to preview the matching line.';
    }
  }

  function select(index) {
    const item = items[index];
    if (!item || active === index) return;
    results.children[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const row = results.children[active];
    row.setAttribute('aria-selected', 'true');
    row.scrollIntoView({ block: 'nearest' });
    query.setAttribute('aria-activedescendant', row.id);
    open.disabled = split.disabled = false;
    byId('file').textContent = item.file;
    byId('path').textContent = item.label;
    preview.textContent = 'Loading preview…';
    clearTimeout(previewTimer);
    const selectedRequest = request;
    previewTimer = setTimeout(() => {
      vscode.postMessage({ type: 'preview', request: selectedRequest, id: item.id });
    }, 55);
  }

  function openMatch(side) {
    const item = items[active];
    if (item) vscode.postMessage({ type: 'open', request, id: item.id, side });
  }

  query.addEventListener('input', () => schedule());
  mask.addEventListener('input', () => schedule());
  scope.addEventListener('change', () => schedule(0));
  ignored.addEventListener('change', () => schedule(0));
  byId('search').addEventListener('submit', (event) => {
    event.preventDefault();
  });
  results.addEventListener('pointerdown', (event) => {
    if (event.button === 0 && event.target.closest('li')) event.preventDefault();
  });
  results.addEventListener('click', (event) => {
    const row = event.target.closest('li');
    if (!row) return;
    select(Number(row.dataset.id));
    query.focus();
  });
  results.addEventListener('dblclick', (event) => {
    if (event.target.closest('li')) openMatch(false);
  });
  open.addEventListener('click', () => openMatch(false));
  split.addEventListener('click', () => openMatch(true));

  document.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      vscode.postMessage({ type: 'close' });
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      query.focus();
      query.select();
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      openMatch(true);
    } else if (event.key === 'Enter' && (event.target === query || event.target === mask)) {
      event.preventDefault();
      if (searchPending || event.target === mask) schedule(0);
      else openMatch(false);
    } else if (event.target === query && (event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      select(Math.max(0, Math.min(items.length - 1, active + step)));
    }
  });

  window.addEventListener('message', ({ data }) => {
    if (data.type === 'configure') {
      scope.replaceChildren(new Option('Entire project', '-1'));
      for (const option of data.scopes) scope.add(new Option(option.label, option.id));
      const desiredScope = !hasConfiguration && data.selected === -1 ? saved.scope ?? -1 : data.selected;
      scope.value = String(desiredScope);
      if (scope.selectedIndex === -1) scope.value = '-1';
      if (data.seed) query.value = data.seed;
      split.title = data.isMac ? 'Open to the Side (⌘ Enter)' : 'Open to the Side (Ctrl+Enter)';
      hasConfiguration = true;
      schedule(0);
      query.focus();
      query.select();
    } else if (data.request === request && data.type === 'results') {
      const suffix = data.limited ? '+' : '';
      count.textContent = query.value && (!data.error || data.matches)
        ? `${data.matches}${suffix} ${data.matches === 1 ? 'match' : 'matches'} · ${data.files}${suffix} ${data.files === 1 ? 'file' : 'files'}`
        : '';
      showResults(data.items, data.error || (data.items.length ? '' : query.value
        ? 'No matches. Try a different query or scope.' : 'Enter text to search saved files in the project.'));
    } else if (data.request === request && data.type === 'preview' && data.id === items[active]?.id) {
      preview.replaceChildren();
      if (data.error) {
        preview.textContent = data.error;
        return;
      }
      if (data.stale) {
        const note = document.createElement('div');
        note.className = 'status';
        note.textContent = 'The editor has changes. Match positions use the saved file.';
        preview.append(note);
      }
      for (const line of data.lines) {
        const row = document.createElement('div');
        row.className = line.selected ? 'code-row current' : 'code-row';
        const number = document.createElement('span');
        number.className = 'line-number';
        number.textContent = line.number;
        const code = document.createElement('code');
        if (line.selected && !data.stale) appendMatch(code, line.text, line.start, line.end);
        else code.textContent = line.text;
        row.append(number, code);
        preview.append(row);
      }
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
