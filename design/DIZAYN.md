# "Olam" dizayn tizimi

Egasi 2026-12-30 da bosh sahifa ko'rinishini tasdiqlagan. Sahifa quradigan har kim (odam yoki subagent) shu faylga amal qiladi.

| Fayl | Nima |
|---|---|
| [`olam.html`](olam.html) | Tasdiqlangan bosh sahifa, bosib ko'riladi. Joylashuv va to'plam yig'ish shundan olinadi |
| [`dizayn-tizimi.html`](dizayn-tizimi.html) | Hamma qismlar va ularning holatlari |
| [`../src/styles/tokens.css`](../src/styles/tokens.css) | Rang, shrift, o'lcham qiymatlari |
| [`../src/styles/ui.css`](../src/styles/ui.css) | Tayyor qismlar |
| [`logo/belgi.svg`](logo/belgi.svg) | Logotip belgisi. Almashtirgach: `node design/maket/suratlar.mjs` |
| [`../src/styles/shop.css`](../src/styles/shop.css) | Sayt ramkasi: yuqori menyu, pastki qism, kartochkalar to'ri |
| `maket/` | Maketlar manbasi. O'zgartirgach: `node design/maket/yigish.mjs` yoki `node design/maket/yigish.mjs tizim` |

`1-urinish/` va `A-`, `B-`, `C-` rasmlar tanlanmagan yoki eski variantlar, ulardan foydalanilmaydi.

## Asosiy qoidalar

1. **Avval tayyor qismni oling.** `ui.css` da bori qaytadan yozilmaydi. Yangi qism kerak bo'lsa, u `ui.css` ga va ko'rgazma sahifasiga birga qo'shiladi.
2. **Rang faqat ma'nosi bilan yoziladi:** `var(--bg)`, `var(--text)`, `var(--action)`. Qismlar ichida `#...` kodi ham, `--powder` kabi palitra nomi ham yozilmaydi, aks holda ular boshqa fonda buziladi. Istisno: manzara ustidagi `.spot`, oy va tabriknoma.
3. **Uch fon bor**, `data-surface` bilan almashadi: `night` (sayt va Mini App), `blush` (sahifada ko'pi bilan bitta tushuntiruvchi bo'lim), `paper` (admin panel).
4. **Bir ekranda bitta to'ldirilgan tugma.** Qolganlari `.btn-line` yoki `.btn-quiet`. Mahsulot kartochkasidagi tugma doim `.btn-line`.
5. **Holat hech qachon faqat rang bilan bildirilmaydi:** yonida so'z turadi.
6. **Katta harakat bitta:** narsa qutiga tushadi (`drop`). Sahifa ochilganda yoki aylantirilganda qismlar o'z-o'zidan "uchib" chiqmaydi.
7. **Bosiladigan joy kamida 48 px**, matn kamida 14 px, odatda 17 px.

## Shrift

- `Forum`: sarlavha va katta summa, 26 px dan katta. Tugma, maydon va jadvalda ishlatilmaydi.
- `Onest`: qolgan hammasi. 400 matn, 500 nom va tugma, 600 narx.
- `Marck Script`: faqat tabrik kartochkasi (`.greeting`).
- Rus tili uchun uchala shriftda ham kirill bor. O'zbek kirilli kerak bo'lsa, қ, ғ, ҳ harflari 9-bosqichda alohida tekshiriladi.

## Qismlar

| Nima | Klass |
|---|---|
| Sahifa ramkasi, bo'lim | `.page`, `.section` |
| Sarlavhalar, summa | `.hero-title`, `.title`, `.heading`, `.sum` |
| Tugma | `.btn` va `.btn-line`, `.btn-quiet`, `.btn-danger`, `.btn-small`, `.btn-wide`. Band: `aria-busy="true"`, tanlangan: `aria-pressed="true"` |
| Belgili tugma, son | `.icon-btn` (`aria-label` shart), `.icon`, `.count` |
| Manzaradagi ishora | `.spot` |
| Mahsulot kartochkasi | `.moon`, chegirma `.moon-tag`, tugagan `.is-out` |
| To'plam yig'ish | `.panel`, `.tabs` (to'lgan bo'lim `.has`), `.pick` |
| Tanlov gapi | `.say` ichida `select` |
| Forma | `.field`, `.input`, `.help`, `.error`, `.choice`, `.check`, `.qty` |
| Savat | `.cart-line`, `.total` |
| Buyurtma holati | `.status` va `.status-new`, `-confirmed`, `-on_the_way`, `-delivered`, `-cancelled` (bazadagi nomlar bilan bir xil), mijozga yo'l: `.path` |
| Xabarlar | `.toast`, `.note` (`-good`, `-bad`), `.empty`, `.wait`, `.dialog` |
| Admin jadvali | `.table-wrap`, `.table`, `.num` |

`.is-hover` va `.is-focus` faqat ko'rgazma uchun, saytda yozilmaydi.

## Formalar

- Nomi (`label`) doim maydon tepasida, placeholder uning o'rnini bosmaydi.
- Xato: maydonda `aria-invalid="true"` va `aria-describedby`, tagida `.error`. Matn nima qilish kerakligini aytadi.
- Xato bo'lganda kiritilgan ma'lumot o'chmaydi.

## Matn

- "Siz" deb, qisqa. Tugma nima bo'lishini aytadi: "Savatga solish", "Buyurtma berish".
- Narx: `350 000 so'm`, qismlari orasida uzilmas bo'shliq (`formatPrice`).
- Ekranda o'zbek apostrofi: o‘, g‘ uchun ‘ (U+2018), qolgan joyda ’ (U+2019).
- Interfeys matnlari `src/messages` da turadi.
- "Originaliga 1:1 sifat" iborasi ishlatilmaydi.

## Suratlar

- To'g'ridan, ko'z balandligida olinadi, chunki quti ham to'g'ridan ko'rinadi. Qiyshiq turgan mahsulot qutiga "tushmaydi".
- Foni olib tashlangan PNG yoki WebP, 4:5 nisbat, kamida 1000 px balandlik, chetida ozgina joy, yorug'lik chapdan va tepadan.
- Maketdagi suratlar sun'iy intellekt chizgan namunalar. Sotuvdagi mahsulot surati o'rnida ishlatilmaydi.

## Telefon

- 760 px dan tor ekranda to'plam yig'ishda panel qutining pastini yopib turadi: mijoz narsa tushganini va ro'yxatni bir ekranda ko'rishi kerak.
- Tayyor qismlar 360 px kenglikkacha tekshirilgan.
