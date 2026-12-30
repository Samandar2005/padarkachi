/** Text of the bot, its messages, and the Telegram parts of the site. */
export const telegram = {
  bot: {
    /** The button next to the message field: the shop, or the panel. */
    menuButton: "Do‘kon",
    adminMenuButton: "Boshqaruv",
    /** Shown before the first message and on the bot's page. */
    description:
      "🌙 PADARKA UZ: gullar, atirlar, kosmetika, shokolad va import sovg‘alar.\n\nTayyor sovg‘ani tanlang yoki qutini o‘zingiz to‘ldiring, kuryer yetkazib beradi. Buyurtma, to‘lov cheki va xabarlar shu yerda.\n\nBoshlash uchun START tugmasini bosing 👇",
    shortDescription:
      "Sovg‘alar do‘koni: gullar, atirlar, kosmetika. Buyurtma va kuryer bilan yetkazish shu yerda 🎁",
    commands: {
      start: "Do‘konni ochish",
      adminStart: "Boshqaruv panelini ochish",
      payments: "Tekshirilishi kerak bo‘lgan cheklar",
    },
    openShop: "🎁 Do‘konni ochish",
    openOrder: "Buyurtmani ko‘rish",
    copyCard: "📋 Karta raqamidan nusxa olish",
    greeting:
      "<b>Assalomu alaykum!</b> 🌙\nBu PADARKA UZ sovg‘alar do‘koni.\n\n🎁 Tayyor sovg‘a tanlang yoki qutini o‘zingiz to‘ldiring\n💌 Tabrik so‘zlarini yozib qo‘shamiz\n🚚 Kuryer aytgan vaqtingizda yetkazadi\n\nBuyurtmangiz qayergacha yetgani haqida shu yerga yozib turamiz.",
    hint: "Men yozilgan xabarlarga javob bera olmayman 🙂\n\n🎁 Sovg‘a tanlash uchun do‘konni oching.\n🧾 To‘lov chekini rasm yoki PDF qilib shu yerga yuboring.",

    order: (number: number) => `№\u00a0${number}`,
    at: (day: string, time: string) => `${day}, soat ${time}`,
    until: (date: string, time: string) => `${date}, soat ${time} gacha`,
    delivery: "Yetkazish",
    deliveryByPhone: "Yetkazish narxini telefonda kelishamiz, u kuryerga to‘lanadi.",
    deliveryFree: "Yetkazish bepul.",
    deliveryIncluded: (price: string) => `Yetkazish ${price}, summaga qo‘shilgan.`,
    total: "Jami",
    linked: "Bu buyurtma haqidagi xabarlar endi shu yerga keladi.",

    /** How to pay, in the first message and after a refused receipt. */
    pay: {
      sum: "To‘lov summasi",
      card: "Karta",
      holder: "Karta egasi",
      before: "To‘lash muddati",
      then: "Pulni o‘tkazgach, <b>chekni shu yerga yuboring</b>: rasm yoki PDF.",
      byPhone: (phone: string | null) =>
        phone
          ? `To‘lovni kelishish uchun do‘kon sizga qo‘ng‘iroq qiladi. Do‘kon telefoni: ${phone}`
          : "To‘lovni kelishish uchun do‘kon sizga qo‘ng‘iroq qiladi.",
    },
    customer: {
      pending: {
        title: (order: string) => `Buyurtma ${order} qabul qilindi`,
        text: "Rahmat! To‘lov kelgach, sovg‘angizni tayyorlashni boshlaymiz.",
      },
      waiting: {
        title: (order: string) => `Buyurtma ${order}: chek tekshirilmoqda`,
        text: "Tekshirib bo‘lishimiz bilan shu yerga yozamiz.",
      },
      rejected: {
        title: (order: string) => `Buyurtma ${order}: chek qabul qilinmadi`,
        reason: "Sabab",
        text: "Buyurtmangiz joyida turibdi. To‘lovni tekshirib, chekni qayta yuboring.",
      },
      confirmed: {
        title: (order: string) => `Buyurtma ${order}: to‘lov tasdiqlandi`,
        text: "Rahmat! Sovg‘angizni tayyorlayapmiz 💝",
      },
      on_the_way: {
        title: (order: string) => `Buyurtma ${order}: kuryer yo‘lda`,
        text: "Sovg‘angiz yo‘lga chiqdi. Kuryer yetib borishdan oldin qo‘ng‘iroq qilishi mumkin, telefoningiz yoniq tursin.",
      },
      delivered: {
        title: (order: string) => `Buyurtma ${order} yetkazildi`,
        text: "Sovg‘angiz quvonch olib kelgan bo‘lsin! Bizni tanlaganingiz uchun rahmat 🌸",
      },
      cancelled: {
        title: (order: string) => `Buyurtma ${order} bekor qilindi`,
        refund: "To‘lagan pulingizni do‘kon qaytaradi.",
        refunded: "To‘lagan pulingiz qaytarilgan.",
        text: (phone: string | null) =>
          phone
            ? `Savolingiz bo‘lsa, do‘konga qo‘ng‘iroq qiling: ${phone}`
            : "Savolingiz bo‘lsa, do‘konga qo‘ng‘iroq qiling.",
      },
      unpaid: {
        text: "To‘lov vaqtida kelmagani uchun buyurtma yopildi. Xohlasangiz, uni do‘konda qaytadan berishingiz mumkin.",
        paid: (phone: string | null) =>
          phone
            ? `Pul o‘tkazgan bo‘lsangiz, do‘konga qo‘ng‘iroq qiling: ${phone}`
            : "Pul o‘tkazgan bo‘lsangiz, do‘konga qo‘ng‘iroq qiling.",
      },
    },
    /** The cancel reason that the panel shows for it. */
    unpaidReason: "To‘lov vaqtida kelmadi",

    receipt: {
      taken: (order: string) =>
        `🧾 <b>Chek qabul qilindi</b>\nBuyurtma ${order}. Tekshirib bo‘lishimiz bilan shu yerga yozamiz.`,
      album: "Bir nechta fayl yuborgan bo‘lsangiz, faqat bittasi olindi.",
      whichOrder: "Bu chek qaysi buyurtma uchun? 👇",
      choice: (order: string, total: string) => `${order} · ${total}`,
      again: "📎 Chekni qayta yuborish",
      sendAgain: (order: string) =>
        `Buyurtma ${order} uchun yangi chekni shu yerga yuboring: rasm yoki PDF 📎`,
      placeholder: "Chekni biriktiring 📎",
      notNeeded: "Bu buyurtma uchun chek kerak emas.",
      noOrder: (phone: string | null) =>
        `Hozir to‘lov kutayotgan buyurtmangiz topilmadi 🙏\n\nBuyurtmani saytdan bergan bo‘lsangiz, uning sahifasidagi «Chekni botga yuborish» tugmasi orqali kiring. ${
          phone
            ? `Pul o‘tkazgan bo‘lsangiz, do‘konga qo‘ng‘iroq qiling: ${phone}`
            : "Pul o‘tkazgan bo‘lsangiz, do‘konga qo‘ng‘iroq qiling."
        }`,
      badFile: "Bu faylni chek sifatida ololmayman. Chekni rasm yoki PDF qilib yuboring, 20 MB gacha.",
      fileLost: "Faylni topa olmadim. Chekni yana bir marta yuboring.",
      tooMany: "Juda ko‘p chek yubordingiz. Bir soatdan keyin yana urinib ko‘ring yoki do‘konga qo‘ng‘iroq qiling.",
    },

    location: {
      ask: "📍 <b>Joylashuvni ham yuborasizmi?</b>\nHozir sovg‘a yetkaziladigan joyda bo‘lsangiz, pastdagi tugmani bosing: kuryer sizni oson topadi. Bu ixtiyoriy, yozgan manzilingiz bizda bor.",
      button: "📍 Joylashuvimni yuborish",
      taken: (order: string) =>
        `📍 <b>Joylashuv qabul qilindi</b>\nBuyurtma ${order}. Rahmat, kuryer sizni oson topadi!`,
      whichOrder: "Bu joylashuv qaysi buyurtma uchun? 👇",
      skipped:
        "Mayli, yozgan manzilingizga yetkazamiz 👍\n\nJoylashuvni keyinroq ham 📎 orqali yuborishingiz mumkin.",
      notNeeded: "Bu buyurtma uchun joylashuv endi kerak emas.",
      noOrder:
        "Hozir yetkazilishi kerak bo‘lgan buyurtmangiz topilmadi 🙏\n\nBuyurtmani saytdan bergan bo‘lsangiz, avval uning sahifasidagi Telegram tugmasi orqali kiring.",
      lost: "Joylashuvni topa olmadim. Uni yana bir marta yuboring.",
      tooMany: "Joylashuvni juda ko‘p yubordingiz. Bir soatdan keyin yana urinib ko‘ring.",
    },

    admin: {
      newOrder: (order: string) => `Yangi buyurtma ${order}`,
      receipt: "Chekni tekshirish kerak",
      orderLine: (order: string) => `Buyurtma ${order}`,
      alsoSentFor: (orders: string) =>
        `Aynan shu chek ${orders} buyurtma uchun ham yuborilgan!`,
      fileRefused: "Chek faylini bu yerda ko‘rsatib bo‘lmadi, uni panelda oching.",
      card: "Tabriknoma",
      note: "Izoh",
      more: (count: number) =>
        `• yana ${count} xil mahsulot, to‘liq ro‘yxat admin panelda`,
      /** Passed on to the shops, so nothing in it is about us or the price. */
      paid: {
        title: "Pul to‘landi, jo‘natish kerak",
        map: "Xaritada ochish",
        cancelled: "Buyurtma bekor qilindi, jo‘natmang",
        onTheWay: "🚕 Kuryerga berildi",
        delivered: "🎁 Yetkazildi",
        /** Answers to these buttons. */
        done: {
          on_the_way: "Kuryerga berildi 🚕",
          delivered: "Yetkazildi 🎁",
        },
        already: {
          new: "Bu buyurtmaning to‘lovi hali tasdiqlanmagan.",
          confirmed: "Avval buyurtmani kuryerga bering.",
          on_the_way: "Bu buyurtma allaqachon kuryerga berilgan.",
          delivered: "Bu buyurtma allaqachon yetkazilgan.",
          cancelled: "Bu buyurtma bekor qilingan, jo‘natmang.",
        },
      },
      open: "Admin panelda ochish",
      openPanel: "🗂 Boshqaruv panelini ochish",
      openShop: "Do‘konni ochish",
      approve: "✅ Tasdiqlash",
      reject: "❌ Rad etish",
      back: "← Orqaga",
      /** Buttons; the customer gets the same words. */
      reasons: ["Summa mos emas", "Chek o‘qilmaydi", "Pul tushmagan"],
      otherReason: "✏️ Boshqa sabab",
      askReason: (order: string) =>
        `buyurtma ${order}: chek nega rad etilishini <b>shu xabarga javob qilib</b> yozing. Mijoz ham shu matnni o‘qiydi.`,
      reasonPlaceholder: "Rad etish sababi",
      badReason: "Sabab 1 tadan 300 tagacha belgi bo‘lsin. O‘sha xabarga yana javob yozing.",

      approved: "Tasdiqlandi",
      rejected: "Rad etildi",
      reason: "Sabab",
      replaced: "Mijoz yangi chek yubordi, bunisi endi kerak emas",
      orderCancelled: "Buyurtma bekor qilindi",
      refunded: "Pul qaytarilgan",
      /** Answers to a button. */
      done: { approved: "Tasdiqlandi ✅", rejected: "Rad etildi, mijozga yozdik" },
      already: (result: string) => `Avval hal qilingan. ${result}`,
      gone: "Bu tugma eskirgan. /tolovlar deb yozing.",
      strangers: "Bu tugmalar faqat do‘kon adminlari uchun.",
      failed: "Xatolik yuz berdi. Birozdan keyin yana bosing.",

      nothingWaits: "Tekshirilmagan chek yo‘q 👌",
      moreWait: (count: number) =>
        `Yana ${count} ta chek kutyapti. Bularni hal qilgach, yana /tolovlar deb yozing.`,
      greeting: (name: string) => `<b>Assalomu alaykum, ${name}!</b>`,
      waiting: (count: number) =>
        count === 0
          ? "Hozir tekshirilmagan chek yo‘q 👌"
          : `🧾 ${count} ta chek tekshirilishini kutyapti: /tolovlar`,
      connected: (name: string) =>
        `✅ <b>Telegram ulandi, ${name}</b>\n\nYangi buyurtma va cheklar haqida shu yerga yozaman. Chekni shu yerning o‘zida yoki panelda tasdiqlaysiz.\n\nPul to‘langach, do‘konlarga uzatish uchun tayyor xabar ham keladi.`,
      badLink:
        "Bu havola eskirgan yoki ishlatib bo‘lingan. Admin paneldagi Sozlamalar sahifasidan yangisini oling.",
    },
    /** In the panel, for receipts that nobody has decided on. */
    receiptReplaced: "Mijoz yangi chek yubordi",
    receiptOrderCancelled: "Buyurtma bekor qilindi",
  },

  home: {
    title: "Telegram’da ham buyurtma bering",
    text: "Shu do‘kon botda ham bor. Sovg‘angiz yo‘lga chiqsa, xabar o‘sha yerga keladi.",
    open: "Botni ochish",
  },

  order: {
    connect: "Telegram’da xabar olish",
    connected: "Bu buyurtma haqidagi xabarlar Telegram’ga keladi.",
  },

  /** The panel as the admin's own Mini App. */
  panel: {
    title: "Boshqaruv",
    checking: "Telegram orqali kirilmoqda...",
    refusedTitle: "Bu bo‘lim do‘kon xodimlari uchun",
    toShop: "Do‘konni ochish",
    failedTitle: "Kirib bo‘lmadi",
    expired: "Kirish muddati tugagan. Bu oynani yopib, panelni botdan qayta oching.",
    noCookie:
      "Bu brauzer panelga kirishni eslab qola olmadi. Panelni telefondagi yoki kompyuterdagi Telegram ilovasida oching.",
    outsideTitle: "Bu sahifa Telegram ichida ochiladi",
    outsideText: "Brauzerda login va parol bilan kirasiz.",
    toLogin: "Login bilan kirish",
    signIn: "Qayta kirish",
    signedIn: "Kirdingiz. Endi yana urinib ko‘ring.",
  },

  /** An admin's own account on the settings page. */
  mine: {
    title: "Mening Telegramim",
    about:
      "Telegram’ni ulasangiz, yangi cheklar haqida bot sizga yozadi va bu panel Telegram ichida ham ochiladi.",
    off: "Ulanmagan",
    on: (username: string | null) =>
      username ? `Ulangan: @${username}` : "Ulangan",
    connect: "Telegram’ni ulash",
    connecting: "Havola tayyorlanmoqda...",
    linkTitle: "Endi botda START tugmasini bosing",
    linkText: "Havola bir marta va 10 daqiqa ishlaydi. Bot ochilmagan bo‘lsa, shu tugmani bosing.",
    open: "Botni ochish",
    again: "Yangi havola olish",
    disconnect: "Uzish",
    disconnectTitle: "Telegram uzilsinmi?",
    disconnectText: "Bot sizga cheklar haqida yozmaydi va panel Telegram ichida ochilmaydi. Keyin qayta ulashingiz mumkin.",
    disconnected: "Telegram uzildi",
  },

  /** The read-only block of the settings page. */
  admin: {
    title: "Telegram",
    bot: "Bot",
    failed: "Oxirgi 7 kunda yetib bormagan xabarlar",
    off: "O‘chiq. Yoqish uchun serverdagi .env fayliga TELEGRAM_BOT_TOKEN yozing va saytni qayta ishga tushiring.",
    working: (username: string) => `Ishlayapti: @${username}`,
    noAppUrl:
      "Bot mijozlarga javob bermaydi: .env fayliga APP_URL (sayt manzili) yozilmagan.",
    badToken: "Telegram tokenni qabul qilmadi. .env faylidagi TELEGRAM_BOT_TOKEN ni tekshiring.",
    unreachable: "Telegram hozir javob bermayapti. Bog‘lanish o‘zi qayta uriniladi.",
    setupFailed: "Botni sozlab bo‘lmadi. Server jurnalini tekshiring.",
    noFailures: "Yo‘q",
    toCustomers: "Mijozga",
    toAdmins: "Adminlarga",
    failure: (who: string, count: number, reason: string) =>
      `${who}: ${count} ta, ${reason}`,
    reasons: {
      customerBlocked: "mijoz botni to‘xtatgan yoki hali ochmagan",
      adminBlocked: "admin botni to‘xtatgan yoki hali ochmagan",
      chat_not_found: "bunday chat topilmadi",
      rejected: "Telegram xabarni qabul qilmadi",
      bad_token: "bot tokeni noto‘g‘ri",
      rate_limited: "Telegram xabarlar sonini chekladi",
      unreachable: "Telegram javob bermadi",
      expired: "xabar vaqtida yuborilmay, eskirib qoldi",
    },
  },
};
