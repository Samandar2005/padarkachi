"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type SubmitEvent } from "react";
import { showToast } from "@/components/shop/toaster";
import { messages } from "@/messages";
import type { OrderStatusInput } from "@/server/admin-types";
import type { OrderStatus } from "@/server/orders";
import styles from "./admin.module.css";
import { callApi, type ApiError } from "./api";
import { Dialog } from "./confirm-dialog";
import { ErrorNote } from "./error-note";
import { Field } from "./field";

const text = messages.admin.order;

export function OrderActions({
  id,
  next,
  isPaid,
}: {
  id: number;
  next: OrderStatus[];
  /** Cancelling then leaves money to give back. */
  isPaid: boolean;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [sending, setSending] = useState<OrderStatus | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const busy = useRef(false);
  // Only approving the payment confirms an order.
  const steps = next.filter((to) => to !== "new" && to !== "confirmed");
  const waiting = sending !== null || refreshing;

  async function send(input: OrderStatusInput) {
    if (busy.current || refreshing) return;
    busy.current = true;
    setSending(input.to);
    setFailure(null);
    const answer = await callApi("POST", `/api/admin/orders/${id}/status`, input);
    busy.current = false;
    setSending(null);
    if (answer.ok) {
      setAsking(false);
      setReason("");
      showToast(text.changed);
    } else if (answer.error.code === "invalid_cancel_reason") {
      setReasonError(answer.error.message);
      return;
    } else {
      setAsking(false);
      setFailure(answer.error);
    }
    // Someone else may have changed the order meanwhile.
    if (answer.ok || answer.error.code === "invalid_transition") {
      startRefresh(() => router.refresh());
    }
  }

  function cancel(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = reason.trim();
    if (value === "" || value.length > 300) {
      setReasonError(text.reasonWrong);
      event.currentTarget.querySelector("textarea")?.focus();
      return;
    }
    void send({ to: "cancelled", reason: value });
  }

  return (
    <div className={styles.stack}>
      {failure && <ErrorNote error={failure} />}
      {steps.length > 0 && (
        <div className={styles.actions} role="group" aria-label={text.actions}>
          {steps.map((to) =>
            to === "cancelled" ? (
              <button
                key={to}
                type="button"
                className="btn btn-danger"
                disabled={waiting}
                onClick={() => {
                  setReasonError("");
                  setAsking(true);
                }}
              >
                {text.action.cancelled}
              </button>
            ) : (
              <button
                key={to}
                type="button"
                className="btn"
                aria-busy={waiting}
                onClick={() => void send({ to })}
              >
                {text.action[to]}
              </button>
            ),
          )}
        </div>
      )}
      <Dialog
        open={asking}
        title={text.cancelTitle}
        onClose={() => setAsking(false)}
      >
        <form className={styles.stack} noValidate onSubmit={cancel}>
          <p className="muted">{text.cancelText}</p>
          {isPaid && <p>{text.cancelPaid}</p>}
          <Field label={text.reason} error={reasonError || undefined}>
            {(control) => (
              <textarea
                {...control}
                maxLength={300}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setReasonError("");
                }}
              />
            )}
          </Field>
          <div className={styles.actions}>
            <button
              type="button"
              className="btn btn-line btn-small"
              onClick={() => setAsking(false)}
            >
              {messages.admin.cancel}
            </button>
            <button
              type="submit"
              className="btn btn-danger btn-small"
              aria-busy={sending === "cancelled"}
            >
              {text.action.cancelled}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
