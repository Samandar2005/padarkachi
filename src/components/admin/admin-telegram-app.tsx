"use client";

import { TelegramApp } from "@/components/telegram/telegram-app";
import { askToLeave } from "./unsaved";

/** The panel as a Mini App of its own. */
export function AdminTelegramApp() {
  return (
    <TelegramApp
      home="/admin/tolovlar"
      alone="/admin/telegram"
      surface="paper"
      leave={askToLeave}
    />
  );
}
