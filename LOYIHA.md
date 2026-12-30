# PADARKA UZ: butun loyiha bitta faylda

Holat sanasi: 2026-12-30. **1–4-bosqichlar tayyor, navbatda 5-bosqich (admin panel).**

Bu fayl yangi chat (yoki yangi dasturchi) ishni to'xtagan joydan davom ettirishi uchun yozilgan. Batafsil manbalar: reja [PLAN.md](PLAN.md), dizayn qoidalari [design/DIZAYN.md](design/DIZAYN.md), buyruqlar va API [README.md](README.md). Farq chiqsa, o'sha fayllar va kodning o'zi to'g'ri hisoblanadi.

## 1. Loyiha nima

Toshkentdagi PADARKA UZ sovg'alar do'koni ([Instagram](https://www.instagram.com/padarkachi_okaman/)) uchun sayt, Telegram bot va Mini App, admin panel. Sotiladi: gullar, atirlar, kosmetika.

- **Kod:** asl nusxasi `C:\dev\padarka` da. Masofaviy git ombori yo'q, boshqa kompyuterga zip orqali ko'chiriladi (13-bo'lim).
- **Git:** hali birorta commit qilinmagan. Zip ichida git tarixi yo'q.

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
| To'lov | Do'konda, olib ketishda. Click/Payme keyin |
| Yetkazish | Yo'q, faqat do'kondan olib ketish |
| Tasdiq | Do'kon telefon qilib tasdiqlagandan keyin sovg'a tayyorlanadi |
| Telegram | Mini App do'kon va buyurtma xabarlari |
| Boshqaruv | Web admin panel, 1–3 admin |
| Til | Avval o'zbek (lotin), rus va boshqalar oxirida |
| To'plam yig'ish | Mijoz qutini o'zi to'ldiradi, to'plam oddiy savatga tushadi |
| Quti | Pullik, **vaqtincha 45 000 so'm**, egasi keyin aniqlaydi |
| Logotip | "Lenta bilan bog'langan oy", `design/logo/belgi.svg`. Egasi keyin almashtirishi mumkin |
| Domen, server | Hali yo'q |

1-versiyaga kirmaydi: Click/Payme, kuryer, boshqa tillar, bonus dasturi, promokod.

## 4. Bosqichlar

| # | Bosqich | Tayyor bo'lish mezoni | Subagent | Holat |
|---|---|---|---|---|
| 1 | Poydevor: loyiha, baza, namunaviy ma'lumot | Loyiha ishga tushadi, baza to'ladi | Opus, high | ✅ |
| 2 | Asosiy mantiq: katalog, savat, buyurtma, qoldiq, admin kirishi | Testlar o'tadi, qoldiqdan ortiq sotib bo'lmaydi | Opus, high | ✅ |
| 3 | Dizayn tizimi | Egasi tasdiqlagan | Orchestrator, Sonnet medium | ✅ |
| 4 | Sayt | Telefon va kompyuterda to'liq buyurtma beriladi | Sonnet, medium (amalda bosh sahifa va savatni Opus yozdi) | ✅ |
| **5** | **Admin panel** | **Mahsulot qo'shiladi, buyurtma holati o'zgaradi** | **Sonnet, medium** | **Navbatda** |
| 6 | Bot va Mini App | Telegram ichida buyurtma beriladi, xabarlar keladi | Opus, high | |
| 7 | Tekshiruv: xavfsizlik, tezlik, xatolar | Jiddiy xato qolmagan | Xavfsizlik: Opus, high. Matn: Haiku, low | |
| 8 | Ishga tushirish: server, domen, zaxira nusxa, haqiqiy mahsulotlar | Sayt va bot ochiq ishlaydi | Sonnet, high | |
| 9 | Click/Payme, rus va boshqa tillar | Alohida reja | Keyin | |

## 5. Texnologiya va ishga tushirish

Next.js 16.5 (App Router, `cacheComponents`, `partialPrefetching`), React 19, TypeScript, Drizzle ORM, PostgreSQL 16, Zod, Vitest. Bot uchun grammY rejalashtirilgan. Kompyuter: Windows, PowerShell 5.1, Docker ishlamaydi.

```
npm run db:start     # baza, 127.0.0.1:5433
npm run db:migrate
npm run dev          # http://localhost:3000
```

Tekshiruv: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. Birinchi o'rnatish va qolgan buyruqlar README.md da.

- 3000-port band bo'lsa, oldingi chatdan qolgan dev server ishlab turgan bo'lishi mumkin.
- Testlar `padarka_test` bazasini har safar noldan quradi, shuning uchun bir vaqtda bitta `npm test` ishlaydi.
- Oxirgi natija: 238 ta testning hammasi o'tgan, typecheck, lint va build toza.

## 6. Nima qurilgan

### Sahifalar

| Manzil | Nima |
|---|---|
| `/` | Manzarali bosh qism, to'plam yig'ish (`#toplam`), "Menga [gul] kerak, narxi [...]" tanlovi (`#tayyor`), olish tartibi |
| `/katalog` | Qidiruv va filtr: `turi`, `narx`, `q`, `saralash=arzon\|qimmat`, `sahifa` |
| `/mahsulot/[slug]` | Surat, tur tanlash, son, savatga solish |
| `/savat` | Savat va buyurtma formasi |
| `/buyurtma/[token]` | Buyurtma holati, maxfiy havola orqali |
| `/dokon` | Manzil, ish vaqti, aloqa |

API: `POST /api/cart/quote`, `POST /api/orders`, `GET /api/orders/[token]`, `POST /api/admin/login`, `POST /api/admin/logout`, `GET /api/admin/me`, `GET /api/health`.

### Papkalar

| Joy | Nima |
|---|---|
| `src/app/(shop)` | Mijoz sahifalari |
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
- `store_settings`: bitta qator: nom, manzil, telefon, ish vaqti, vaqt mintaqasi.

Narx butun so'mda.

### Asosiy qoidalar (kodda bor, buzilmasin)

- Buyurtma holati: `new → confirmed → ready → picked_up`, oxirgisigacha istalgan paytda `cancelled`. Bekor qilishda sabab shart va qoldiq qaytadi. `picked_up` bo'lganda do'kondagi to'lov yozuvi ochiladi.
- Buyurtma yaratish bitta tranzaksiyada: qulflar tartibi kalit → telefon → variantlar (id bo'yicha). Bir `idempotencyKey` ikkinchi buyurtma ochmaydi.
- Bir raqamda ko'pi bilan 3 ta tasdiqlanmagan buyurtma. Savatda 20 qator, har birida 20 dona, tabrik 300 belgi.
- Olib ketish: serverda kamida 1 soatdan keyin, ko'pi bilan 30 kun ichida, ish vaqtida. Forma 14 kunni yarim soatlik oraliqda taklif qiladi.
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

## 9. Keyingi ish: 5-bosqich, admin panel

**Tayyor mezon:** egasi admin panelga kirib mahsulot qo'sha oladi va buyurtma holatini o'zgartira oladi. Fon: `data-surface="paper"`.

**Allaqachon bor**
- Kirish va chiqish mantig'i: `logIn`, `logOut`, `startAdminSession`, `endAdminSession`, API yo'llari. Sessiya 7 kun, urinishlar cheklangan.
- `requireAdmin(loginPath)`: har admin sahifasi va API yo'lida **birinchi** chaqiriladi. Sahifa kirish manzilini beradi, API hech narsa bermaydi (401).
- `changeOrderStatus(db, { orderId, adminId, to, reason })`: qoldiq, tarix va to'lovni o'zi boshqaradi. Holat boshqa yo'l bilan o'zgartirilmaydi.
- Admin `npm run admin:create` bilan yaratiladi. Buni egasi terminalda o'zi bajaradi, parolni o'zi kiritadi. Bajarilgan-bajarilmagani tekshirilmagan.

**Quriladi (rejadan)**
1. Kirish sahifasi va admin ramkasi (menyu, chiqish).
2. Buyurtmalar: ro'yxat, holat bo'yicha filtr, bitta buyurtma sahifasi (mijoz, telefon, vaqt, tarkib, tabrik, izoh, tarix), holatni o'zgartirish, sabab yozib bekor qilish.
3. Mahsulotlar: nom, tavsif, kategoriya, variantlar (narx, eski narx, qoldiq), suratlar, faolligi, to'plamga kirishi. Quti narxi ham shu yerdan o'zgaradi.
4. Kategoriyalar.
5. Do'kon sozlamalari: manzil, telefon, ish vaqti.

**Takliflar va ehtiyot joylar (egasi bilan kelishilmagan, qurishda hal qilinadi)**
- Manzillar: `/admin`, `/admin/buyurtmalar`, `/admin/mahsulotlar` va hokazo, `src/app/admin` ichida. Noindex qo'yiladi.
- Mahsulotni bazadan o'chirish o'rniga yashirish (`is_active`) ma'qul: variant o'chsa, bekor qilingan buyurtmaning qoldig'i qaytmaydi.
- Qoldiq tahrirlanayotganda yangi buyurtma tushishi mumkin. Forma eski sonni ustidan yozib yubormasligi kerak: qatorni qulflash yoki eski qiymatni solishtirish.
- Bir nechta variant qulflansa, tartib id bo'yicha bo'lsin, aks holda buyurtma bilan o'zaro qulflanish chiqadi.
- `readJson` 16 KB dan katta so'rovni olmaydi, surat yuklash uchun alohida yo'l kerak. Yuklangan surat `public/` ga qo'yilmasin: `next start` build'dan keyin qo'shilgan fayllarni bermaydi. Alohida papka va uni beruvchi yo'l kerak, papka 8-bosqichda zaxira nusxaga ham kiradi.
- Yuklangan fayl turi mazmuniga qarab tekshiriladi, hajmi cheklanadi, nomini server beradi, SVG qabul qilinmaydi.
- Admin buyurtmalarni telefondan ham ko'radi: jadval 360 px da ham o'qilsin.

**Tekshiruv:** yangi mantiq testlari; kirmagan odamga hamma admin sahifa va API yopiqligi; brauzerda mahsulot qo'shib, uni saytda ko'rish va sotib olish; buyurtmani hamma holatdan o'tkazish; bekor qilinganda qoldiq qaytishi; kompyuter va telefon o'lchami; `npm run build`. Sinov yozuvlari oxirida tozalanadi, faqat o'zi yaratganlari.

## 10. Keyingi bosqichlar uchun eslatmalar

**6-bosqich (bot va Mini App)**
- Mini App shu saytning o'zi, `night` foni bilan. Mijoz Telegram `initData` orqali taniladi, imzosi serverda tekshiriladi. `customers.telegram_id` va buyurtma manbasi `mini_app` bazada tayyor.
- Mijozga xabar: qabul qilindi, tasdiqlandi, tayyor, bekor qilindi. Adminlar guruhiga: yangi buyurtma.
- Saytdan buyurtma bergan mijoz havola orqali botga ulanadi. Bosh sahifadagi Telegram bo'limi shu bosqichda qo'shiladi.

**7-bosqich:** `/api/orders/%E0%A4%A` kabi buzuq manzil 404 o'rniga 500 qaytaradi.

**8-bosqich**
- `metadataBase` ga domen yoziladi, namunaviy mahsulotlar va `public/namuna` olib tashlanadi.
- Proxy talablari README.md da. Shaxsiy ma'lumotlarni O'zbekistonda saqlash talabi borligi uchun mahalliy VPS tavsiya etiladi, aniq talablar oldindan tekshiriladi.

## 11. Hozirgi cheklovlar

- Mahsulot, surat, narx, manzil va telefon namuna. Suratlarni sun'iy intellekt chizgan, haqiqiy mahsulot o'rnida ishlatilmaydi.
- Bitta buyurtmada bitta tabriknoma: ikki to'plam yig'ilsa, tabriklar bitta matnga qo'shiladi.
- Haqiqiy telefonda sinalmagan. Dev saytni telefondan kompyuterning IP manzili orqali ochsa, buyurtma ketmaydi: brauzer `crypto.randomUUID` ni faqat HTTPS yoki localhost'da beradi.
- Mavjud bo'lmagan mahsulot yoki buyurtma manzili "topilmadi" sahifasini ko'rsatadi, lekin HTTP kodi 200 (noindex bilan).

## 12. Egasidan kutilayotganlar

| Nima | Qachon |
|---|---|
| Admin yaratish: `npm run admin:create` | 5-bosqich |
| Qutining haqiqiy narxi | 5-bosqich |
| Logotip ma'qulmi | Istalgan payt |
| Bot tokeni (`.env` ga o'zi yozadi) va xabarlar boradigan guruh | 6-bosqich |
| Do'kon manzili, telefoni, ish vaqti | 8-bosqich |
| Mahsulotlar: nom, narx, surat (to'g'ridan olingan, fonsiz, 4:5, kamida 1000 px) | 8-bosqich |
| Domen va VPS | 8-bosqich |
| Click/Payme shartnomasi | 9-bosqich |

## 13. Boshqa kompyuterda ochish (Windows)

1. Node.js 22.12 yoki yangirog'ini va PostgreSQL 16 ni o'rnating.
2. `padarka.zip` ni oching, masalan `C:\dev\padarka` ga. OneDrive ichiga qo'ymang.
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

Zip ichida yo'q narsalar: `.env` (har kompyuterda o'zining paroli bo'ladi), baza ma'lumotlari (`db:seed` namunalarni qaytadan qo'shadi, admin va buyurtmalar ko'chmaydi), `node_modules`. Yig'ish va birinchi ochilishda internet kerak: shriftlar Google Fonts'dan olinadi.

Ikki kompyuterda parallel o'zgartirilsa, nusxalar bir-biridan ajralib ketadi: bittasida davom ettiring yoki git ombori oching.
