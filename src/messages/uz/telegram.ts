/** Text of the bot, its messages, and the Telegram parts of the site. */
export const telegram = {
  bot: {
    /** The button next to the message field, which opens the shop. */
    menuButton: "Do‘kon",
    startCommand: "Do‘konni ochish",
    openShop: "Do‘konni ochish",
    openOrder: "Buyurtmani ko‘rish",
    greeting:
      "Assalomu alaykum! Bu PADARKA UZ sovg‘alar do‘koni.\n\nTayyor sovg‘a tanlang yoki qutini o‘zingiz to‘ldiring. Buyurtmangiz holatini shu yerga yozib turamiz.",
    hint: "Men xabarlarga javob yoza olmayman. Sovg‘a tanlash va buyurtma berish uchun do‘konni oching.",
    chatId: "Bu guruhning ID raqami:",

    pickup: "Olib ketish",
    total: "Jami",
    payInShop: "to‘lov do‘konda",
    linked: "Bu buyurtma haqidagi xabarlar endi shu yerga keladi.",
    customer: {
      new: {
        title: (number: number) => `Buyurtma №\u00a0${number} qabul qilindi`,
        text: "Tasdiqlash uchun do‘kon sizga qo‘ng‘iroq qiladi.",
      },
      confirmed: {
        title: (number: number) => `Buyurtma №\u00a0${number} tasdiqlandi`,
        text: "Sovg‘angizni tayyorlayapmiz.",
      },
      ready: {
        title: (number: number) => `Buyurtma №\u00a0${number} tayyor`,
        text: "Sovg‘angiz sizni kutyapti.",
      },
      picked_up: {
        title: (number: number) => `Buyurtma №\u00a0${number} olib ketilgan`,
        text: "Xaridingiz uchun rahmat!",
      },
      cancelled: {
        title: (number: number) => `Buyurtma №\u00a0${number} bekor qilindi`,
        text: (phone: string | null) =>
          phone
            ? `Savolingiz bo‘lsa, do‘konga qo‘ng‘iroq qiling: ${phone}`
            : "Savolingiz bo‘lsa, do‘konga qo‘ng‘iroq qiling.",
      },
    },
    admin: {
      title: (number: number) => `Yangi buyurtma №\u00a0${number}`,
      customer: "Mijoz",
      phone: "Telefon",
      card: "Tabriknoma",
      note: "Izoh",
      more: (count: number) =>
        `• yana ${count} xil mahsulot, to‘liq ro‘yxat admin panelda`,
      open: "Admin panelda ochish",
    },
  },

  home: {
    title: "Telegram’da ham buyurtma bering",
    text: "Shu do‘kon botda ham bor. Sovg‘angiz tayyor bo‘lsa, xabar o‘sha yerga keladi.",
    open: "Botni ochish",
  },

  order: {
    connect: "Telegram’da xabar olish",
    connected: "Bu buyurtma haqidagi xabarlar Telegram’ga keladi.",
  },

  /** The read-only block of the settings page. */
  admin: {
    title: "Telegram",
    bot: "Bot",
    group: "Buyurtmalar guruhi",
    failed: "Oxirgi 7 kunda yetib bormagan xabarlar",
    off: "O‘chiq. Yoqish uchun serverdagi .env fayliga TELEGRAM_BOT_TOKEN yozing va saytni qayta ishga tushiring.",
    working: (username: string) => `Ishlayapti: @${username}`,
    noAppUrl:
      "Bot mijozlarga javob bermaydi: .env fayliga APP_URL (sayt manzili) yozilmagan.",
    badToken: "Telegram tokenni qabul qilmadi. .env faylidagi TELEGRAM_BOT_TOKEN ni tekshiring.",
    unreachable: "Telegram hozir javob bermayapti. Bog‘lanish o‘zi qayta uriniladi.",
    setupFailed: "Botni sozlab bo‘lmadi. Server jurnalini tekshiring.",
    groupOff:
      "Ulanmagan. Botni guruhga qo‘shing, guruhda /id deb yozing va chiqqan raqamni .env fayliga TELEGRAM_ADMIN_CHAT_ID qilib yozing.",
    groupOn: "Ulangan",
    groupMissing:
      "Bot bu guruhda emas yoki guruh raqami noto‘g‘ri. Botni guruhga qo‘shib, /id orqali raqamni tekshiring.",
    groupMoved: (id: number) =>
      `Guruh raqami o‘zgargan. Xabarlar kelyapti, lekin .env faylida TELEGRAM_ADMIN_CHAT_ID ni ${id} ga almashtiring.`,
    groupUnknown: "Hozir tekshirib bo‘lmadi.",
    noFailures: "Yo‘q",
    toCustomers: "Mijozga",
    toAdmins: "Guruhga",
    failure: (who: string, count: number, reason: string) =>
      `${who}: ${count} ta, ${reason}`,
    reasons: {
      customerBlocked: "mijoz botni to‘xtatgan yoki hali ochmagan",
      groupBlocked: "bot guruhdan chiqarilgan yoki yozishga ruxsati yo‘q",
      chat_not_found: "bunday chat topilmadi",
      rejected: "Telegram xabarni qabul qilmadi",
      bad_token: "bot tokeni noto‘g‘ri",
      rate_limited: "Telegram xabarlar sonini chekladi",
      unreachable: "Telegram javob bermadi",
      expired: "xabar vaqtida yuborilmay, eskirib qoldi",
    },
  },
};
