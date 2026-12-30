// Botning bannerlari va logotipini public/bot ga yig'adi: node design/bot/yigish.mjs
// Edge yoki Chrome kerak, shriftlar uchun internet kerak.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '../../public/bot');
const browser = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find(existsSync);
if (!browser) throw new Error('Edge yoki Chrome topilmadi');

const page = new URL('banner.html', import.meta.url).href;
const temp = await mkdtemp(path.join(tmpdir(), 'padarka-bot-'));
await mkdir(out, { recursive: true });
try {
  for (const name of ['salom', 'qabul', 'tolov', 'kuryer', 'yetkazildi', 'bekor', 'logo']) {
    const png = path.join(temp, `${name}.png`);
    await promisify(execFile)(browser, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
      `--user-data-dir=${path.join(temp, 'profil')}`, '--window-size=1280,800',
      '--virtual-time-budget=8000', `--screenshot=${png}`, `${page}?${name}`,
    ], { timeout: 60000 });
    const width = name === 'logo' ? 640 : 1280;
    const { size } = await sharp(png)
      .extract({ left: 0, top: 0, width, height: 640 })
      .flatten({ background: '#1d1826' })
      .jpeg({ quality: 88, mozjpeg: true })
      .toFile(path.join(out, `${name}.jpg`));
    console.log(name, Math.round(size / 1024), 'KB');
  }
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 5 });
}
