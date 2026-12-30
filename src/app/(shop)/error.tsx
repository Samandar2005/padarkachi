"use client";

import { messages } from "@/messages";

export default function ShopError({ reset }: { reset: () => void }) {
  const text = messages.common;
  return (
    <div className="page inner empty" role="alert">
      <h1 className="title">{text.failedTitle}</h1>
      <p>{text.failedText}</p>
      <button type="button" className="btn" onClick={reset}>
        {text.retry}
      </button>
    </div>
  );
}
