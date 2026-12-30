"use client";

import { messages } from "@/messages";

export default function AdminError({ reset }: { reset: () => void }) {
  const text = messages.common;
  return (
    <div className="empty" role="alert">
      <h1 className="heading">{text.failedTitle}</h1>
      <p>{text.failedText}</p>
      <button type="button" className="btn" onClick={reset}>
        {text.retry}
      </button>
    </div>
  );
}
