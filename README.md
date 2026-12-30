# PADARKA UZ

Sovg'alar do'koni uchun sayt, Telegram Mini App va admin panel. Umumiy reja: [PLAN.md](PLAN.md).

Hozir 6-bosqich tayyor: poydevor, asosiy mantiq, dizayn tizimi ([design/DIZAYN.md](design/DIZAYN.md)), mijozlar sayti, admin panel, Telegram bot va Mini App, karta to'lovi va kuryer.

## Talablar

- Node.js 22.12 yoki yangiroq
- PostgreSQL 16 dasturlari (`initdb`, `pg_ctl`). Standart joyi: `C:\src\pgsql\bin`. Boshqa joyda bo'lsa, `.env` faylida `PG_BIN` ni ko'rsating.

## Birinchi ishga tushirish

```
npm install
npm run db:start
npm run db:migrate
npm run db:seed
npm run dev
```

So'ng http://localhost:3000 ni oching.

`db:start` birinchi marta `.env` faylini tasodifiy parol bilan yaratadi, keyin `padarka_dev` va `padarka_test` bazalarini ochadi. PostgreSQL boshqa joyda bo'lsa, avval `.env.example` dan `.env` nusxa oling va `PG_BIN` ni yozing: parolni `db:start` baribir o'zi qo'yadi.

Baza fayllari loyihada emas, foydalanuvchi papkasidagi `padarka-pgdata` ichida turadi, chunki OneDrive ishlab turgan baza fayllarini buzishi mumkin. Server faqat shu kompyuterdan ochiq: `127.0.0.1:5433`.

`.env` faylini o'chirmang: baza paroli faqat o'sha yerda.

## Buyruqlar

| Buyruq | Vazifasi |
|---|---|
| `npm run db:start` | Bazani ishga tushiradi, kerak bo'lsa yaratadi |
| `npm run db:stop` | Bazani to'xtatadi |
| `npm run db:generate` | `src/db/schema.ts` o'zgarganda yangi SQL migratsiya yozadi |
| `npm run db:migrate` | Migratsiyalarni qo'llaydi |
| `npm run db:seed` | Namunaviy ma'lumot qo'shadi. Qayta ishga tushirsa, bor ma'lumotga tegmaydi |
| `npm run admin:create` | Admin yaratadi: login, ism va parolni terminalda so'raydi. Login band bo'lsa, o'sha adminning ismi va parolini yangilaydi, eski kirishlarini yopadi |
| `npm run dev` | Saytni ishlab chiqish rejimida ochadi |
| `npm run build` | Ishga tayyor versiyani yig'adi |
| `npm run start` | Yig'ilgan versiyani ishga tushiradi, faqat shu kompyuterdan ochiq: `127.0.0.1:3000` |
| `npm run lint` | Kod qoidalarini tekshiradi |
| `npm run typecheck` | TypeScript turlarini tekshiradi |
| `npm test` | Testlar. Faqat `padarka_test` bazasida ishlaydi va uni har safar noldan quradi. Bir vaqtda faqat bitta ishga tushirish mumkin |

## Papkalar

| Joy | Nima bor |
|---|---|
| `src/app` | Sahifalar va API. Mijoz sahifalari `(shop)` ichida |
| `src/components` | Sahifa qismlari: `shop` umumiy (menyu, savat xotirasi, kartochka), `home`, `catalog`, `order` |
| `src/lib` | Narx, matn va ish vaqtini ko'rsatish |
| `src/db` | Baza sxemasi, migratsiyalar, namunaviy ma'lumot |
| `src/server` | Asosiy mantiq: katalog, savat, buyurtma, admin kirishi. Sahifalar va bot shu funksiyalarni to'g'ridan-to'g'ri chaqiradi |
| `src/messages` | Interfeys va xato matnlari |
| `src/styles` | Dizayn tizimi: qiymatlar va tayyor qismlar |
| `design` | Tasdiqlangan maketlar va dizayn qoidalari |
| `scripts` | Baza va Next.js buyruqlari |
| `tests` | Testlar |

## Sahifalar

| Manzil | Nima |
|---|---|
| `/` | Bosh sahifa, to'plam yig'ish, narx bo'yicha tanlash |
| `/katalog` | Qidiruv va filtr: `turi`, `narx`, `q`, `saralash`, `sahifa` |
| `/mahsulot/[slug]` | Mahsulot |
| `/savat` | Savat va buyurtma berish |
| `/buyurtma/[token]` | Buyurtma holati, maxfiy havola orqali |
| `/admin` | Admin panel: buyurtmalar, mahsulotlar, toifalar, sozlamalar. Avval `npm run admin:create` |
| `/rasm/[name]` | Admin yuklagan suratlar |

Sayt holati: `/api/health` baza javob bersa 200, aks holda 503 qaytaradi.

## API

| So'rov | Vazifasi |
|---|---|
| `POST /api/cart/quote` | Savatdagi mahsulotlarning hozirgi narxi va qoldig'i |
| `POST /api/orders` | Buyurtma yaratadi. `idempotencyKey` takrorlansa, o'sha buyurtmani qaytaradi |
| `GET /api/orders/[token]` | Buyurtma holati, maxfiy havola orqali |
| `POST /api/admin/login`, `POST /api/admin/logout` | Admin kirishi va chiqishi |
| `GET /api/admin/me` | Hozir kirgan admin |
| `POST /api/admin/products`, `PUT` va `DELETE /api/admin/products/[id]` | Mahsulot qo'shish, o'zgartirish, o'chirish |
| `POST /api/admin/images` | Surat yuklash: so'rov tanasi faylning o'zi, 20 MB gacha |
| `POST /api/admin/categories`, `PUT` va `DELETE /api/admin/categories/[id]`, `PUT /api/admin/categories/order` | Toifalar va ularning tartibi |
| `POST /api/admin/orders/[id]/status` | Buyurtma holatini o'zgartirish |
| `PUT /api/admin/settings` | Telefon va ish vaqti |

Xato javobi: `{ "error": { "code", "message", ... } }`. Kod o'zgarmaydi, `message` esa mijozga ko'rsatiladigan matn.

## Serverda: proxy talablari

Ilova bitta jarayon bo'lib, reverse proxy (nginx, Caddy) ortida ishlaydi. Urinishlar cheklovi mijoz IP manziliga tayanadi, shuning uchun:

1. **Ilova porti internetga ochilmasin**, unga faqat proxy ulansin. Aks holda mijoz `X-Forwarded-For` ni o'zi yozib, cheklovni aylanib o'tadi. Docker ichida `npm run start -- --hostname 0.0.0.0` kerak bo'ladi, lekin portni tashqariga chiqarmang.
2. Proxy mijoz manzilini `X-Forwarded-For` ga **oxirgi** qilib yozsin: ilova faqat oxirgi manzilga ishonadi.
3. Proxy asl `Host` ni uzatsin: boshqa saytdan kelgan so'rovlar `Origin` va `Host` ni solishtirib rad etiladi.
4. Sayt HTTPS orqali ochilsin: admin cookie `Secure` bo'lgani uchun HTTP da ishlamaydi.
5. Proxy oldida yana bitta proxy yoki CDN tursa, birinchi proxy haqiqiy mijoz manzilini aniqlab berishi kerak, aks holda hamma mijoz bitta manzil bo'lib ko'rinadi.

nginx uchun:

```
client_max_body_size 20m;   # surat yuklash uchun
proxy_pass http://127.0.0.1:3000;
proxy_set_header Host $host;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
```

Yuklangan suratlar `UPLOAD_DIR` papkasida (standart: `uploads/`) turadi: ilova unga yoza olishi, u yangilashda o'chib ketmasligi va zaxira nusxaga kirishi kerak.

Telegram uchun `.env` ga `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID` va `APP_URL` (https) yoziladi, izohi `.env.example` da. Tokensiz sayt Telegram qismlarisiz ishlaydi. Haqiqiy botsiz sinash: `npx tsx scripts/fake-telegram.ts`.

Cheklov hisoblari xotirada turadi: ilova qayta ishga tushsa, nolga qaytadi.
