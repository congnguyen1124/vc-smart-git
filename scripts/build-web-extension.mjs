import { build, context } from 'esbuild';

const watch = process.argv.includes('--watch');
const options = {
  absWorkingDir: process.cwd(),
  entryPoints: ['src/extension.ts'],
  bundle: true,
  external: ['vscode'],
  format: 'cjs',
  logLevel: 'info',
  outfile: 'dist/web/extension.js',
  platform: 'browser',
  sourcemap: true,
  target: 'es2022',
};

if (watch) {
  const buildContext = await context(options);
  await buildContext.watch();
  console.log('Watching web extension sources...');
} else {
  await build(options);
}
