import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

// Stage the shared sources under dist so Tailwind and esbuild both resolve
// the connector's locked dependencies, even without a full pnpm install.
const root = resolve('..');
const ui = resolve('dist/packages/ui/src');
const theme = resolve('dist/packages/tailwind-config');
const out = resolve('dist/public');
for (const path of [ui + '/lib', theme, out]) await mkdir(path, { recursive: true });
for (const file of ['alert.tsx', 'card.tsx', 'button.tsx', 'button-variants.ts', 'lib/utils.ts']) {
  await copyFile(root + '/packages/ui/src/' + file, ui + '/' + file);
}
await copyFile(root + '/packages/tailwind-config/shared-styles.css', theme + '/shared-styles.css');
await copyFile('public/book.html', out + '/book.html');
await copyFile(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  out + '/inter.woff2',
);
await copyFile('node_modules/@fontsource-variable/inter/LICENSE', out + '/inter-license.txt');
const sha = process.env.SOURCE_REVISION;
const source =
  'https://github.com/adamdavies1915/rallly/tree/' +
  (/^[a-f0-9]{40}$/.test(sha) ? sha : 'adamdavies1915/bikeeasy-interviews');
await build({
  entryPoints: ['public/book.jsx'],
  outfile: out + '/book.js',
  alias: { '@rallly/ui': ui },
  bundle: true,
  minify: true,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"', SOURCE_URL: JSON.stringify(source) },
});
execFileSync(
  resolve('node_modules/.bin/tailwindcss'),
  ['-i', resolve('public/book.css'), '-o', out + '/book.css', '--minify'],
  { cwd: resolve('dist'), stdio: 'inherit' },
);
