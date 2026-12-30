"use client";

import { showToast } from "./toaster";

/** For pages without the clipboard: a frame of Telegram Web, or plain HTTP. */
function copyBySelection(value: string): boolean {
  const area = document.createElement("textarea");
  area.value = value;
  area.readOnly = true;
  area.style.position = "fixed";
  area.style.opacity = "0";
  const focused = document.activeElement;
  document.body.append(area);
  area.select();
  let done = false;
  try {
    done = document.execCommand("copy");
  } catch {
    // The caller says that it did not work.
  }
  area.remove();
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  return done;
}

export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return copyBySelection(value);
  }
}

export function CopyButton({
  value,
  children,
  label,
  copied,
  failed,
}: {
  value: string;
  children: string;
  /** What is copied, when the text of the button does not say it. */
  label?: string;
  copied: string;
  failed: string;
}) {
  return (
    <button
      type="button"
      className="btn btn-line btn-small"
      aria-label={label}
      onClick={async () => showToast((await copyText(value)) ? copied : failed)}
    >
      {children}
    </button>
  );
}
