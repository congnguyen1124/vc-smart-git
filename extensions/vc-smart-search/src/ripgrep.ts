import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';

export interface TextQuery {
  text: string;
  mask: string;
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
  includeIgnored: boolean;
}

export interface Match {
  path: string;
  line: number;
  start: number;
  end: number;
  snippet: string;
  snippetStart: number;
  snippetEnd: number;
}

interface RipgrepValue {
  text?: string;
  bytes?: string;
}

interface RipgrepMessage {
  type: string;
  data: {
    path: RipgrepValue;
    lines: RipgrepValue;
    line_number: number;
    submatches: { start: number; end: number }[];
  };
}

export async function resolveRipgrep(appRoot: string): Promise<string> {
  const binary = process.platform === 'win32' ? 'rg.exe' : 'rg';
  const candidates: string[] = [];
  for (const modules of ['node_modules.asar.unpacked', 'node_modules']) {
    const scoped = join(appRoot, modules, '@vscode');
    for (const segments of [
      ['ripgrep-universal', 'bin', `${process.platform}-${process.arch}`],
      ['ripgrep', 'bin'],
      [`ripgrep-${process.platform}-${process.arch}`, 'bin'],
    ]) {
      candidates.push(join(scoped, ...segments, binary));
    }
  }
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (isAbsolute(directory)) candidates.push(join(directory, binary));
  }
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // VS Code distributions and system installations use different layouts.
    }
  }
  throw new Error('ripgrep was not found. Install ripgrep on the VS Code workspace host and make rg available on PATH.');
}

export function searchArguments(query: TextQuery, excludes: readonly string[], ignore: {
  parent: boolean;
  global: boolean;
}, directory = '.'): string[] {
  const args = [
    '--no-config', '--json', '--hidden', '--max-filesize', '5M',
    '--color', 'never',
    query.matchCase ? '--case-sensitive' : '--ignore-case',
  ];
  if (!query.regex) args.push('--fixed-strings');
  if (query.wholeWord) args.push('--word-regexp');
  if (query.includeIgnored) args.push('--no-ignore');
  if (!ignore.parent) args.push('--no-ignore-parent');
  if (!ignore.global) args.push('--no-ignore-global');
  const masks = query.mask.split(',').map((item) => item.trim()).filter(Boolean);
  for (const glob of masks) {
    args.push('--type-add', `vcsmartsearch:${glob}`);
  }
  if (masks.length) args.push('--type', 'vcsmartsearch');
  for (const pattern of [...excludes, '**/.git', '**/.git/**']) {
    const glob = pattern.replace(/^\/+/u, '');
    if (glob && !glob.startsWith('!')) args.push('--glob', `!${glob}`);
  }
  return [...args, '-e', query.text, '--', directory];
}

export async function runTextSearch(
  binary: string, cwd: string, args: string[], signal: AbortSignal,
  onMatch: (match: Match) => boolean,
): Promise<void> {
  if (signal.aborted) return;
  const child = spawn(binary, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let failure: NodeJS.ErrnoException | undefined;
  let diagnostic = '';
  let stopped = false;
  const closed = new Promise<number | null>((resolve) => {
    child.on('error', (error: NodeJS.ErrnoException) => { failure = error; });
    child.once('close', resolve);
  });
  const cancel = () => { child.kill(); };
  signal.addEventListener('abort', cancel, { once: true });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    diagnostic = (diagnostic + chunk).slice(0, 1200);
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (signal.aborted) break;
      const message = JSON.parse(line) as RipgrepMessage;
      if (message.type !== 'match') continue;
      for (const match of decodeMatches(message.data)) {
        if (onMatch(match)) continue;
        stopped = true;
        cancel();
        break;
      }
      if (stopped) break;
    }
  } finally {
    lines.close();
    if (child.exitCode === null && !child.killed) {
      // Also stop the process if parsing or the consumer fails.
      if (!child.stdout.readableEnded) cancel();
    }
    await closed;
    signal.removeEventListener('abort', cancel);
  }
  if (signal.aborted || stopped) return;
  if (failure) throw failure;
  const code = await closed;
  if (code !== 0 && code !== 1) {
    throw new Error(diagnostic.trim() || 'ripgrep could not finish searching this folder.');
  }
}

function* decodeMatches(data: RipgrepMessage['data']): Iterable<Match> {
  const path = bytes(data.path).toString('utf8').replace(/^\.[/\\]/u, '');
  const raw = bytes(data.lines);
  const text = raw.toString('utf8').replace(/\r?\n$/u, '');
  let offset = 0;
  let column = 0;
  for (const match of data.submatches) {
    const start = column + raw.toString('utf8', offset, match.start).length;
    const end = start + raw.toString('utf8', match.start, match.end).length;
    offset = match.end;
    column = end;
    const left = Math.max(0, start - 90);
    const right = Math.min(text.length, Math.max(start + 150, Math.min(end, start + 260)));
    const prefix = left ? '…' : '';
    yield {
      path, line: data.line_number - 1, start, end,
      snippet: prefix + text.slice(left, right) + (right < text.length ? '…' : ''),
      snippetStart: start - left + prefix.length,
      snippetEnd: Math.min(end, right) - left + prefix.length,
    };
  }
}

function bytes(value: RipgrepValue): Buffer {
  return value.text === undefined ? Buffer.from(value.bytes ?? '', 'base64') : Buffer.from(value.text);
}
