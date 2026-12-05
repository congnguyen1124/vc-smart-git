import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveRipgrep, runTextSearch, searchArguments, type Match, type TextQuery } from '../ripgrep';

const defaults: TextQuery = {
  text: 'main', mask: '', matchCase: false, wholeWord: false, regex: false, includeIgnored: false,
};
const ignore = { parent: false, global: false };

test('a query starting with a dash is passed as the pattern, not an option', () => {
  const args = searchArguments({ ...defaults, text: '-g' }, [], ignore);
  assert.deepEqual(args.slice(-4), ['-e', '-g', '--', '.']);
  assert.ok(args.includes('--fixed-strings'));
});

test('ripgrep respects file masks, ignores, UTF-16 editor columns, and result limits', async (t) => {
  let binary: string;
  try {
    binary = await resolveRipgrep('/nonexistent/vscode-app');
  } catch {
    t.skip('System ripgrep is unavailable.');
    return;
  }
  const root = await mkdtemp(join(tmpdir(), 'vc-smart-search-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '.git'));
  await mkdir(join(root, 'folder'));
  await mkdir(join(root, 'generated'));
  await Promise.all([
    writeFile(join(root, '.gitignore'), 'ignored.ts\n'),
    writeFile(join(root, 'ignored.ts'), 'main'),
    writeFile(join(root, 'generated', 'built.ts'), 'main'),
    writeFile(join(root, 'folder', 'live.ts'), '😀 main MAIN domain\r\n'),
    writeFile(join(root, 'folder', 'note.txt'), 'main'),
    writeFile(join(root, '.git', 'internal.ts'), 'main'),
  ]);
  const matches: Match[] = [];
  const collect = (match: Match) => { matches.push(match); return true; };
  const signal = new AbortController().signal;

  await runTextSearch(binary, root, searchArguments(
    { ...defaults, wholeWord: true, mask: '*.ts' }, ['**/generated'], ignore,
  ), signal, collect);
  assert.equal(matches.length, 2);
  assert.ok(matches.every(({ path }) => path.endsWith('live.ts')));
  assert.deepEqual(matches.map(({ start, end }) => [start, end]), [[3, 7], [8, 12]]);

  matches.length = 0;
  await runTextSearch(binary, root, searchArguments(
    { ...defaults, regex: true, text: 'm.in', matchCase: true, mask: '*.ts', includeIgnored: true }, [], ignore,
  ), signal, collect);
  assert.ok(matches.some(({ path }) => path === 'ignored.ts'));
  assert.ok(matches.every(({ path }) => !path.startsWith('.git') && path.endsWith('.ts')));

  matches.length = 0;
  await runTextSearch(binary, root, searchArguments(defaults, [], ignore, 'folder'), signal, (match) => {
    matches.push(match);
    return false;
  });
  assert.equal(matches.length, 1);
  assert.match(matches[0]?.path ?? '', /^folder[/\\]/u);
});
