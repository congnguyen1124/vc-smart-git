import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const extensionRoot = process.cwd();

await Promise.all(
  ['out', 'dist'].map((directory) =>
    rm(resolve(extensionRoot, directory), { recursive: true, force: true }),
  ),
);
