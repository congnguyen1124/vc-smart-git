import { mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVSIX } from '@vscode/vsce';

const extensionRoot = process.cwd();
const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(
  await readFile(resolve(extensionRoot, 'package.json'), 'utf8'),
);

if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
  throw new Error('The extension package.json must define name and version.');
}

const artifactsDirectory = resolve(workspaceRoot, 'artifacts');
const safeName = manifest.name.replace(/^@/, '').replaceAll('/', '-');
const packagePath = resolve(
  artifactsDirectory,
  `${safeName}-${manifest.version}.vsix`,
);
const repository = manifest.repository;
const repositoryUrl =
  typeof repository === 'object' && repository !== null
    ? repository.url
    : repository;
const repositoryDirectory =
  typeof repository === 'object' && repository !== null
    ? repository.directory
    : undefined;
const githubUrl =
  typeof repositoryUrl === 'string' && repositoryUrl.includes('github.com')
    ? repositoryUrl.replace(/^git\+/, '').replace(/\.git$/, '')
    : undefined;
const repositoryContentRoot =
  githubUrl && typeof repositoryDirectory === 'string'
    ? `${githubUrl}/blob/HEAD/${repositoryDirectory}`
    : undefined;
const repositoryImageRoot =
  githubUrl && typeof repositoryDirectory === 'string'
    ? `${githubUrl}/raw/HEAD/${repositoryDirectory}`
    : undefined;

await mkdir(artifactsDirectory, { recursive: true });
await createVSIX({
  cwd: extensionRoot,
  packagePath,
  dependencies: false,
  baseContentUrl: repositoryContentRoot,
  baseImagesUrl: repositoryImageRoot,
});

console.log(`Packaged ${manifest.name} -> ${packagePath}`);
