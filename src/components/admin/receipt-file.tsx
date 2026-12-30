"use client";

import Image from "next/image";
import { useState } from "react";
import { useInTelegram } from "@/components/telegram/telegram-app";
import { messages } from "@/messages";
import type { AdminReceipt } from "@/server/admin-types";
import { Dialog } from "./confirm-dialog";

const text = messages.admin.payment;

/** The picture, which opens on the whole screen, or the way to the PDF. */
export function ReceiptFile({
  receipt: { id, kind },
  orderNumber,
}: {
  receipt: Pick<AdminReceipt, "id" | "kind">;
  orderNumber: number;
}) {
  const inTelegram = useInTelegram();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const file = `/api/admin/receipts/${id}/file`;

  if (kind === "pdf") {
    // A new window outside Telegram has no session, and its own window cannot
    // show a PDF. The same file is in the chat with the bot.
    return inTelegram ? (
      <p className="small">{text.pdfTelegram}</p>
    ) : (
      <a
        href={file}
        target="_blank"
        rel="noreferrer"
        className="receipt"
        aria-label={`${text.pdf}, ${text.receipt(orderNumber)}`}
      >
        {text.pdf}
      </a>
    );
  }

  if (failed) {
    return (
      <button
        type="button"
        className="receipt"
        onClick={() => {
          setFailed(false);
          setRound((value) => value + 1);
        }}
      >
        <p>{text.pictureFailed}</p>
        <span>{messages.common.retry}</span>
      </button>
    );
  }

  // The address changes only after a failure, to ask for the file anew.
  const src = round === 0 ? file : `${file}?${round}`;
  // Not optimized: the server that does it has no session for this address.
  const picture = (
    <Image
      unoptimized
      src={src}
      alt=""
      width={600}
      height={800}
      onError={() => setFailed(true)}
    />
  );
  return (
    <>
      <button
        type="button"
        className="receipt"
        aria-label={text.enlargeLabel(orderNumber)}
        onClick={() => setOpen(true)}
      >
        {picture}
        <span aria-hidden="true">{text.enlarge}</span>
      </button>
      <Dialog
        open={open}
        title={text.receipt(orderNumber)}
        className="viewer"
        onClose={() => setOpen(false)}
      >
        {picture}
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          {text.close}
        </button>
      </Dialog>
    </>
  );
}
