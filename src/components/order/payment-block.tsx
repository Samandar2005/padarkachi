import { CopyButton } from "@/components/shop/copy-button";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import type { PaymentState } from "@/server/admin-types";
import { groupCard } from "./order-logic";

const text = messages.cart.order.pay;

type Props = {
  payment: PaymentState;
  rejectReason: string | null;
  total: number;
  card: { number: string; holder: string | null } | null;
  /** Opens the bot, which waits for the receipt of this order. */
  payLink: string | null;
  /** Until when to pay, in words. */
  payUntil: string | null;
};

/** Where the payment is and what the customer does about it now. */
export function PaymentBlock(props: Props) {
  const { payment, card, payLink } = props;
  const canPay = payment === "pending" && card !== null && payLink !== null;
  const title =
    payment === "waiting_approval"
      ? text.waitingTitle
      : payment === "paid"
        ? text.paidTitle
        : !canPay
          ? text.callTitle
          : props.rejectReason
            ? text.titleAgain
            : text.title;

  return (
    <section
      className={canPay ? "pay" : `note ${payment === "paid" ? "note-good" : ""}`}
      aria-labelledby="tolov"
    >
      {/* Stays in the page, so that a change is read out. */}
      <div role="status">
        <h2 id="tolov" className="heading">
          {title}
        </h2>
        {payment === "waiting_approval" && <p>{text.waitingText}</p>}
        {payment === "paid" && <p>{text.paidText}</p>}
        {payment === "pending" && props.rejectReason && (
          <div>
            <p className="error">
              {text.rejected}: {typo(props.rejectReason)}
            </p>
            {canPay && <p>{text.rejectedNext}</p>}
          </div>
        )}
        {payment === "pending" && !canPay && <p>{text.callText}</p>}
      </div>
      {canPay && <HowToPay {...props} card={card} payLink={payLink} />}
    </section>
  );
}

function HowToPay({
  total,
  card,
  payLink,
  payUntil,
}: Props & { card: NonNullable<Props["card"]>; payLink: string }) {
  return (
    <>
      <dl>
        <div className="pay-line">
          <dt>{text.sum}</dt>
          <dd className="pay-value sum">{formatPrice(total)}</dd>
          <dd>
            <CopyButton
              value={String(total)}
              label={text.copySum}
              copied={text.sumCopied}
              failed={text.copyFailed}
            >
              {text.copy}
            </CopyButton>
          </dd>
        </div>
        <div className="pay-line">
          <dt>{text.card}</dt>
          <dd className="pay-value pay-number">{groupCard(card.number)}</dd>
          <dd>
            <CopyButton
              value={card.number.replace(/\D/g, "")}
              label={text.copyCard}
              copied={text.cardCopied}
              failed={text.copyFailed}
            >
              {text.copy}
            </CopyButton>
          </dd>
        </div>
        {card.holder && (
          <div className="pay-line">
            <dt>{text.holder}</dt>
            <dd className="pay-value">{card.holder}</dd>
          </div>
        )}
        {payUntil && (
          <div className="pay-line">
            <dt>{text.before}</dt>
            <dd className="pay-value">
              <b className="price">{payUntil}</b>
              <p className="small muted">{text.late}</p>
            </dd>
          </div>
        )}
      </dl>
      <ol className="todo">
        {text.steps.map((step) => (
          <li key={step}>
            <p>{step}</p>
          </li>
        ))}
      </ol>
      {/* Inside Telegram, TelegramApp opens the chat of the bot instead. */}
      <a
        href={payLink}
        target="_blank"
        rel="noreferrer"
        className="btn btn-wide"
      >
        {text.send}
      </a>
    </>
  );
}
