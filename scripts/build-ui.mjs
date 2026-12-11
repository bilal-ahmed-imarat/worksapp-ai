// Builds each card into ONE self-contained HTML file in ui-dist/ (the card frame cannot load
// anything from outside). The file name carries a content hash, so Claude never shows an old
// cached card after an update. Run: npm run build:ui  (the built files are committed, so the
// server does not need to build anything).
import { build } from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cardsDir = path.join(root, 'src/ui/cards');
const shared = ['theme.css', 'motion.css'].map((f) => fs.readFileSync(path.join(root, 'src/ui/shared', f), 'utf8')).join('\n');
const out = path.join(root, 'ui-dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const manifest = {};
for (const card of fs.readdirSync(cardsDir)) {
  const dir = path.join(cardsDir, card);
  const js = await build({
    entryPoints: [path.join(dir, 'app.js')], bundle: true, minify: true, format: 'iife',
    target: 'es2020', write: false, legalComments: 'none',
  });
  const extraCss = fs.existsSync(path.join(dir, 'style.css')) ? fs.readFileSync(path.join(dir, 'style.css'), 'utf8') : '';
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
    .replace('/*__CSS__*/', () => shared + extraCss)
    .replace('/*__JS__*/', () => js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));
  const hash = crypto.createHash('sha256').update(html).digest('hex').slice(0, 10);
  const file = `${card}-${hash}.html`;
  fs.writeFileSync(path.join(out, file), html);
  manifest[card] = { file, uri: `ui://worksapp/${file}` };
  console.log(`built ${file} (${(html.length / 1024).toFixed(1)} KB)`);
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
