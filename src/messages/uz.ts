import { admin } from "./uz/admin";
import { cart } from "./uz/cart";
import { catalog } from "./uz/catalog";
import { home } from "./uz/home";
import { telegram } from "./uz/telegram";

/** All interface text, in Uzbek (Latin). A new language is a file of this shape. */
export const uz = {
  meta: {
    title: "PADARKA UZ",
    description: "Sovg‘alar olami",
  },
  common: {
    loading: "Yuklanmoqda...",
    price: (amount: string) => `${amount}\u00a0so‘m`,
    priceFrom: (amount: string) => `${amount}\u00a0so‘mdan`,
    notFoundTitle: "Bu sahifa topilmadi",
    notFoundText: "Havola eskirgan yoki noto‘g‘ri yozilgan bo‘lishi mumkin.",
    toHome: "Bosh sahifaga",
    failedTitle: "Sahifa ochilmadi",
    failedText: "Internetni tekshirib, qayta urinib ko‘ring.",
    retry: "Qayta urinish",
  },
  nav: {
    main: "Asosiy menyu",
    skip: "Asosiy qismga o‘tish",
    home: "PADARKA UZ, bosh sahifa",
    builder: "To‘plam yig‘ish",
    catalog: "Katalog",
    search: "Qidirish",
    menu: "Menyu",
    close: "Yopish",
    cart: (count: number) =>
      count === 0 ? "Savat, bo‘sh" : `Savat, ${count} ta mahsulot`,
  },
  shop: {
    hours: "Ish vaqti",
    contact: "Aloqa",
    unknown: "Tez orada yoziladi",
    everyDay: "Har kuni",
    closed: "Dam olish kuni",
    weekdaysShort: ["Du", "Se", "Chor", "Pay", "Ju", "Sha", "Yak"],
    weekdays: [
      "dushanba",
      "seshanba",
      "chorshanba",
      "payshanba",
      "juma",
      "shanba",
      "yakshanba",
    ],
    months: [
      "yanvar",
      "fevral",
      "mart",
      "aprel",
      "may",
      "iyun",
      "iyul",
      "avgust",
      "sentabr",
      "oktabr",
      "noyabr",
      "dekabr",
    ],
  },
  product: {
    outOfStock: "Sotuvda yo‘q",
    toCart: "Savatga",
    choose: "Tanlash",
    inCart: "Savatda ✓",
    toCartLabel: (name: string) => `${name}: savatga solish`,
    inCartLabel: (name: string) => `${name} savatda, savatni ochish`,
    chooseLabel: (name: string) => `${name}: turini tanlash`,
    added: (name: string) => `${name} savatga tushdi`,
    cartFull: "Savat to‘ldi. Avval bu buyurtmani rasmiylashtiring.",
    discount: (percent: number) => `−${percent}%`,
    oldPrice: "Oldingi narxi",
  },
  home,
  catalog,
  cart,
  admin,
  telegram,
  /** Keyed by the error code that the API returns. */
  errors: {
    // Any request
    forbidden_origin: "So‘rov boshqa saytdan yuborilgan.",
    unsupported_media_type: "So‘rov JSON ko‘rinishida bo‘lishi kerak.",
    payload_too_large: "So‘rov hajmi juda katta.",
    invalid_json: "So‘rovni o‘qib bo‘lmadi.",
    invalid_input: "Ma’lumotlar to‘liq emas yoki noto‘g‘ri kiritilgan.",
    rate_limited: "Urinishlar juda ko‘p. Birozdan keyin qayta urinib ko‘ring.",
    internal_error: "Xatolik yuz berdi. Birozdan keyin qayta urinib ko‘ring.",
    // Orders
    order_not_found: "Buyurtma topilmadi.",
    items_unavailable:
      "Savatdagi ba’zi mahsulotlar tugagan yoki yetarli emas. Savatni tekshiring.",
    total_changed: "Narxlar o‘zgardi. Yangi summani tekshirib, tasdiqlang.",
    idempotency_key_reused:
      "Bu buyurtma avval boshqa ma’lumot bilan yuborilgan. Sahifani yangilang.",
    too_many_new_orders:
      "Bu raqamda to‘lovi tasdiqlanmagan buyurtmalar ko‘p. Avval ularning to‘lovini yakunlang.",
    telegram_login_failed:
      "Telegram sizni tasdiqlamadi. Do‘konni yopib, botdan qayta oching: savatingiz joyida qoladi.",
    pickup_too_soon: "Yetkazish vaqti kamida 2 soatdan keyin bo‘lishi kerak.",
    pickup_too_late: "Yetkazish vaqti ko‘pi bilan 30 kun ichida bo‘lishi kerak.",
    shop_closed: "Tanlangan vaqtda do‘kon yopiq. Boshqa vaqtni tanlang.",
    invalid_cancel_reason: "Bekor qilish sababini yozing (300 belgigacha).",
    invalid_transition: "Buyurtmani bu holatga o‘tkazib bo‘lmaydi.",
    // Payments
    payment_required:
      "Yangi buyurtma faqat to‘lovi tasdiqlangach tayyorlanadi. Avval to‘lovni tasdiqlang.",
    invalid_reject_reason: "Rad etish sababini yozing (300 belgigacha).",
    payment_already_decided:
      "Bu to‘lov haqida qaror qabul qilib bo‘lingan. Sahifani yangilang.",
    receipt_changed: "Mijoz yangi chek yubordi. Sahifani yangilab, shunisini tekshiring.",
    receipt_not_found: "Chek topilmadi.",
    receipt_unavailable:
      "Chekni Telegram’dan olib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.",
    // Admin panel
    product_not_found: "Mahsulot topilmadi. Ro‘yxatni yangilang.",
    product_changed:
      "Mahsulot boshqa joyda o‘zgartirilgan. Sahifani yangilab, qayta kiriting.",
    stock_changed:
      "Siz tahrirlayotganda qoldiq o‘zgardi. Yangi sonni tekshirib, qayta saqlang.",
    product_has_orders:
      "Bu mahsulotga buyurtma berilgan, uni o‘chirib bo‘lmaydi. O‘rniga saytdan yashiring.",
    gift_box_required:
      "Sovg‘a qutisi to‘plam yig‘ish uchun kerak, uni o‘chirib bo‘lmaydi. O‘rniga saytdan yashiring.",
    image_too_large: "Surat juda katta. 20 MB dan kichik suratni tanlang.",
    image_not_supported:
      "Bu faylni surat sifatida o‘qib bo‘lmadi. JPG, PNG yoki WebP suratni tanlang.",
    image_not_found: "Surat topilmadi.",
    category_not_found: "Toifa topilmadi. Ro‘yxatni yangilang.",
    categories_changed:
      "Toifalar ro‘yxati o‘zgargan. Sahifani yangilab, qayta tartiblang.",
    category_not_empty:
      "Bu toifada mahsulot bor. Avval ularni boshqa toifaga o‘tkazing.",
    // Admin login
    invalid_credentials: "Login yoki parol noto‘g‘ri.",
    unauthorized: "Avval tizimga kiring.",
    telegram_off: "Telegram bot hozir ishlamayapti. Birozdan keyin urinib ko‘ring.",
    not_an_admin:
      "Bu Telegram hisobi hech bir adminga ulanmagan. Uni admin paneldagi Sozlamalar sahifasida ulang.",
  },
};

export type Messages = typeof uz;
