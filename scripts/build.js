import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'build');

const result = await build({
  entryPoints: [join(root, 'src/js/main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'es2020',
  write: false,
});

const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync(join(root, 'src/css/style.css'), 'utf8');
const template = readFileSync(join(root, 'index.html'), 'utf8');

if (!template.includes('<!-- BUILD_CSS -->') || !template.includes('<!-- BUILD_JS -->')) {
  throw new Error('index.html sem os marcadores BUILD_CSS e BUILD_JS');
}

const html = template
  .replace('<!-- BUILD_CSS -->', () => `<style>\n${css}\n</style>`)
  .replace('<!-- BUILD_JS -->', () => `<script>\n${js}\n</script>`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'ChronoBoard.html'), html);
console.log('build/ChronoBoard.html gerado');
