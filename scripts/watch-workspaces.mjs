import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workspaceParents = ['extensions', 'packages'];
const workspaces = [];

for (const parent of workspaceParents) {
  const parentPath = resolve(workspaceRoot, parent);
  let entries = [];
  try {
    entries = await readdir(parentPath, { withFileTypes: true });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error;
    }
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }

    try {
      const manifest = JSON.parse(
        await readFile(resolve(parentPath, entry.name, 'package.json'), 'utf8'),
      );
      if (manifest.scripts?.watch && typeof manifest.name === 'string') {
        workspaces.push(manifest.name);
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error;
      }
    }
  }
}

if (workspaces.length === 0) {
  console.log('No workspace defines a watch script.');
  process.exit(0);
}

console.log(`Watching: ${workspaces.join(', ')}`);
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const children = workspaces.map((workspace) =>
  spawn(npmCommand, ['run', 'watch', '--workspace', workspace], {
    cwd: workspaceRoot,
    stdio: 'inherit',
  }),
);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    for (const child of children) {
      child.kill(signal);
    }
  });
}

const exitCodes = await Promise.all(
  children.map(
    (child) =>
      new Promise((resolveExit) => {
        child.once('exit', (code, signal) => {
          resolveExit(signal ? 1 : (code ?? 1));
        });
      }),
  ),
);

if (exitCodes.some((code) => code !== 0)) {
  process.exitCode = 1;
}
