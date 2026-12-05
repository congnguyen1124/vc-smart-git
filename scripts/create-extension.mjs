import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [name, type = 'node'] = process.argv.slice(2);
const supportedTypes = new Set(['node', 'web', 'theme']);

if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
  throw new Error(
    'Usage: npm run create:extension -- <kebab-case-name> [node|web|theme]',
  );
}

if (!supportedTypes.has(type)) {
  throw new Error(`Unsupported extension type: ${type}`);
}

const extensionRoot = resolve(workspaceRoot, 'extensions', name);
try {
  await access(extensionRoot);
  throw new Error(`Extension already exists: extensions/${name}`);
} catch (error) {
  if (error instanceof Error && !('code' in error && error.code === 'ENOENT')) {
    throw error;
  }
}

const displayName = name
  .split('-')
  .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
  .join(' ');
const command = `${name}.helloWorld`;
const commonScripts = {
  clean: 'node ../../scripts/clean-extension.mjs',
};
const manifest = {
  name,
  displayName,
  description: `TODO: describe ${displayName}.`,
  version: '0.0.1',
  publisher: 'congnguyencn',
  license: 'MIT',
  repository: {
    type: 'git',
    url: 'https://github.com/congnguyen1124/vc-smart-git.git',
    directory: `extensions/${name}`,
  },
  engines: {
    vscode: '^1.90.0',
  },
  categories: ['Other'],
};

if (type === 'node') {
  Object.assign(manifest, {
    main: './out/extension.js',
    activationEvents: [`onCommand:${command}`],
    contributes: {
      commands: [{ command, title: `${displayName}: Hello World` }],
    },
    scripts: {
      ...commonScripts,
      compile: 'tsc -p tsconfig.json',
      check: 'tsc -p tsconfig.json --noEmit',
      watch: 'tsc -w -p tsconfig.json',
      package:
        'npm run check && npm run compile && node ../../scripts/package-extension.mjs',
    },
  });
}

if (type === 'web') {
  Object.assign(manifest, {
    browser: './dist/web/extension.js',
    extensionKind: ['web'],
    activationEvents: [`onCommand:${command}`],
    contributes: {
      commands: [{ command, title: `${displayName}: Hello World` }],
    },
    scripts: {
      ...commonScripts,
      compile: 'node ../../scripts/build-web-extension.mjs',
      check: 'tsc -p tsconfig.json --noEmit',
      watch: 'node ../../scripts/build-web-extension.mjs --watch',
      package:
        'npm run check && npm run compile && node ../../scripts/package-extension.mjs',
    },
  });
}

if (type === 'theme') {
  Object.assign(manifest, {
    contributes: {
      themes: [
        {
          label: displayName,
          uiTheme: 'vs-dark',
          path: `./themes/${name}-color-theme.json`,
        },
      ],
    },
    scripts: {
      package: 'node ../../scripts/package-extension.mjs',
    },
  });
}

const vscodeIgnore = `.git/**
.github/**
.vscode/**
src/**
scripts/**
tsconfig.json
package-lock.json
*.vsix
**/*.map
out/test/**
`;
const readme = `# ${displayName}

TODO: describe the extension, its commands, settings, and development workflow.

## Development

From the repository root:

\`\`\`bash
npm run compile --workspace ${name}
npm run package --workspace ${name}
\`\`\`
`;
const extensionSource = `import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('${command}', () => {
      void vscode.window.showInformationMessage('Hello from ${displayName}!');
    }),
  );
}

export function deactivate(): void {}
`;
const nodeTsconfig = {
  extends: '../../tsconfig.base.json',
  compilerOptions: {
    types: ['node', 'vscode'],
    rootDir: 'src',
    outDir: 'out',
  },
  include: ['src/**/*.ts'],
};
const webTsconfig = {
  extends: '../../tsconfig.base.json',
  compilerOptions: {
    module: 'ESNext',
    moduleResolution: 'Bundler',
    lib: ['ES2022', 'DOM'],
    types: ['vscode'],
    rootDir: 'src',
    noEmit: true,
  },
  include: ['src/**/*.ts'],
};
const colorTheme = {
  $schema: 'vscode://schemas/color-theme',
  name: displayName,
  type: 'dark',
  colors: {
    'editor.background': '#1E1E1E',
    'editor.foreground': '#D4D4D4',
    'activityBar.background': '#181818',
    'sideBar.background': '#1F1F1F',
    'statusBar.background': '#181818',
  },
  tokenColors: [],
};

await mkdir(extensionRoot, { recursive: true });
await Promise.all([
  writeJson(resolve(extensionRoot, 'package.json'), manifest),
  writeFile(resolve(extensionRoot, '.vscodeignore'), vscodeIgnore),
  writeFile(resolve(extensionRoot, 'README.md'), readme),
  writeFile(
    resolve(extensionRoot, 'LICENSE'),
    await readFile(resolve(workspaceRoot, 'LICENSE'), 'utf8'),
  ),
]);

if (type === 'node' || type === 'web') {
  await mkdir(resolve(extensionRoot, 'src'), { recursive: true });
  await Promise.all([
    writeFile(resolve(extensionRoot, 'src', 'extension.ts'), extensionSource),
    writeJson(
      resolve(extensionRoot, 'tsconfig.json'),
      type === 'node' ? nodeTsconfig : webTsconfig,
    ),
  ]);
}

if (type === 'theme') {
  await mkdir(resolve(extensionRoot, 'themes'), { recursive: true });
  await writeJson(
    resolve(extensionRoot, 'themes', `${name}-color-theme.json`),
    colorTheme,
  );
}

console.log(`Created ${type} extension at extensions/${name}`);
console.log('Run npm install to update the workspace lockfile.');

async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}
