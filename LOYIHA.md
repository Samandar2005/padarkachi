# PADARKA UZ: butun loyiha bitta faylda

Holat sanasi: 2026-12-30. **1–6-bosqichlar, karta to'lovi va kuryer tayyor. Navbatdagisi egasining tasdig'idan keyin.**

Bu fayl yangi chat (yoki yangi dasturchi) ishni to'xtagan joydan davom ettirishi uchun yozilgan. Batafsil manbalar: reja [PLAN.md](PLAN.md), dizayn qoidalari [design/DIZAYN.md](design/DIZAYN.md), buyruqlar va API [README.md](README.md). Farq chiqsa, o'sha fayllar va kodning o'zi to'g'ri hisoblanadi.

## 1. Loyiha nima

Toshkentdagi PADARKA UZ sovg'alar do'koni ([Instagram](https://www.instagram.com/padarkachi_okaman/)) uchun sayt, Telegram bot va Mini App, admin panel. Sotiladi: gullar, atirlar, kosmetika.

- **Kod:** `C:\Users\group\Desktop\Test\padarka`.
- **Git:** `master`, masofaviy ombor: https://github.com/Samandar2005/padarkachi
- **Demo:** https://padarka-demo.northcentralus.cloudapp.azure.com (vaqtinchalik, 14-bo'lim).

## 2. Egasi bilan ishlash qoidalari

1. Egasi o'zbekcha (lotin) yozadi, javob ham shu tilda.
2. Bosqichlar ketma-ket bajariladi. Har bosqich oxirida natija ko'rsatiladi, keyingisi egasining tasdig'idan keyin boshlanadi.
3. Asosiy sessiya orchestrator va reviewer. Kodni subagentlar yozadi, model va effort vazifa murakkabligiga qarab tanlanadi. Subagent ishi kod o'qib chiqilib, testlar o'tgandan keyin qabul qilinadi. Ikki subagent bir vaqtda bitta faylga tegmaydi.
4. Dizayn tasdiqlangan ("Olam"). Yangi uslub o'ylab topilmaydi, yangi sahifalar shu tizimda quriladi.
5. Bot tokenini egasi `.env` ga o'zi yozadi, chatga yubormaydi. Baza paroli faqat `.env` da: fayl o'chirilmaydi, ichi chatga chiqarilmaydi.

## 3. Kelishilgan qarorlar

| Mavzu | Qaror |
|---|---|
| Mahsulotlar | Egasining so'ziga ko'ra hammasi original. Nusxalar katalogga kirmaydi, "Originaliga 1:1 sifat" iborasi ishlatilmaydi |
| Katalog | Egasi admin paneldan o'zi kiritadi |
| Buyurtma | Savat orqali, ro'yxatdan o'tmasdan |
| To'lov | Kartaga o'tkazma, chekni admin tasdiqlaydi. Click/Payme keyin |
| Yetkazish | Kuryer orqali, to'lov tasdiqlangach. Olib ketish yo'q |
| Tasdiq | Admin chekni tasdiqlagandan keyin sovg'a tayyorlanadi |
| Telegram | Mini App do'kon va buyurtma xabarlari |
| Boshqaruv | Web admin panel, 1–3 admin |
| Til | Avval o'zbek (lotin), rus va boshqalar oxirida |
| To'plam yig'ish | Mijoz qutini o'zi to'ldiradi, to'plam oddiy savatga tushadi |
| Quti | Pullik, **vaqtincha 45 000 so'm**, egasi keyin aniqlaydi |
| Logotip | "Lenta bilan bog'langan oy", `design/logo/belgi.svg`. Egasi keyin almashtirishi mumkin |
| Manzil | Do'kon egasining iltimosi bilan saytdan olib tashlangan (2026-12-30). Bazadagi `address` ustuni qolgan, lekin hech qayerda ko'rsatilmaydi |
| Domen, server | Domen yo'q. Ko'rsatish uchun vaqtinchalik Azure server bor |

1-versiyaga kirmaydi: Click/Payme, boshqa tillar, bonus dasturi, promokod.

## 4. Bosqichlar

| # | Bosqich | Tayyor bo'lish mezoni | Subagent | Holat |
|---|---|---|---|---|
| 1 | Poydevor: loyiha, baza, namunaviy ma'lumot | Loyiha ishga tushadi, baza to'ladi | Opus, high | ✅ |
| 2 | Asosiy mantiq: katalog, savat, buyurtma, qoldiq, admin kirishi | Testlar o'tadi, qoldiqdan ortiq sotib bo'lmaydi | Opus, high | ✅ |
| 3 | Dizayn tizimi | Egasi tasdiqlagan | Orchestrator, Sonnet medium | ✅ |
| 4 | Sayt | Telefon va kompyuterda to'liq buyurtma beriladi | Sonnet, medium (amalda bosh sahifa va savatni Opus yozdi) | ✅ |
| 5 | Admin panel | Mahsulot qo'shiladi, buyurtma holati o'zgaradi | Server qismi: Opus, high. Sahifalar: Sonnet, medium | ✅ |
| 6 | Bot va Mini App | Telegram ichida buyurtma beriladi, xabarlar keladi | Opus, high | ✅ |
| 7 | Tekshiruv: xavfsizlik, tezlik, xatolar | Jiddiy xato qolmagan | Xavfsizlik: Opus, high. Matn: Haiku, low | |
| 8 | Ishga tushirish: server, domen, zaxira nusxa, haqiqiy mahsulotlar | Sayt va bot ochiq ishlaydi | Sonnet, high | |
| 9 | Click/Payme, rus va boshqa tillar | Alohida reja | Keyin | |

## 5. Texnologiya va ishga tushirish

Next.js 16.5 (App Router, `cacheComponents`, `partialPrefetching`), React 19, TypeScript, Drizzle ORM, PostgreSQL 16, Zod, Vitest. Bot: grammY. Kompyuter: Windows, PowerShell 5.1, Docker ishlamaydi.

```
npm run db:start     # baza, 127.0.0.1:5433
npm run db:migrate
npm run dev          # http://localhost:3000
```

Tekshiruv: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. Birinchi o'rnatish va qolgan buyruqlar README.md da.

- 3000-port band bo'lsa, oldingi chatdan qolgan dev server ishlab turgan bo'lishi mumkin.
- Testlar `padarka_test` bazasini har safar noldan quradi, shuning uchun bir vaqtda bitta `npm test` ishlaydi.
- Oxirgi natija: 585 ta testning hammasi o'tgan, typecheck, lint va build toza.

## 6. Nima qurilgan

### Sahifalar

| Manzil | Nima |
|---|---|
| `/` | Manzarali bosh qism, to'plam yig'ish (`#toplam`), "Menga [gul] kerak, narxi [...]" tanlovi (`#tayyor`), olish tartibi |
| `/katalog` | Qidiruv va filtr: `turi`, `narx`, `q`, `saralash=arzon\|qimmat`, `sahifa` |
| `/mahsulot/[slug]` | Surat, tur tanlash, son, savatga solish |
| `/savat` | Savat va buyurtma formasi |
| `/buyurtma/[token]` | Buyurtma holati, maxfiy havola orqali |
| `/admin/kirish` | Admin kirishi |
| `/admin/buyurtmalar`, `/admin/buyurtmalar/[id]` | Buyurtmalar, holatni o'zgartirish, sabab yozib bekor qilish |
| `/admin/mahsulotlar`, `.../yangi`, `.../[id]` | Mahsulotlar: surat, narx, qoldiq, turlar |
| `/admin/toifalar`, `/admin/sozlamalar` | Toifalar; telefon va ish vaqti |
| `/rasm/[name]` | Yuklangan suratlar |

Admin API: `/api/admin/{products,images,categories,orders,settings}`, ro'yxati README.md da. Qolgani:

API: `POST /api/cart/quote`, `POST /api/orders`, `GET /api/orders/[token]`, `POST /api/admin/login`, `POST /api/admin/logout`, `GET /api/admin/me`, `GET /api/health`.

### Papkalar

| Joy | Nima |
|---|---|
| `src/app/(shop)` | Mijoz sahifalari |
| `src/app/admin`, `src/components/admin` | Admin panel, foni `paper` |
| `src/app/api` | API |
| `src/components/{shop,home,catalog,order}` | Sahifa qismlari |
| `src/server` | Asosiy mantiq. Sahifalar, API va kelajakdagi bot shu funksiyalarni chaqiradi |
| `src/db` | Sxema, migratsiyalar (0000–0003), namunaviy ma'lumot |
| `src/messages` | Hamma interfeys matni (`uz.ts` va `uz/`) |
| `src/lib` | Narx, matn, ish vaqti, savat chegaralari |
| `src/styles` | `tokens.css`, `ui.css`, `shop.css` |

### Baza

- `categories`: slug, nom, tartib, faolligi.
- `products`: slug, kategoriya, nom, tavsif, `is_active`, `is_featured`, `in_set_builder` (to'plamga solsa bo'ladi), `is_gift_box` (quti, bazada faqat bitta).
- `product_variants`: **narx va qoldiq faqat shu yerda.** `label`, `price`, `old_price` (narxdan katta bo'lishi shart), `stock`, tartib, faolligi. Oddiy mahsulotda bitta variant.
- `product_images`: `path`, `alt`, tartib.
- `admins`, `admin_sessions`: parol va sessiya tokeni faqat xesh ko'rinishida.
- `customers`: Telegram mijozlari uchun, hozir bo'sh.
- `orders`, `order_items` (nom va narx buyurtma paytidagi nusxa), `order_status_history`, `payments`.
- `store_settings`: bitta qator: nom, manzil (ishlatilmaydi), telefon, ish vaqti, vaqt mintaqasi.

Narx butun so'mda.

### Asosiy qoidalar (kodda bor, buzilmasin)

- Buyurtma holati va to'lov: "Karta to'lovi, chek va kuryer" bo'limiga qarang. Bekor qilishda sabab shart va qoldiq qaytadi.
- Buyurtma yaratish bitta tranzaksiyada: qulflar tartibi kalit → telefon → variantlar (id bo'yicha). Bir `idempotencyKey` ikkinchi buyurtma ochmaydi.
- Bir raqamda ko'pi bilan 3 ta tasdiqlanmagan buyurtma. Savatda 20 qator, har birida 20 dona, tabrik 300 belgi.
- Yetkazish vaqti (`pickup_at`): serverda kamida 2 soatdan keyin, ko'pi bilan 30 kun ichida, ish vaqtida. Forma 14 kunni yarim soatlik oraliqda taklif qiladi.
- Narx, nom va qoldiq doim serverdan olinadi. Brauzerda faqat id, son va tabrik matni saqlanadi (`padarka.cart.v1`).
- To'plamda ko'pi bilan 6 ta narsa, tabrik 90 belgi. Quti narxi birinchi narsa bilan qo'shiladi, quti ro'yxatlarda ko'rinmaydi, qoldig'i tugasa to'plam qutisiz beriladi.
- Buyurtma havolasi mijoz ismi, telefoni, izohi, tabrigi va bekor qilish sababini ko'rsatmaydi.

## 7. Dizayn: "Olam"

Tun osmoni, oy, pion va ipak lenta. To'liq qoidalar `design/DIZAYN.md` da, tasdiqlangan ko'rinish `design/olam.html`, qismlar ko'rgazmasi `design/dizayn-tizimi.html`. `design/1-urinish/` va `A-`, `B-`, `C-` rasmlar eski variantlar, ulardan foydalanilmaydi.

**Shrift:** Forum (sarlavha va katta summa), Onest (qolgan hammasi), Marck Script (faqat tabrik kartochkasi).

**Uch fon**, `data-surface` bilan almashadi:

| | `night`: sayt, Mini App | `blush`: bitta tushuntiruvchi bo'lim | `paper`: admin panel |
|---|---|---|---|
| Fon `--bg` | `#1d1826` | `#e9c3b9` | `#f8f3f1` |
| Yuza `--surface` | `#2b2136` | `#f4dcd5` | `#ffffff` |
| Tanlangan `--selected` | `#5b3350` | `#ffffff` | `#f6dfd9` |
| Matn `--text` | `#f4eeeb` | `#1d1826` | `#1d1826` |
| Ikkinchi matn `--muted` | `#cbbccb` | `#57404d` | `#665766` |
| Urg'u `--accent` | `#f3b9ae` | `#6d1a33` | `#6d1a33` |
| Asosiy tugma `--action` | `#e2c6c0` | `#1d1826` | `#1d1826` |

**Qoidalar**
1. Avval `ui.css` dagi tayyor qism olinadi. Yangisi `ui.css` ga va ko'rgazmaga birga qo'shiladi.
2. Rang faqat ma'nosi bilan yoziladi (`var(--bg)`), qism ichida `#...` yozilmaydi.
3. Bir ekranda bitta to'ldirilgan tugma, qolganlari `.btn-line` yoki `.btn-quiet`.
4. Holat faqat rang bilan emas, so'z bilan ham bildiriladi.
5. Bosiladigan joy kamida 48 px, matn kamida 14 px, 360 px kenglikkacha ishlaydi.
6. Maydon nomi doim tepasida, xato matni nima qilishni aytadi, kiritilgan ma'lumot o'chmaydi.
7. Qismlar o'z-o'zidan "uchib" chiqmaydi. Yagona katta harakat: narsa qutiga tushadi.
8. Matn "siz" deb, qisqa. Narx `350 000 so'm` (`formatPrice`). Ekranda o‘, g‘ uchun U+2018, boshqa joyda U+2019, bazadan kelgan matn `typo()` orqali chiqadi.

**Admin uchun `ui.css` da tayyor:** `.table-wrap`, `.table`, `.num`, `.status-*` (nomlari bazadagi bilan bir xil), `.field`, `.input`, `.choice`, `.check`, `.dialog`, `.toast`, `.note`, `.empty`, `.wait`, `.btn-danger`.

## 8. Kod qoidalari

- Ma'lumot har so'rovda olinadi: `<Suspense>` ichidagi async komponentda `await connection()`, keyin `getDb()`. `use cache` ishlatilmaydi, shu sababli `next build` bazasiz ham o'tadi.
- Mantiq `src/server` da turadi va `db` ni birinchi argument qilib oladi. Kutilgan xatolar `Result` (`ok`/`fail`) bilan qaytadi, har kodning matni `src/messages/uz.ts` dagi `errors` da.
- API yo'llari `route()` bilan o'raladi: begona saytdan kelgan so'rovni rad etadi va xatoni yashiradi.
- Foydalanuvchi kiritgan narsa Zod bilan tekshiriladi, tayyor qismlar `src/server/input.ts` da.
- `tokens.css` va `ui.css` `@layer` ichida, sahifa joylashuvi CSS modullarda.
- Interfeys matni komponentga yozilmaydi, `src/messages` ga yoziladi.
- Izohlar inglizcha va qisqa, hujjatlar o'zbekcha.
- Yangi mantiqqa test yoziladi (`withRollback` `tests/test-db.ts` da, namunalar `tests/fixtures.ts` da).

## 9. Admin panel (5-bosqich, tayyor)

**Kirish:** admin faqat terminalda yaratiladi (`npm run admin:create`), parolni egasi o'zi kiritadi. Har admin sahifasi va API yo'li `requireAdmin()` ni birinchi chaqiradi.

**Buzilmasin**
- Qulflar tartibi: mahsulot → variantlar (id bo'yicha) → toifa. Buyurtma faqat variantlarni qulflaydi.
- Qoldiq forma ochilgandagi son (`stockWas`) bilan birga yuboriladi. Egasi tegmagan qoldiq yozilmaydi, tegilgani esa bu orada o'zgargan bo'lsa, `stock_changed` bilan qaytadi.
- Saqlangan variant o'chirilmaydi, faqat sotuvdan olinadi. Mahsulot faqat hech kim buyurtma qilmagan bo'lsa o'chadi, aks holda yashiriladi. Quti o'chirilmaydi.
- Slug yaratilganda qo'yiladi va nom o'zgarsa ham o'zgarmaydi: bosh sahifa `gullar`, `atirlar`, `kosmetika` ga tayanadi.
- `priceItems` avval variantlarni qulflaydi, keyin alohida so'rovda o'qiydi. Bittaga birlashtirilsa, hozirgina yashirilgan mahsulot sotilib ketadi.

**Suratlar**
- `UPLOAD_DIR` da (standart: `uploads/`) saqlanadi, `/rasm/...` dan beriladi. JPG, PNG, WebP, 20 MB gacha. Turi mazmuniga qarab aniqlanadi, 1600×2000 ga kichraytiriladi, metama'lumoti (joylashuv) o'chadi.
- Foni bor oddiy surat nomi `-foto.webp` bilan tugaydi, sayt uni doira ichiga kesib qo'yadi. Fonsiz surat avvalgidek ko'rinadi.
- Fayllar diskdan o'chirilmaydi, ishlatilmayotganlari yig'ilib boradi.

### Telegram (6-bosqich, tayyor)

- Bot (grammY) shu loyihaning ichida: `POST /api/telegram/webhook`. Alohida jarayon yo'q. Server ishga tushganda webhook, menyu tugmasi va buyruqlarni o'zi sozlaydi. Tokensiz hamma Telegram qismi o'chiq turadi va yashirinadi.
- `.env`: `TELEGRAM_BOT_TOKEN`, `APP_URL`. Telegram guruhlari ishlatilmaydi (egasining qarori): hammasi adminlarning shaxsiy chatida. Ishlab chiquvchi kompyuterida `APP_URL` yozilmaydi, aks holda webhook serverdan tortib olinadi.
- Kod: `src/server/telegram*.ts`, `src/components/telegram`, matnlar `src/messages/uz/telegram.ts`.
- Xabarlar navbati `telegram_messages` jadvalida: buyurtma yoki holat bilan **bitta tranzaksiyada** yoziladi, keyin fonda yuboriladi. Bitta buyurtma va turga bitta xabar. Telegram ishlamasa ham buyurtma to'xtamaydi.
- Mini App shu saytning o'zi. Mijoz `X-Telegram-Init-Data` orqali taniladi, imzosi serverda tekshiriladi (24 soat). Yaroqsiz bo'lsa, rad etiladi va hech qachon mehmon buyurtmasiga aylantirilmaydi: aks holda bitta buyurtma ikkita bo'lib qoladi.
- Saytdan berilgan buyurtma `t.me/<bot>?start=<token>` orqali ulanadi. Boshqaga ulangan buyurtma qayta ulanmaydi.
- Bekor qilish sababi mijozga yuborilmaydi. Buyurtma ma'lumoti faqat o'z mijoziga va ulangan adminlarga boradi.
- Sinov: `npx tsx scripts/fake-telegram.ts` soxta Telegram ochadi, tartibi fayl boshida.

### Karta to'lovi, chek va kuryer (tayyor)

- Yo'l: buyurtma → mijoz kartaga pul o'tkazadi → chekni (rasm yoki PDF) botga yuboradi → admin tasdiqlaydi yoki sababi bilan rad etadi → Tayyorlanmoqda → Kuryer yo'lda → Yetkazildi. Do'kondan olib ketish yo'q.
- Buyurtma holati: `new → confirmed → on_the_way → delivered`, `cancelled`. `new → confirmed` **faqat** to'lovni tasdiqlash bilan bo'ladi, bitta tranzaksiyada.
- To'lov `payments` da: `pending`, `waiting_approval`, `paid`, `refund_due`, `refunded`. To'langan buyurtma bekor qilinsa, `refund_due`: pulni do'kon qo'lda qaytaradi.
- Qaror buyurtma qatori qulfi ostida olinadi: ikki marta bosish, ikki admin, chat va panel birga ham bitta qaror beradi.
- 2 soatda chek kelmasa, buyurtma o'zi bekor bo'ladi va qoldiq qaytadi. Chek tekshirilayotganda bekor bo'lmaydi.
- Chek fayli bizda saqlanmaydi, faqat Telegram raqami. Panel uni `/api/admin/receipts/[id]/file` orqali ko'rsatadi, faqat adminga.
- Karta raqami va egasi admin panel sozlamalarida (`store_settings.card_number`, `card_holder`): egasi istagan payt o'zi almashtiradi, sayt va bot darhol yangisini ko'rsatadi. Yozilmasa, sahifa "do'kon qo'ng'iroq qiladi" deydi.
- Yetkazish narxi admin panel sozlamalarida: bo'sh = telefonda kelishiladi, 0 = bepul, son = jamiga qo'shiladi.
- **Admin Telegram'da:** panelda Sozlamalar → "Mening Telegramim" orqali bir martalik havola bilan ulanadi. Cheklar shaxsiy chatiga ✅/❌ tugmalari bilan keladi, `/tolovlar` navbatni ko'rsatadi, menyu tugmasi boshqaruvni ochadi (`/admin/telegram`).
- **Do'konlarga uzatish:** to'lov tasdiqlangach, adminga bitta tayyor xabar keladi: buyumlar rasmi (kollaj), soni, vaqt, manzil, xarita, mijoz telefoni, tabrik. Narx va panel havolasi yo'q, chunki u begona do'konlarga uzatiladi. Ortidan lokatsiya nuqtasi. Tagidagi tugmalar: Kuryerga berildi → Yetkazildi.
- **Lokatsiya:** saytda ixtiyoriy tugma yoki botga yuborilgan nuqta (`orders.delivery_lat/lng`). Ochiq buyurtma sahifasi va APIda hech qachon ko'rsatilmaydi.
- Toifalar: gullar, atirlar, kosmetika, shokoladlar, kichik sovg'alar, texnika. Brendli texnika (masalan, Dyson) faqat asl bo'lsa shu nom bilan sotiladi.
- Bot bannerlari: `public/bot`, manbasi `design/bot/banner.html`, yig'ish: `node design/bot/yigish.mjs`.

## 10. Keyingi bosqichlar uchun eslatmalar

**7-bosqich:** `/api/orders/%E0%A4%A` kabi buzuq manzil 404 o'rniga 500 qaytaradi.

**8-bosqich**
- `UPLOAD_DIR` zaxira nusxaga kiradi va yangilashda o'chib ketmasin. nginx ishlatilsa, `client_max_body_size 20m` kerak.
- `metadataBase` ga domen yoziladi, namunaviy mahsulotlar va `public/namuna` olib tashlanadi.
- Proxy talablari README.md da. Shaxsiy ma'lumotlarni O'zbekistonda saqlash talabi borligi uchun mahalliy VPS tavsiya etiladi, aniq talablar oldindan tekshiriladi.

## 11. Hozirgi cheklovlar

- Mahsulot, surat, narx va telefon namuna. Suratlarni sun'iy intellekt chizgan, haqiqiy mahsulot o'rnida ishlatilmaydi.
- Bitta buyurtmada bitta tabriknoma: ikki to'plam yig'ilsa, tabriklar bitta matnga qo'shiladi.
- iPhone HEIC surati qabul qilinmaydi (telefon odatda o'zi JPG qilib beradi). Admin panel haqiqiy telefon suratlari bilan sinalmagan.
- Admin formasi saqlanmagan o'zgarishda ogohlantiradi, faqat brauzerning "Orqaga" tugmasida emas.
- Bot va Mini App haqiqiy Telegram'da (Web versiyasi, @padarkaUzbot) sinalgan: buyurtma, to'rt xil xabar, saytdagi buyurtmani ulash. Telefondagi ilovada hali sinalmagan.
- Haqiqiy telefonda sinalmagan. Dev saytni telefondan kompyuterning IP manzili orqali ochsa, buyurtma ketmaydi: brauzer `crypto.randomUUID` ni faqat HTTPS yoki localhost'da beradi.
- Mavjud bo'lmagan mahsulot yoki buyurtma manzili "topilmadi" sahifasini ko'rsatadi, lekin HTTP kodi 200 (noindex bilan).

## 12. Egasidan kutilayotganlar

| Nima | Qachon |
|---|---|
| Admin yaratish: `npm run admin:create` | Hozir |
| Qutining haqiqiy narxi: admin paneldan o'zi yozadi | Istalgan payt |
| Logotip ma'qulmi | Istalgan payt |
| Bot tokeni va xabarlar boradigan guruh: serverda `server-telegram.sh` orqali o'zi yozadi (14-bo'lim) | Hozir |
| Do'kon telefoni, ish vaqti: admin paneldan o'zi yozadi | 8-bosqich |
| Mahsulotlar: nom, narx, surat (to'g'ridan olingan, fonsiz, 4:5, kamida 1000 px) | 8-bosqich |
| Domen va VPS | 8-bosqich |
| Click/Payme shartnomasi | 9-bosqich |

## 13. Boshqa kompyuterda ochish (Windows)

1. Node.js 22.12 yoki yangirog'ini va PostgreSQL 16 ni o'rnating.
2. Kodni GitHub'dan oling (`git clone`), masalan `C:\dev\padarka` ga. OneDrive ichiga qo'ymang.
3. Loyiha papkasida Buyruqlar satrini (cmd) oching. PowerShell'da `npm` "running scripts is disabled" desa ham cmd ishlaydi.
4. `.env.example` dan nusxa olib, `.env` deb nomlang va unga PostgreSQL papkasini yozing. Parolga tegmang, uni keyingi qadam o'zi qo'yadi:

   ```
   PG_BIN=C:\Program Files\PostgreSQL\16\bin
   ```

5. Buyruqlarni ketma-ket bajaring:

   ```
   npm ci
   npm run db:start
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

6. http://localhost:3000 ni oching.

Kompyuter qayta yoqilganda faqat `npm run db:start` va `npm run dev` kerak.

GitHub'da yo'q narsalar: `uploads` (yuklangan suratlar), `.env` (har kompyuterda o'zining paroli bo'ladi), baza ma'lumotlari (`db:seed` namunalarni qaytadan qo'shadi, admin va buyurtmalar ko'chmaydi), `node_modules`. Yig'ish va birinchi ochilishda internet kerak: shriftlar Google Fonts'dan olinadi.

Ikki kompyuterda parallel o'zgartirilsa, nusxalar bir-biridan ajralib ketadi: ishni git orqali (`pull`, `push`) olib boring.

## 14. Demo server (vaqtinchalik)

Azure, resurs guruhi `padarka-demo`, Ubuntu 24.04, North Central US. Azure krediti 2027-01-24 da tugaydi, server o'shanda to'xtaydi. Boshqa Azure serverlariga tegilmaydi.

- Kod `/opt/padarka` da, xizmat `padarka` (systemd), oldida Caddy (HTTPS), baza PostgreSQL 16, suratlar `/opt/padarka/uploads`.
- Kirish: `ssh -i ~/.ssh/padarka_demo azureuser@padarka-demo.northcentralus.cloudapp.azure.com`. SSH faqat ruxsat berilgan IP dan ochiq (NSG qoidasi `ssh`).
- Telegram: `sudo bash /opt/padarka/scripts/server-telegram.sh` tokenni so'raydi, `.env` ga yozadi va saytni qayta ishga tushiradi.
- Yangilash: `git archive` bilan arxiv, serverda eski `src` o'rniga ochiladi, so'ng `npm ci`, `db:migrate`, `build` va xizmatni qayta ishga tushirish. `.env` va `uploads` ga tegilmaydi.
