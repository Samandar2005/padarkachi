// Maketni bitta mustaqil faylga jamlaydi: node design/maket/yigish.mjs [olam|tizim]
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const dir = new URL('./', import.meta.url);
const read = (f) => readFile(new URL(f, dir), 'utf8');
const get = async (url, headers) => {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r;
};

const [page, name] =
  process.argv[2] === 'tizim' ? ['tizim.html', 'dizayn-tizimi.html'] : ['olam.html', 'olam.html'];
let html = await read(page);
let js = await read('base.js');

// Suratlar: faqat sahifada ishlatilganlari
const { I, src } = new Function('document', `${js.split('document.querySelector')[0]};return{I,src}`)({});
const used = Object.keys(I).filter((k) => new RegExp(`data-i="${k}"|\\['${k}'`).test(html));
const width = { scene: 2000, sceneM: 1100, stage: 1900, ribbon: 1700, box: 1100, lips: 640 };
const data = Object.fromEntries(
  await Promise.all(
    used.map(async (k) => {
      const buf = Buffer.from(await (await get(src(k))).arrayBuffer());
      const out = await sharp(buf).resize({ width: width[k] ?? 640, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
      return [k, `data:image/webp;base64,${out.toString('base64')}`];
    }),
  ),
);
const images = `const DATA=${JSON.stringify(data)};\n`;
js = images + js.replace(/const src=.*;/, 'const src=k=>DATA[k];');

// Shriftlar: o'zbek lotin va kirill belgilari
const link = html.match(/<link rel="stylesheet" href="(https:\/\/fonts[^"]+)">/);
const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
const blocks = [...(await (await get(link[1], { 'User-Agent': ua })).text()).matchAll(/\/\* ([\w-]+) \*\/\s*(@font-face \{[^}]+\})/g)]
  .filter((m) => ['latin', 'cyrillic'].includes(m[1])).map((m) => m[2]);
const files = new Map();
for (const b of blocks) files.set(b.match(/url\(([^)]+)\)/)[1], null);
await Promise.all([...files.keys()].map(async (u) => files.set(u, Buffer.from(await (await get(u)).arrayBuffer()).toString('base64'))));
const fonts = blocks.map((b) => b.replace(/url\(([^)]+)\)/, (_, u) => `url(data:font/woff2;base64,${files.get(u)})`)).join('\n');

html = html.replace(link[0], () => `<style>${fonts}</style>`);
for (const [tag, file] of [...html.matchAll(/<link rel="stylesheet" href="([^":]+)">/g)]) {
  const css = await read(file);
  html = html.replace(tag, () => `<style>${css}</style>`);
}
html = html
  .replace('<script src="base.js"></script>', () => `<script>${js}</script>`)
  .replace('<script data-rasmlar></script>', () => `<script>${images}</script>`);
if (/<(script|link)[^>]*(src|href)=/.test(html)) throw new Error('Tashqi havola qoldi');
await writeFile(new URL(`../${name}`, dir), html);
console.log(`design/${name}: ${(html.length / 1048576).toFixed(1)} MB, ${used.length} surat, ${files.size} shrift`);
