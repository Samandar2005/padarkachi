"use client";

import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";

export function Dialog({
  open,
  title,
  onClose,
  className = "dialog",
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  /** `viewer` takes the whole screen. */
  className?: "dialog" | "viewer";
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);

  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);
  // Next.js keeps a left page hidden; a dialog must not wait there.
  useLayoutEffect(() => () => close.current(), []);

  return (
    <dialog
      ref={dialog}
      className={className}
      aria-labelledby={id}
      onClose={onClose}
    >
      {open && (
        <>
          <h2 id={id} className="heading">
            {title}
          </h2>
          {children}
        </>
      )}
    </dialog>
  );
}
