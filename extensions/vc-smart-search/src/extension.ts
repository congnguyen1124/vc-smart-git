import * as vscode from 'vscode';
import { FindInFiles } from './findInFiles';

interface FileItem extends vscode.QuickPickItem {
  uri: vscode.Uri;
}

const fileLimit = 25_000;

export function activate(context: vscode.ExtensionContext): void {
  const recent = new Set<string>();
  const remember = (editor: vscode.TextEditor | undefined) => {
    if (!editor || !vscode.workspace.getWorkspaceFolder(editor.document.uri)) return;
    const key = editor.document.uri.toString();
    recent.delete(key);
    recent.add(key);
    if (recent.size > 100) recent.delete(recent.values().next().value!);
  };
  remember(vscode.window.activeTextEditor);

  const textSearch = new FindInFiles(context.extensionUri);
  context.subscriptions.push(
    textSearch,
    vscode.window.onDidChangeActiveTextEditor(remember),
    vscode.commands.registerCommand('vcSmartSearch.findFiles', () => showFiles(recent)),
    vscode.commands.registerCommand('vcSmartSearch.findText', () => textSearch.show()),
    vscode.commands.registerCommand('vcSmartSearch.findInFolder', (uri: unknown) => {
      if (uri instanceof vscode.Uri && vscode.workspace.getWorkspaceFolder(uri)) textSearch.show(uri);
    }),
  );
}

async function showFiles(recent: ReadonlySet<string>): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) {
    void vscode.window.showInformationMessage('Open a folder or workspace to look for files.');
    return;
  }
  const picker = vscode.window.createQuickPick<FileItem>();
  const cancellation = new vscode.CancellationTokenSource();
  const split = { iconPath: new vscode.ThemeIcon('split-horizontal'), tooltip: 'Open to the Side' };
  picker.title = 'VC Smart Search · Files';
  picker.placeholder = 'Search by file name or path';
  picker.matchOnDescription = true;
  picker.busy = true;

  const open = async (item: FileItem, side: boolean) => {
    picker.hide();
    try {
      await vscode.window.showTextDocument(item.uri, {
        viewColumn: side ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active,
        preview: false,
      });
    } catch {
      void vscode.window.showWarningMessage(`Could not open ${vscode.workspace.asRelativePath(item.uri)}.`);
    }
  };
  picker.onDidAccept(() => {
    const item = picker.selectedItems[0] ?? picker.activeItems[0];
    if (item) void open(item, false);
  });
  picker.onDidTriggerItemButton(({ item }) => void open(item, true));
  picker.onDidHide(() => {
    cancellation.cancel();
    cancellation.dispose();
    picker.dispose();
  });
  const token = cancellation.token;
  picker.show();
  try {
    const files = await vscode.workspace.findFiles('**/*', undefined, fileLimit + 1, token);
    if (token.isCancellationRequested) return;
    const found = new Map(files.slice(0, fileLimit).map((uri) => [uri.toString(), uri]));
    const ordered: vscode.Uri[] = [];
    for (const key of [...recent].reverse()) {
      const uri = found.get(key);
      if (uri) {
        ordered.push(uri);
        found.delete(key);
      }
    }
    ordered.push(...found.values());
    picker.items = ordered.map((uri) => {
      const relative = vscode.workspace.asRelativePath(uri);
      const path = process.platform === 'win32' ? relative.replaceAll('\\', '/') : relative;
      const boundary = path.lastIndexOf('/');
      return {
        label: path.slice(boundary + 1),
        description: boundary < 0 ? '' : path.slice(0, boundary),
        uri,
        buttons: [split],
      };
    });
    if (!files.length) picker.placeholder = 'No searchable files in this workspace';
    if (files.length > fileLimit) picker.title = `VC Smart Search · Files (first ${fileLimit.toLocaleString()})`;
  } catch {
    if (!token.isCancellationRequested) picker.placeholder = 'Could not list workspace files';
  } finally {
    if (!token.isCancellationRequested) picker.busy = false;
  }
}
