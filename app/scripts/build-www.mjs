// Собирает папку app/www для Android-приложения из файлов сайта (корень репозитория):
// 1) копирует страницы, данные, рисунки и библиотеки;
// 2) кладёт внутрь шрифты Google (из npm), чтобы приложение работало полностью офлайн;
// 3) проверяет, что страницы ничего не подгружают из интернета.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(APP, '..');
const WWW = path.join(APP, 'www');
const NM = path.join(APP, 'node_modules');

const copy = (s, d) => { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d); };

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });
for (const f of fs.readdirSync(ROOT)) {
  // Офлайн-кеш браузера (service-worker.js) внутри APK не нужен: файлы и так лежат в приложении
  if (/\.(html|json)$/.test(f) || f === 'LICENSE') copy(path.join(ROOT, f), path.join(WWW, f));
}
for (const d of ['css', 'js', 'pictures', 'vendor']) fs.cpSync(path.join(ROOT, d), path.join(WWW, d), { recursive: true });

// Шрифты Google -> @fontsource (только латиница и кириллица, только woff2)
const FONTS = { inter: [300, 400, 600], cinzel: [500, 700] };
const SUBSETS = /-(latin|latin-ext|cyrillic|cyrillic-ext)-\d+-normal\.woff2/;
let css = '';
for (const [fam, weights] of Object.entries(FONTS)) {
  for (const w of weights) {
    const src = fs.readFileSync(path.join(NM, '@fontsource', fam, `${w}.css`), 'utf8');
    for (const block of src.match(/@font-face\s*{[^}]*}/g) || []) {
      const m = block.match(/url\(\.\/files\/([^)]+\.woff2)\)/);
      if (!m || !SUBSETS.test(m[1])) continue;
      copy(path.join(NM, '@fontsource', fam, 'files', m[1]), path.join(WWW, 'vendor/fonts', m[1]));
      css += block.replace(/src:[^;]*;/, `src: url(./${m[1]}) format('woff2');`) + '\n';
    }
  }
}
if (!css) { console.error('Шрифты не найдены'); process.exit(1); }
fs.writeFileSync(path.join(WWW, 'vendor/fonts/google.css'), css);

const bad = [];
for (const f of fs.readdirSync(WWW).filter(f => f.endsWith('.html'))) {
  const p = path.join(WWW, f);
  const s = fs.readFileSync(p, 'utf8').replace(/https:\/\/fonts\.googleapis\.com\/css2\?[^"')\s]*/g, './vendor/fonts/google.css');
  fs.writeFileSync(p, s);
  for (const m of s.match(/(?:<(?:script|img|source|iframe)[^>]+src|<link[^>]+href)=["']https?:[^"']*|url\(["']?https?:[^)]*/g) || []) bad.push(`${f}: ${m}`);
}
if (bad.length) { console.error('Страницы подгружают файлы из интернета:\n' + bad.join('\n')); process.exit(1); }
console.log('www готов');
