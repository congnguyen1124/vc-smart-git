# VC Smart Search

Two project search workflows for VS Code, inspired by JetBrains IDEs.

| Shortcut | Action |
| --- | --- |
| Shift, then Shift | Open the floating file picker |
| ⌘P or Ctrl+P | Open the same file picker |
| ⌘F or Ctrl+F | Find text across the project |
| ⌘⇧F or Ctrl+Shift+F | Open the same project text search |

The file picker matches names and relative paths and lists recently opened workspace files first when the query is empty. Press Enter to open a file or use its **Open to the Side** button.

**Find in Files** searches saved files across all workspace folders or a selected folder. Right-click a directory in Explorer and select **Find in Folder with VC Smart Search** to start there. Use case-sensitive, whole-word or regex matching, and restrict by a comma-separated file mask such as `*.ts, *.json`. Select a result to preview the surrounding lines. Use **↑** and **↓** to navigate, **Enter** to open, **⌘Enter** or **Ctrl+Enter** to open beside the search tab, and **Esc** to close.

Text search uses ripgrep from the desktop VS Code installation or from the workspace host's PATH. It honors Git ignore rules and simple boolean `files.exclude` and `search.exclude` patterns. **Include ignored files** searches both ignored and excluded files while still skipping Git metadata. Text search skips binary files and files larger than 5 MB, and returns up to 500 matches. The floating picker lists up to 25,000 files using the VS Code workspace file API.

## Shortcut behavior

The extension contributes keybindings when enabled. User keybindings can still take precedence. VS Code keeps its built-in search views and commands, and the extension leaves terminal shortcuts to the terminal. Set `vcSmartSearch.overrideSearchShortcuts` to `false` to restore the default Quick Open and Find shortcuts while retaining double Shift.

## Development

Run `npm test --workspace vc-smart-search` or `npm run package --workspace vc-smart-search` from the repository root. Open **Run VC Smart Search** in VS Code to start an Extension Development Host.
