"use client";

import { useEffect, useState } from "react";

let show: ((text: string) => void) | undefined;

/** A short message at the bottom of the screen; the next one replaces it. */
export function showToast(text: string) {
  show?.(text);
}

export function Toaster() {
  const [toast, setToast] = useState({ text: "", id: 0 });

  useEffect(() => {
    show = (text) => setToast(({ id }) => ({ text, id: id + 1 }));
    return () => {
      show = undefined;
    };
  }, []);

  useEffect(() => {
    if (toast.text === "") return;
    const timer = setTimeout(
      () => setToast(({ id }) => ({ text: "", id })),
      3_500,
    );
    return () => clearTimeout(timer);
  }, [toast]);

  // The region stays in the page, so screen readers notice new text in it.
  return (
    <div className="toaster" role="status">
      {toast.text !== "" && (
        <p key={toast.id} className="toast">
          {toast.text}
        </p>
      )}
    </div>
  );
}
