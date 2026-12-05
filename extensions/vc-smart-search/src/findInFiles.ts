import { randomBytes } from 'node:crypto';
import { relative } from 'node:path';
import * as vscode from 'vscode';
import { resolveRipgrep, runTextSearch, searchArguments, type Match, type TextQuery } from './ripgrep';

const matchLimit = 500;
const displayLimit = 300;
const viewType = 'vcSmartSearch.findInFiles';

interface Target {
  uri: vscode.Uri;
  label: string;
}

interface Hit extends Match {
  id: number;
  uri: vscode.Uri;
  label: string;
  file: string;
}

export class FindInFiles implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private targets: Target[] = [];
  private scope?: vscode.Uri;
  private fromEditor = '';
  private lastQuery = '';
  private request = -1;
  private hits: Hit[] = [];
  private cancellation?: AbortController;
  private previewSequence = 0;

  constructor(private readonly extensionUri: vscode.Uri) {}

  show(directory?: vscode.Uri): void {
    if (!vscode.workspace.workspaceFolders?.length) {
      void vscode.window.showInformationMessage('Open a folder or workspace to search for text.');
      return;
    }
    const editor = vscode.window.activeTextEditor;
    const selection = editor?.selection;
    const selected = selection && !selection.isEmpty && selection.isSingleLine
      ? editor.document.getText(selection) : '';
    this.fromEditor = selected.slice(0, 2048);
    if (directory || !this.panel) {
      this.scope = directory;
    } else if (editor) {
      this.scope = undefined;
    }

    if (this.panel) {
      this.panel.reveal();
      this.configure();
      return;
    }

    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel(viewType, 'Find in Files', vscode.ViewColumn.Active, {
      enableScripts: true,
      localResourceRoots: [media],
    });
    this.panel = panel;
    const messages = panel.webview.onDidReceiveMessage((message: unknown) => this.receive(message));
    panel.onDidDispose(() => {
      messages.dispose();
      this.cancellation?.abort();
      this.panel = undefined;
      this.hits = [];
      this.request = -1;
    });
    panel.webview.html = getHtml(panel.webview, media);
  }

  dispose(): void {
    this.panel?.dispose();
  }

  private post(message: object): void {
    void this.panel?.webview.postMessage(message);
  }

  private configure(): void {
    this.targets = (vscode.workspace.workspaceFolders ?? []).map(({ uri, name }) => ({ uri, label: name }));
    const workspaceCount = this.targets.length;
    const directory = this.scope;
    let selected = directory ? this.targets.findIndex(({ uri }) => directory.toString() === uri.toString()) : -1;
    if (directory && selected === -1) {
      selected = this.targets.length;
      this.targets.push({ uri: directory, label: vscode.workspace.asRelativePath(directory) });
    }
    this.post({
      type: 'configure',
      scopes: this.targets.map(({ label }, id) => ({
        id, label: id < workspaceCount ? `Workspace · ${label}` : `Folder · ${label}`,
      })),
      selected,
      seed: this.fromEditor || this.lastQuery,
      isMac: process.platform === 'darwin',
    });
    this.fromEditor = '';
  }

  private receive(value: unknown): void {
    if (!value || typeof value !== 'object') return;
    const message = value as Record<string, unknown>;
    if (message.type === 'ready') {
      this.configure();
    } else if (message.type === 'close') {
      this.dispose();
    } else if (message.type === 'search') {
      if (!Number.isSafeInteger(message.request) || !Number.isSafeInteger(message.scope)) return;
      if (typeof message.text !== 'string' || typeof message.mask !== 'string') return;
      void this.search(Number(message.request), Number(message.scope), {
        text: message.text.slice(0, 2048),
        mask: message.mask.slice(0, 512),
        matchCase: message.matchCase === true,
        wholeWord: message.wholeWord === true,
        regex: message.regex === true,
        includeIgnored: message.includeIgnored === true,
      });
    } else if (message.request === this.request && Number.isSafeInteger(message.id)) {
      const hit = this.hits[Number(message.id)];
      if (!hit) return;
      if (message.type === 'preview') void this.preview(hit, this.request);
      if (message.type === 'open') void this.open(hit, message.side === true);
    }
  }

  private async search(request: number, scope: number, query: TextQuery): Promise<void> {
    this.cancellation?.abort();
    const controller = new AbortController();
    this.cancellation = controller;
    this.request = request;
    this.hits = [];
    this.lastQuery = query.text;
    if (!query.text) {
      this.post({ type: 'results', request, items: [], matches: 0, files: 0 });
      return;
    }

    const { signal } = controller;
    const files = new Set<string>();
    const workspace = this.targets[scope];
    const targets = scope === -1
      ? (vscode.workspace.workspaceFolders ?? [])
      : workspace ? [workspace] : [];
    const errors: string[] = [];
    let limited = false;
    try {
      const binary = await resolveRipgrep(vscode.env.appRoot);
      for (const target of targets) {
        if (signal.aborted || limited) break;
        const search = vscode.workspace.getConfiguration('search', target.uri);
        const filesConfig = vscode.workspace.getConfiguration('files', target.uri);
        const root = vscode.workspace.getWorkspaceFolder(target.uri)?.uri ?? target.uri;
        const directory = relative(root.fsPath, target.uri.fsPath) || '.';
        const excludes = {
          ...filesConfig.get<Record<string, unknown>>('exclude', {}),
          ...search.get<Record<string, unknown>>('exclude', {}),
        };
        try {
          await runTextSearch(binary, root.fsPath, searchArguments(
            { ...query, includeIgnored: query.includeIgnored || !search.get('useIgnoreFiles', true) },
            query.includeIgnored ? [] : Object.keys(excludes).filter((key) => excludes[key] === true),
            { parent: search.get('useParentIgnoreFiles', true), global: search.get('useGlobalIgnoreFiles', true) },
            directory,
          ), signal, (match) => {
            if (this.hits.length === matchLimit) {
              limited = true;
              return false;
            }
            const segments = match.path.split(process.platform === 'win32' ? /[/\\]/u : '/');
            const uri = vscode.Uri.joinPath(root, ...segments);
            files.add(uri.toString());
            const label = vscode.workspace.asRelativePath(uri);
            this.hits.push({ ...match, id: this.hits.length, uri, label, file: segments.at(-1) ?? label });
            return true;
          });
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          if (!errors.includes(detail)) errors.push(detail);
        }
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }

    if (signal.aborted) return;
    this.post({
      type: 'results', request, matches: this.hits.length, files: files.size, limited,
      error: errors[0],
      items: this.hits.map(({ id, label, file, line, snippet, snippetStart, snippetEnd }) => ({
        id, label, file, line: line + 1, snippet, snippetStart, snippetEnd,
      })),
    });
  }

  private async preview(hit: Hit, request: number): Promise<void> {
    const sequence = ++this.previewSequence;
    const panel = this.panel;
    try {
      const document = await vscode.workspace.openTextDocument(hit.uri);
      const first = Math.max(0, hit.line - 4);
      const last = Math.min(document.lineCount - 1, hit.line + 4);
      const lines = [];
      for (let index = first; index <= last; index++) {
        const text = document.lineAt(index).text;
        const selected = index === hit.line;
        const left = selected ? Math.max(0, hit.start - 60) : 0;
        const right = left + displayLimit;
        const prefix = left ? '…' : '';
        lines.push({
          number: index + 1, text: prefix + text.slice(left, right) + (text.length > right ? '…' : ''),
          selected, start: hit.start - left + prefix.length, end: Math.min(right, hit.end) - left + prefix.length,
        });
      }
      if (this.panel === panel && this.request === request && this.previewSequence === sequence) {
        this.post({ type: 'preview', request, id: hit.id, lines, stale: document.isDirty || hit.line >= document.lineCount });
      }
    } catch {
      if (this.panel === panel && this.request === request && this.previewSequence === sequence) {
        this.post({ type: 'preview', request, id: hit.id, lines: [], error: 'Preview unavailable.' });
      }
    }
  }

  private async open(hit: Hit, side: boolean): Promise<void> {
    const panel = this.panel;
    try {
      const document = await vscode.workspace.openTextDocument(hit.uri);
      const range = document.validateRange(new vscode.Range(hit.line, hit.start, hit.line, hit.end));
      await vscode.window.showTextDocument(document, {
        viewColumn: side ? vscode.ViewColumn.Beside : panel?.viewColumn,
        selection: range,
        preview: false,
      });
      if (!side && this.panel === panel) panel?.dispose();
    } catch {
      void vscode.window.showWarningMessage(`Could not open ${hit.label}.`);
    }
  }
}

function getHtml(webview: vscode.Webview, media: vscode.Uri): string {
  const script = webview.asWebviewUri(vscode.Uri.joinPath(media, 'search.js'));
  const style = webview.asWebviewUri(vscode.Uri.joinPath(media, 'search.css'));
  const nonce = randomBytes(16).toString('base64');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
  <link rel="stylesheet" href="${style}">
  <title>Find in Files</title>
</head>
<body>
<main>
  <header class="heading">
    <h1>Find in Files</h1>
    <output id="count" aria-live="polite"></output>
  </header>
  <form id="search">
    <div class="query-bar">
      <input id="query" type="text" aria-label="Search project text" placeholder="Search project text" maxlength="2048"
        role="combobox" aria-autocomplete="none" aria-expanded="false" aria-controls="results"
        autocomplete="off" spellcheck="false">
      <div class="toggles">
        <button type="button" id="case" title="Match Case" aria-label="Match Case" aria-pressed="false">Aa</button>
        <button type="button" id="word" title="Match Whole Word" aria-label="Match Whole Word" aria-pressed="false">Word</button>
        <button type="button" id="regex" title="Use Regular Expression" aria-label="Use Regular Expression" aria-pressed="false">.*</button>
      </div>
    </div>
    <div class="filters">
      <label>Scope <select id="scope"><option value="-1">Entire project</option></select></label>
      <label>File mask <input id="mask" type="text" maxlength="512" placeholder="*.ts, *.json" spellcheck="false"></label>
      <label class="check"><input id="ignored" type="checkbox"> Include ignored files</label>
    </div>
  </form>
  <div class="result-pane">
    <div id="status" class="status" role="status">Enter text to search saved files in the project.</div>
    <ul id="results" role="listbox" aria-label="Search results"></ul>
  </div>
  <section class="preview" aria-label="File preview">
    <div class="preview-title"><span id="file">Preview</span><span id="path"></span></div>
    <div id="preview" class="preview-body">Select a result to preview the matching line.</div>
  </section>
  <footer>
    <span class="hint"><kbd>↑</kbd> <kbd>↓</kbd> Results <kbd>Esc</kbd> Close</span>
    <div class="actions">
      <button id="split" type="button" disabled>Open to the Side</button>
      <button id="open" class="primary" type="button" disabled>Open Match <kbd>↵</kbd></button>
    </div>
  </footer>
</main>
<script nonce="${nonce}" src="${script}"></script>
</body></html>`;
}
