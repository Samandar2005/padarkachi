"use client";

import { useLayoutEffect, useRef } from "react";
import type { ControlProps } from "./field";

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+$)/g, " ");

/** Holds bare digits and shows them in groups: "180 000". */
export function NumberInput({
  value,
  onChange,
  ...control
}: ControlProps & { value: string; onChange: (digits: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  // How many digits stand before the caret, to put it back after regrouping.
  const caret = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = input.current;
    if (!element || caret.current === null) return;
    let position = 0;
    for (let seen = 0; seen < caret.current && position < element.value.length; ) {
      if (element.value[position++] !== " ") seen++;
    }
    element.setSelectionRange(position, position);
    caret.current = null;
  });

  return (
    <input
      {...control}
      ref={input}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={group(value)}
      onChange={(event) => {
        const { value: typed, selectionStart } = event.target;
        const before = typed.slice(0, selectionStart ?? typed.length);
        caret.current = before.replace(/\D/g, "").length;
        onChange(typed.replace(/\D/g, "").slice(0, 10));
      }}
    />
  );
}
