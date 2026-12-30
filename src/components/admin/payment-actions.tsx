"use client";

import { useRouter } from "next/navigation";
import {
  useId,
  useRef,
  useState,
  useTransition,
  type SubmitEvent,
} from "react";
import { showToast } from "@/components/shop/toaster";
import { formatPrice } from "@/lib/format";
import { messages } from "@/messages";
import type {
  AdminReceipt,
  PaymentDecisionInput,
  PaymentState,
} from "@/server/admin-types";
import styles from "./admin.module.css";
import { callApi, type ApiError } from "./api";
import { Dialog } from "./confirm-dialog";
import { ErrorNote } from "./error-note";
import { Field } from "./field";

const text = messages.admin.payment;
const MAX_REASON = 300;

/** The page is out of date: someone decided first, or a newer receipt came. */
const OUTDATED = ["payment_already_decided", "receipt_changed", "order_not_found"];

type Asking = "reject" | "without_receipt" | "refunded";

export function PaymentActions({
  orderId,
  orderNumber,
  total,
  state,
  receipt,
  onOrderPage = false,
}: {
  orderId: number;
  orderNumber: number;
  total: number;
  state: PaymentState;
  /** The latest one. */
  receipt: Pick<AdminReceipt, "id" | "state"> | null;
  /** There one filled button leads on; a list has one in every card. */
  onOrderPage?: boolean;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [sending, setSending] = useState<PaymentDecisionInput["action"] | null>(
    null,
  );
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const busy = useRef(false);
  const waiting = sending !== null || refreshing;

  async function send(input: PaymentDecisionInput) {
    if (busy.current || refreshing) return;
    busy.current = true;
    setSending(input.action);
    setFailure(null);
    const answer = await callApi(
      "POST",
      `/api/admin/orders/${orderId}/payment`,
      input,
    );
    busy.current = false;
    setSending(null);
    setAsking(null);
    if (answer.ok) {
      const done = {
        approve: text.approved,
        reject: text.rejected,
        refunded: text.refundedDone,
      }[input.action];
      showToast(done(orderNumber));
    } else if (OUTDATED.includes(answer.error.code)) {
      // Not next to the button: the refresh may take this card away.
      showToast(answer.error.message);
    } else {
      setFailure(answer.error);
      return;
    }
    startRefresh(() => router.refresh());
  }

  const main = onOrderPage ? "btn" : "btn btn-line";
  const toCheck =
    state === "waiting_approval" && receipt?.state === "waiting"
      ? receipt
      : null;

  return (
    <>
      {failure && <ErrorNote error={failure} />}
      {toCheck && (
        <div className={styles.decide}>
          <button
            type="button"
            className={main}
            aria-busy={waiting}
            onClick={() =>
              void send({ action: "approve", receiptId: toCheck.id })
            }
          >
            {text.approve}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={waiting}
            onClick={() => setAsking("reject")}
          >
            {text.reject}
          </button>
        </div>
      )}
      {state === "pending" && onOrderPage && (
        <div className={styles.decide}>
          <button
            type="button"
            className="btn btn-line"
            aria-busy={waiting}
            onClick={() => setAsking("without_receipt")}
          >
            {text.approveWithout}
          </button>
        </div>
      )}
      {state === "refund_due" && (
        <div className={styles.decide}>
          <button
            type="button"
            className={main}
            aria-busy={waiting}
            onClick={() => setAsking("refunded")}
          >
            {text.refunded}
          </button>
        </div>
      )}

      <Dialog
        open={asking === "reject" && toCheck !== null}
        title={text.rejectTitle}
        onClose={() => setAsking(null)}
      >
        {toCheck && (
          <RejectForm
            sending={waiting}
            onCancel={() => setAsking(null)}
            onReject={(reason) =>
              void send({ action: "reject", receiptId: toCheck.id, reason })
            }
          />
        )}
      </Dialog>
      <Confirm
        open={asking === "without_receipt" && state === "pending"}
        title={text.approveWithoutTitle}
        about={text.approveWithoutText(formatPrice(total))}
        action={text.approve}
        sending={waiting}
        onClose={() => setAsking(null)}
        onConfirm={() => void send({ action: "approve", receiptId: null })}
      />
      <Confirm
        open={asking === "refunded" && state === "refund_due"}
        title={text.refundedTitle}
        about={text.refundedText(formatPrice(total))}
        action={text.refunded}
        sending={waiting}
        onClose={() => setAsking(null)}
        onConfirm={() => void send({ action: "refunded" })}
      />
    </>
  );
}

function Confirm({
  open,
  title,
  about,
  action,
  sending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  about: string;
  action: string;
  sending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} title={title} onClose={onClose}>
      <p>{about}</p>
      <div className={styles.actions}>
        <button
          type="button"
          className="btn btn-line btn-small"
          onClick={onClose}
        >
          {messages.admin.cancel}
        </button>
        <button
          type="button"
          className="btn btn-small"
          aria-busy={sending}
          onClick={onConfirm}
        >
          {action}
        </button>
      </div>
    </Dialog>
  );
}

/** Mounted with the dialog, so each receipt starts with nothing chosen. */
function RejectForm({
  sending,
  onCancel,
  onReject,
}: {
  sending: boolean;
  onCancel: () => void;
  onReject: (reason: string) => void;
}) {
  const id = useId();
  const [choice, setChoice] = useState<string | null>(null);
  const [own, setOwn] = useState("");
  const [error, setError] = useState("");
  const isOwn = choice === text.otherReason;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (choice === null) {
      setError(text.reasonWrong);
      form.querySelector("input")?.focus();
      return;
    }
    const reason = (isOwn ? own : choice).trim();
    if (reason === "" || reason.length > MAX_REASON) {
      setError(text.reasonTextWrong);
      form.querySelector("textarea")?.focus();
      return;
    }
    onReject(reason);
  }

  return (
    <form className={styles.stack} noValidate onSubmit={submit}>
      <fieldset
        className={styles.reasons}
        aria-describedby={error && !isOwn ? `${id}-error` : undefined}
      >
        <legend className="muted">{text.rejectText}</legend>
        <div className="choices choices-long">
          {[...text.reasons, text.otherReason].map((reason) => (
            <label key={reason} className="choice">
              <input
                type="radio"
                name={`${id}-reason`}
                aria-invalid={error && !isOwn ? true : undefined}
                checked={choice === reason}
                onChange={() => {
                  setChoice(reason);
                  setError("");
                }}
              />
              {reason}
            </label>
          ))}
        </div>
        {error && !isOwn && (
          <p id={`${id}-error`} className="error" role="alert">
            {error}
          </p>
        )}
      </fieldset>
      {isOwn && (
        <Field label={text.reasonLabel} error={error || undefined}>
          {(control) => (
            <textarea
              {...control}
              maxLength={MAX_REASON}
              value={own}
              onChange={(event) => {
                setOwn(event.target.value);
                setError("");
              }}
            />
          )}
        </Field>
      )}
      <div className={styles.actions}>
        <button
          type="button"
          className="btn btn-line btn-small"
          onClick={onCancel}
        >
          {messages.admin.cancel}
        </button>
        <button
          type="submit"
          className="btn btn-danger btn-small"
          aria-busy={sending}
        >
          {text.reject}
        </button>
      </div>
    </form>
  );
}
