# PADARKA UZ: sayt va Telegram bot rejasi

Holat: reja tasdiqlangan. 1–6-bosqichlar tayyor (2026-12-30), navbatdagisi egasining tasdig'idan keyin. Loyiha papkasi: `C:\Users\group\Desktop\Test\padarka`.

## 1. Kelishilgan qarorlar

| Mavzu | Qaror |
|---|---|
| Brend | PADARKA UZ, "Sovg'alar olami", Toshkent ([Instagram](https://www.instagram.com/padarkachi_okaman/)) |
| Mahsulotlar | Gullar, atirlar, kosmetika. Egasining so'ziga ko'ra hammasi original |
| Katalog | Mahsulotlarni egasi admin paneldan kiritadi. Qurish paytida namunaviy ma'lumot ishlatiladi |
| Buyurtma | Savat orqali |
| To'lov | 1-versiyada do'konda, olib ketishda. Click/Payme keyin qo'shiladi |
| Yetkazish | Faqat do'kondan olib ketish |
| Telegram | Mini App do'kon va buyurtma xabarlari |
| Boshqaruv | Web admin panel |
| Til | Avval o'zbek (lotin), boshqa tillar oxirida |
| Dizayn | "Olam" ko'rinishi tasdiqlangan, qoidalari: [design/DIZAYN.md](design/DIZAYN.md) |
| To'plam yig'ish | Mijoz gul, atir, kosmetika va tabrikdan o'z qutisini yig'adi, to'plam oddiy savatga tushadi. Bitta buyurtmada bitta tabriknoma |
| Quti | Pullik, vaqtincha 45 000 so'm (egasi keyin aniqlaydi). Bazada oddiy mahsulot kabi turadi: narxi va qoldig'i bor, ro'yxatlarda ko'rinmaydi |
| Logotip | "Lenta bilan bog'langan oy", egasi topshirig'i bilan chizilgan: `design/logo/belgi.svg`. Almashtirish mumkin |
| Manzil | Do'kon egasi iltimosi bilan saytdan olib tashlangan |
| Domen va server | Domen yo'q. Ko'rsatish uchun vaqtinchalik Azure server bor |

## 2. Nima quriladi

**Sayt (mijoz)**
- Bosh sahifada to'plam yig'ish va narx bo'yicha tanlash 
- Bosh sahifa, kategoriyalar, qidiruv va filtr, mahsulot sahifasi
- Savat va buyurtma: ism, telefon, olib ketish sanasi va vaqti, izoh, tabriknoma matni
- Buyurtma holati sahifasi (maxfiy havola orqali)
- Ish vaqti va aloqa (sahifa pastida)

**Telegram bot va Mini App**
- Xuddi shu do'kon Telegram ichida ochiladi, mijoz Telegram hisobi orqali taniladi
- Mijozga: buyurtma qabul qilindi, tasdiqlandi, tayyor, bekor qilindi
- Adminlar guruhiga: yangi buyurtma xabari
- Saytdan buyurtma bergan mijoz ham havola orqali botga ulanib, xabar olishi mumkin

**Admin panel**
- Mahsulot: nom, tavsif, narx, chegirma, suratlar, variantlar (masalan, gul soni yoki hajm), qoldiq
- Kategoriyalar
- Buyurtmalar: yangi → tasdiqlandi → tayyor → olib ketildi / bekor qilindi
- Do'kon sozlamalari: ish vaqti, telefon

**1-versiyaga kirmaydi:** Click/Payme, kuryer, boshqa tillar, bonus dasturi, promokod.

## 3. Texnik yechim

- **Bitta loyiha:** Next.js + TypeScript. Sayt, Mini App, admin panel va API bir joyda, shuning uchun narx va qoldiq hamma joyda bir xil bo'ladi.
- **Baza:** PostgreSQL.
- **Bot:** grammY, webhook orqali, shu loyihaning ichida.
- **Server:** Docker bilan bitta VPS. Qurish davrida hammasi kompyuterda ishlaydi (bu yerda Docker ishlamagani uchun baza oddiy PostgreSQL 16 orqali), server faqat ishga tushirishda kerak.
- **To'lovga tayyorlik:** to'lov holati bazada boshidan alohida saqlanadi, Click/Payme qo'shilganda buyurtma tizimi qayta yozilmaydi.
- **Tilga tayyorlik:** interfeys matnlari boshidan alohida faylda turadi.

## 4. Bosqichlar

Har bosqich oxirida natija ko'rsatiladi. Keyingisi egasining tasdig'idan keyin boshlanadi.

| # | Bosqich | Tayyor bo'lish mezoni | Subagent (model, effort) |
|---|---|---|---|
| 1 | Poydevor: loyiha, baza sxemasi, namunaviy ma'lumot | Loyiha ishga tushadi, baza to'ladi | 1 ta: Opus, high |
| 2 | Asosiy mantiq: katalog, savat, buyurtma, qoldiq, admin kirishi | Testlar o'tadi, qoldiqdan ortiq sotib bo'lmaydi | 1 ta: Opus, high |
| 3 | **Dizayn: egasidan dizayn prompti va rasmi so'raladi**, brand system tuziladi | Ranglar, shriftlar va komponentlar tasdiqlangan | Orchestrator o'zi, komponentlar: Sonnet, medium |
| 4 | Sayt | Telefon va kompyuterda to'liq buyurtma beriladi | 1–2 ta: Sonnet, medium |
| 5 | Admin panel | Mahsulot qo'shiladi, buyurtma holati o'zgaradi | 1 ta: Sonnet, medium |
| 6 | Bot va Mini App | Telegram ichida buyurtma beriladi, xabarlar keladi | 1 ta: Opus, high |
| 7 | Tekshiruv: xavfsizlik, tezlik, xatolar | Jiddiy xato qolmagan | Xavfsizlik: Opus, high. Matn va mayda ishlar: Haiku, low |
| 8 | Ishga tushirish: server, domen, zaxira nusxa, haqiqiy mahsulotlar | Sayt va bot ochiq ishlaydi | 1 ta: Sonnet, high |
| 9 | Keyin: Click/Payme, rus va boshqa tillar | Alohida reja | Keyin belgilanadi |

8-bosqichda: sayt manzili `metadataBase` ga yoziladi (ulashilgan havoladagi surat uchun), namunaviy mahsulotlar va `public/namuna` olib tashlanadi.

## 5. Ish tartibi

- Asosiy sessiya orchestrator va reviewer: vazifani bo'ladi, subagentga aniq topshiriq beradi, natijani o'zi tekshiradi.
- Subagent ishi kod ko'rib chiqilib, testlar o'tgandan keyingina qabul qilinadi.
- Model va effort vazifa murakkabligiga qarab tanlanadi. Jadvaldagilar boshlang'ich taxmin.
- Ikki subagent bir vaqtda bitta faylga tegmaydi.

## 6. Egasidan kerak bo'ladi

| Nima | Qachon |
|---|---|
| Qutining haqiqiy narxi (hozir vaqtincha 45 000 so'm) | 5-bosqich |
| Logotip ma'qulmi yoki o'zgartiriladimi | Istalgan payt |
| Bot tokeni: @BotFather orqali o'zingiz olasiz va `.env` fayliga o'zingiz yozasiz, chatga yubormang | 6-bosqich |
| Buyurtma xabarlari boradigan Telegram guruh | 6-bosqich |
| Ish vaqti, telefon (admin paneldan) | 8-bosqich |
| Domen va VPS | 8-bosqich |
| Mahsulot suratlari (to'g'ridan olingan, fonsiz), nomlari, narxlari | 8-bosqich |
| Click/Payme shartnomasi | 9-bosqich |

## 7. E'tibor berish kerak

1. **"Originaliga 1:1 sifat" iborasi.** Odatda nusxa mahsulotni bildiradi va "hammasi original" degan gapga zid. Saytda ishlatilmaydi, Instagram bio'dan ham olib tashlash tavsiya etiladi. Nusxa mahsulotlar katalogga kiritilmaydi.
2. **Mijoz ma'lumotlari.** O'zbekiston qonunchiligida fuqarolarning shaxsiy ma'lumotlarini mamlakat ichidagi serverda saqlash talabi bor. Shu sababli O'zbekistondagi VPS tavsiya etiladi. Aniq talablar 8-bosqichdan oldin tekshiriladi.
3. **Onlayn to'lovsiz buyurtma.** Mijoz kelmay qolishi mumkin. Shuning uchun buyurtma operator telefon qilib tasdiqlagandan keyin tayyorlanadi.

## 8. Taxminlar (noto'g'ri bo'lsa ayting)

- Saytdagi nom: PADARKA UZ
- Narxlar so'mda
- Do'kon bitta, admin 1–3 kishi
- Mijoz ro'yxatdan o'tmasdan buyurtma bera oladi
