import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import type { AdminOrder, AdminReceipt } from "@/server/admin-types";
import styles from "./admin.module.css";
import { formatWhen } from "./format";
import { PaymentActions } from "./payment-actions";
import { ReceiptFile } from "./receipt-file";

const text = messages.admin.payment;

/** One receipt pays for one order. */
export function AlsoSent({ receipt }: { receipt: AdminReceipt }) {
  return (
    receipt.alsoSentFor.length > 0 && (
      <p className="error">
        {text.alsoSent(
          receipt.alsoSentFor
            .map((number) => messages.admin.order.number(number))
            .join(", "),
        )}
      </p>
    )
  );
}

/** The payment of one order, with every receipt that was sent for it. */
export function OrderPayment({
  order: { id, orderNumber, status, payment, total, receipts },
  timezone,
}: {
  order: AdminOrder;
  timezone: string;
}) {
  // Nobody pays for a cancelled order any more.
  const canDecide = payment !== "pending" || status !== "cancelled";
  return (
    <section className={`${styles.payment} ${styles.block}`} aria-labelledby="tolov">
      <div className={styles.paymentHead}>
        <h2 id="tolov" className="group-name">
          {text.title}
        </h2>
        <span className={`status status-${payment}`}>
          {text.state[payment]}
        </span>
        <p className="sum">{formatPrice(total)}</p>
      </div>
      {payment === "waiting_approval" && <p className="note">{text.remind}</p>}
      {payment === "refund_due" && <p>{text.refundHelp}</p>}
      {receipts.length === 0 ? (
        <p className="muted">{text.noReceipt}</p>
      ) : (
        <ul className={styles.receipts}>
          {receipts.map((receipt) => (
            <li key={receipt.id} className={styles.stack}>
              <div className={styles.withReceipt}>
                <ReceiptFile receipt={receipt} orderNumber={orderNumber} />
                <div>
                  <b>{text.receiptState[receipt.state]}</b>
                  <p className="small muted">
                    {text.sent}: {formatWhen(receipt.sentAt, timezone)}
                  </p>
                  {receipt.decidedAt && (
                    <p className="small muted">
                      {text.receiptState[receipt.state]}:{" "}
                      {text.decided(
                        receipt.decidedBy ?? messages.admin.order.bySystem,
                        formatWhen(receipt.decidedAt, timezone),
                      )}
                    </p>
                  )}
                  {receipt.rejectReason && <p>{typo(receipt.rejectReason)}</p>}
                </div>
              </div>
              <AlsoSent receipt={receipt} />
            </li>
          ))}
        </ul>
      )}
      {canDecide && (
        <PaymentActions
          orderId={id}
          orderNumber={orderNumber}
          total={total}
          state={payment}
          receipt={receipts[0] ?? null}
          onOrderPage
        />
      )}
    </section>
  );
}
