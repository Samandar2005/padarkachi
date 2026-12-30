// Tasdiqlangan namunaviy suratlarni sayt uchun public/ ga tayyorlaydi: node design/maket/suratlar.mjs
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const root = new URL('../../', import.meta.url);
const js = await readFile(new URL('design/maket/base.js', root), 'utf8');
const { src } = new Function('document', `${js.split('document.querySelector')[0]};return{src}`)({});

// [maketdagi nom, fayl, kenglik]
const files = [
  ['scene', 'olam/manzara.webp', 2400],
  ['sceneM', 'olam/manzara-telefon.webp', 1200],
  ['stage', 'olam/sahna.webp', 2000],
  ['ribbon', 'olam/lenta.webp', 1720],
  ['box', 'olam/quti.webp', 1200],
  ['roses', 'namuna/qizil-atirgullar-guldastasi.webp', 900],
  ['tulips', 'namuna/oq-lolalar-guldastasi.webp', 900],
  ['mixed', 'namuna/aralash-guldasta.webp', 900],
  ['hatbox', 'namuna/qutidagi-gullar.webp', 900],
  ['perfume', 'namuna/gulli-atir.webp', 900],
  ['wood', 'namuna/yogochli-atir.webp', 900],
  ['citrus', 'namuna/sitrusli-atir.webp', 900],
  ['lips', 'namuna/lab-boyogi.webp', 900],
  ['cream', 'namuna/qol-kremi.webp', 900],
  ['masks', 'namuna/yuz-niqoblari-toplami.webp', 900],
  ['care', 'namuna/parvarish-sovga-toplami.webp', 900],
  ['gift', 'namuna/sovga-qutisi.webp', 900],
];
await Promise.all(['olam', 'namuna'].map((d) => mkdir(new URL(`public/${d}`, root), { recursive: true })));
await Promise.all(
  files.map(async ([key, file, width]) => {
    const r = await fetch(src(key), { signal: AbortSignal.timeout(50000) });
    if (!r.ok) throw new Error(`${r.status} ${key}`);
    const out = await sharp(Buffer.from(await r.arrayBuffer()))
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer({ resolveWithObject: true });
    await writeFile(new URL(`public/${file}`, root), out.data);
    console.log(file, `${out.info.width}x${out.info.height}`, `${Math.round(out.info.size / 1024)} KB`);
  }),
);

// Logotip: sahifa belgisi va telefon ekrani uchun
const logo = new URL('design/logo/belgi.svg', root);
await copyFile(logo, new URL('public/logo.svg', root));
await copyFile(logo, new URL('src/app/icon.svg', root));
const mark = await sharp(await readFile(logo), { density: 400 }).resize(136).png().toBuffer();
await sharp({ create: { width: 180, height: 180, channels: 4, background: '#1d1826' } })
  .composite([{ input: mark, gravity: 'center' }])
  .png()
  .toFile(new URL('src/app/apple-icon.png', root).pathname.slice(1));
