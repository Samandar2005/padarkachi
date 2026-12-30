#!/usr/bin/env bash
# On the demo server: asks for the Telegram settings and the card that customers
# pay to, writes them into .env and restarts the site. What is typed for the
# token is not shown and not logged.
#
#   sudo bash /opt/padarka/scripts/server-telegram.sh
#
# An empty answer keeps what is there.
set -euo pipefail
ENV_FILE=/opt/padarka/.env

save() { # name, value
  local rest
  rest=$(mktemp -p "$(dirname "$ENV_FILE")" .env.XXXXXX)
  grep -v "^$1=" "$ENV_FILE" >"$rest" || true
  # A last line without its line break would swallow the new one.
  [ -z "$(tail -c1 "$rest")" ] || echo >>"$rest"
  printf '%s=%s\n' "$1" "$2" >>"$rest"
  chown padarka:padarka "$rest"
  chmod 600 "$rest"
  mv "$rest" "$ENV_FILE"
}

read -rsp "Bot tokeni (yozganingiz ko'rinmaydi, o'zgartirmaslik uchun Enter): " token
echo
if [ -n "$token" ]; then
  [[ $token =~ ^[0-9]{5,20}:[A-Za-z0-9_-]{30,100}$ ]] || { echo "Bu token emas. Hech narsa o'zgarmadi."; exit 1; }
  save TELEGRAM_BOT_TOKEN "$token"
fi
unset token

read -rp "Guruh raqami, masalan -1001234567890 (hozircha yo'q bo'lsa Enter): " group
if [ -n "$group" ]; then
  [[ $group =~ ^-?[1-9][0-9]{0,15}$ ]] || { echo "Guruh raqami noto'g'ri, u saqlanmadi."; exit 1; }
  save TELEGRAM_ADMIN_CHAT_ID "$group"
fi

read -rp "To'lov kartasi raqami, 16 raqam (o'zgartirmaslik uchun Enter): " card
card=${card//[[:space:]]/}
if [ -n "$card" ]; then
  [[ $card =~ ^[0-9]{16}$ ]] || { echo "Karta raqami 16 ta raqam bo'lishi kerak, u saqlanmadi."; exit 1; }
  save PAYMENT_CARD_NUMBER "$card"
fi

read -rp "Karta egasi, kartada yozilganidek, masalan ALI VALIYEV (o'zgartirmaslik uchun Enter): " holder
if [ -n "$holder" ]; then
  # Nothing that means something in .env, such as quotes, # or $.
  [[ $holder =~ ^[A-Za-z][A-Za-z\ .-]{1,59}$ ]] || { echo "Ism faqat lotin harflari bilan yozilsin, u saqlanmadi."; exit 1; }
  save PAYMENT_CARD_HOLDER "$holder"
fi
unset card holder

systemctl restart padarka
for _ in $(seq 20); do
  curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1 && { echo "Saqlandi, sayt qayta ishga tushdi. Natijani admin paneldagi Sozlamalar sahifasida ko'ring."; exit 0; }
  sleep 1
done
echo "Sayt javob bermayapti. Jurnal: journalctl -u padarka -n 50"
exit 1
