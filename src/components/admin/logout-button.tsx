"use client";

import { useState } from "react";
import { showToast } from "@/components/shop/toaster";
import { messages } from "@/messages";
import { callApi } from "./api";
import { confirmLeave } from "./unsaved";

export function LogoutButton() {
  const [busy, setBusy] = useState(false);

  async function logOut() {
    if (busy || !confirmLeave()) return;
    setBusy(true);
    const answer = await callApi("POST", "/api/admin/logout");
    if (answer.ok) {
      // A full load, so that no page with customer data stays in memory.
      window.location.replace("/admin/kirish");
    } else {
      showToast(answer.error.message);
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className="btn btn-line btn-small"
      aria-busy={busy}
      onClick={() => void logOut()}
    >
      {messages.admin.logout}
    </button>
  );
}
