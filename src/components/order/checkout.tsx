"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react";
import { flushSync } from "react-dom";
import {
  setCardText,
  setQuantity,
  useCart,
  useCartReady,
} from "@/components/shop/cart-store";
import { telegramLaunch, type Launch } from "@/components/telegram/launch";
import { askToWrite, withWebApp } from "@/components/telegram/web-app";
import { MAX_CARD_TEXT } from "@/lib/cart-limits";
import { formatPrice } from "@/lib/format";
import { INIT_DATA_HEADER } from "@/lib/telegram";
import { messages } from "@/messages";
import type { PickupDay } from "@/server/pickup";
import { CartLines } from "./cart-lines";
import { CheckoutWait } from "./checkout-wait";
import { LocationField } from "./location-field";
import {
  attemptFor,
  dayLabel,
  deliveryLabel,
  FIELD_ERRORS,
  MAX_ADDRESS,
  MAX_NAME,
  MAX_NOTE,
  NEXT_STEP,
  parseAttempt,
  parseDraft,
  readAnswer,
  readForm,
  wrongFields,
  type Attempt,
  type Field,
  type FieldErrors,
  type OrderProblem,
} from "./order-logic";
import styles from "./order.module.css";
import { postJson } from "./post-json";
import { useQuote } from "./use-quote";

const text = messages.cart;

const DRAFT = "padarka.order.draft.v1";
const ATTEMPT = "padarka.order.attempt.v1";
/** After this long the offered times are asked for again. */
const TIMES_LAST = 5 * 60 * 1000;

/**
 * Closing the Mini App empties the session storage, and an expired login can
 * only be renewed by closing it. An order without an answer must outlive that,
 * or it would be made twice. It is kept per account: under another one, or as
 * a guest, the same key would not find the order.
 */
function storageFor(account: Launch | null) {
  const place = () => (account ? localStorage : sessionStorage);
  const name = (key: string) => (account ? `${key}.${account.userId}` : key);
  return {
    load(key: string): string | null {
      try {
        return place().getItem(name(key));
      } catch {
        return null;
      }
    },
    save(key: string, value: unknown) {
      try {
        place().setItem(name(key), JSON.stringify(value));
      } catch {
        // Storage can be blocked; everything still works until a reload.
      }
    },
  };
}

type Notice = OrderProblem | { code: "unresolved" };

type Props = {
  days: PickupDay[];
  /** The shop's date. */
  today: string;
  shopPhone: string | null;
  /** The bot is on, so orders from Telegram belong to an account. */
  telegram: boolean;
};

export function Checkout(props: Props) {
  // Until the saved cart is known, nothing may say that it is empty.
  return useCartReady() ? <CheckoutForm {...props} /> : <CheckoutWait />;
}

function CheckoutForm({ days, today, shopPhone, telegram }: Props) {
  const router = useRouter();
  const cart = useCart();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);

  // Both stay the same for as long as the page is open.
  const [account] = useState(() => (telegram ? telegramLaunch : null));
  const [{ load, save }] = useState(() => storageFor(account));
  const [draft, setDraft] = useState(() => parseDraft(load(DRAFT)));
  /** Something was typed or chosen that has not been ordered yet. */
  const [edited, setEdited] = useState(false);
  const [date, setDate] = useState("");
  const [attempt, setAttempt] = useState(() => parseAttempt(load(ATTEMPT)));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sending, setSending] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const busy = useRef(false);
  const visible = useRef(false);
  const timesFrom = useRef(0);
  const focusOn = useRef<string | null>(null);

  const { quote, fresh, failed, again, addProblems } = useQuote(
    cart.items,
    () => {
      // Asked only after an answer: a refresh without a network would replace
      // the page with the browser's own error page.
      if (Date.now() - timesFrom.current > TIMES_LAST) router.refresh();
    },
  );

  useEffect(() => save(DRAFT, draft), [draft, save]);

  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    void loadDefaults(account, controller.signal).then((known) => {
      if (!known) return;
      setDraft((current) => ({
        ...current,
        name: current.name || known.name,
        phone: current.phone || known.phone,
      }));
    });
    return () => controller.abort();
  }, [account]);

  useEffect(() => {
    if (!account || !edited) return;
    withWebApp((app) => app.enableClosingConfirmation());
    return () => withWebApp((app) => app.disableClosingConfirmation());
  }, [account, edited]);

  useEffect(() => {
    timesFrom.current = Date.now();
  }, [days]);

  // Someone who comes back to an open tab gets today's prices and times.
  const askAgain = useRef(again);
  useEffect(() => {
    askAgain.current = again;
  });
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - timesFrom.current > TIMES_LAST) askAgain.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // Next.js keeps this page alive but hidden after leaving it.
  useLayoutEffect(() => {
    visible.current = true;
    return () => {
      visible.current = false;
      setLeaving(false);
    };
  }, []);

  // After every render, because the target may have just appeared.
  useEffect(() => {
    if (!focusOn.current) return;
    const find = (name: string | null) =>
      root.current?.querySelector<HTMLElement>(
        `[data-focus="${name}"], [name="${name}"]`,
      );
    const target = find(focusOn.current) ?? find("notice");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
    focusOn.current = null;
  });

  // A time that is no longer offered stays unselected until a new choice.
  const chosenDay = days.find(({ slots }) =>
    slots.some(({ at }) => at === draft.pickupAt),
  );
  const pickupAt = chosenDay ? draft.pickupAt : "";
  const day = chosenDay ?? days.find((one) => one.date === date) ?? days[0];
  const shownErrors: FieldErrors =
    draft.pickupAt !== "" && pickupAt === ""
      ? { ...errors, pickupAt: errors.pickupAt ?? text.timePassed }
      : errors;

  const hasProblems = cart.items.some(
    ({ variantId }) => quote?.lines.get(variantId)?.problem,
  );
  const obstacle = hasProblems
    ? text.fixLines
    : days.length === 0
      ? text.needTimes
      : failed
        ? text.needQuote
        : null;

  function edit(field: Field, value: string) {
    setEdited(true);
    if (field === "cardText") setCardText(value);
    else setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function keepAttempt(next: Attempt | null) {
    setAttempt(next);
    save(ATTEMPT, next);
  }

  function showErrors(fields: Field[], message?: string) {
    setErrors(
      Object.fromEntries(
        fields.map((field) => [field, message ?? FIELD_ERRORS[field]]),
      ),
    );
    focusOn.current = fields[0] ?? "notice";
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const form = readForm({ ...draft, pickupAt, cardText: cart.cardText });
    if (!form.ok) {
      showErrors(form.fields);
      return;
    }
    setErrors({});
    if (!quote || !fresh || obstacle) return;

    const next = attemptFor(
      {
        ...form.value,
        location: draft.location,
        items: cart.items,
        total: quote.total,
      },
      attempt,
      () => crypto.randomUUID(),
    );
    if (attempt?.uncertain && next !== attempt) {
      // The earlier one may exist already; a second order needs a clear wish.
      focusOn.current = "notice";
      setNotice({ code: "unresolved" });
      return;
    }
    void send(next);
  }

  async function send(first: Attempt) {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setNotice(null);

    let current = first;
    let answer;
    for (let tries = 1; ; tries++) {
      // Saved before sending, so that a reload in between is covered too.
      keepAttempt({ ...current, uncertain: true });
      answer = readAnswer(
        await postJson(
          "/api/orders",
          JSON.stringify({ idempotencyKey: current.key, ...current.content }),
          { headers: identify(account) },
        ),
      );
      if (answer.ok || tries === 2) break;
      if (NEXT_STEP[answer.error.code].action !== "new_key") break;
      current = { ...current, key: crypto.randomUUID(), uncertain: false };
    }

    if (answer.ok) finish(current, answer.publicToken);
    else handle(current, answer.error);
    busy.current = false;
    setSending(false);
  }

  function finish({ content }: Attempt, publicToken: string) {
    // The waiting state is on screen before the cart becomes empty.
    if (visible.current) flushSync(() => setLeaving(true));
    keepAttempt(null);
    setDraft((current) => ({
      ...current,
      deliveryAddress: "",
      location: null,
      pickupAt: "",
      note: "",
    }));
    // Only what was ordered: another tab may have added something meanwhile.
    for (const { variantId } of content.items) setQuantity(variantId, 0);
    setCardText("");
    setEdited(false);
    router.replace(`/buyurtma/${publicToken}`);
    if (account) askToWrite();
  }

  function handle(sent: Attempt, problem: OrderProblem) {
    const { focus, ordered, action } = NEXT_STEP[problem.code];
    keepAttempt({
      ...sent,
      uncertain: ordered === "as_before" ? sent.uncertain : ordered === "maybe",
    });
    const fields = wrongFields(problem);
    if (focus === "time") {
      setDraft((current) => ({ ...current, pickupAt: "" }));
      showErrors(["pickupAt"], messages.errors[
        problem.code as keyof typeof messages.errors
      ]);
    } else if (fields.length > 0) {
      showErrors(fields);
    } else {
      setNotice(problem);
      focusOn.current = focus === "lines" ? "problem" : "notice";
    }
    if (problem.code === "items_unavailable") addProblems(problem.lines);
    if (action === "quote" || problem.code === "invalid_input") again();
    if (action === "times") router.refresh();
  }

  const unresolved = attempt?.uncertain && !sending ? attempt : null;
  const uncertainty = unresolved && (
    <div
      className="note note-bad"
      role="alert"
      tabIndex={-1}
      data-focus="notice"
    >
      <b>{text.unresolvedTitle}</b>
      <p>
        {notice?.code === "unresolved"
          ? text.unresolvedChanged
          : notice?.code === "rate_limited"
            ? noticeText(notice)
            : notice?.code === "telegram_login_failed"
              ? text.unresolvedTelegram
              : text.unresolvedText(formatPrice(unresolved.content.total))}
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          className="btn btn-line btn-small"
          onClick={() => void send(unresolved)}
        >
          {text.resend}
        </button>
        <button
          type="button"
          className="btn btn-line btn-small"
          onClick={() => {
            // The key stays, so the same content still finds its order.
            keepAttempt({ ...unresolved, uncertain: false });
            setNotice(null);
          }}
        >
          {text.forget}
        </button>
      </div>
    </div>
  );

  if (leaving) return <CheckoutWait />;

  if (cart.items.length === 0) {
    return (
      <div ref={root}>
        {uncertainty && <div className={styles.after}>{uncertainty}</div>}
        <div className="empty" tabIndex={-1} data-focus="cart">
          <h2 className="heading">{text.emptyTitle}</h2>
          <p className="muted">{text.emptyText}</p>
          <div className={styles.actions}>
            <Link href="/katalog" className="btn">
              {text.toCatalog}
            </Link>
            <Link href="/#toplam" className="btn btn-line">
              {text.toBuilder}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const field = (name: Field, help?: string) => ({
    name,
    id: `${id}-${name}`,
    help,
    error: shownErrors[name],
  });
  const control = (name: Field, help?: string) => {
    const error = shownErrors[name];
    return {
      name,
      id: `${id}-${name}`,
      className: "input",
      "aria-invalid": error ? true : undefined,
      "aria-describedby":
        [error && `${id}-${name}-error`, help && `${id}-${name}-help`]
          .filter(Boolean)
          .join(" ") || undefined,
    };
  };
  const cardHelp = text.cardHelp(MAX_CARD_TEXT);
  const noteHelp = text.noteHelp(MAX_NOTE);
  const sum = quote ? formatPrice(quote.total) : "…";

  return (
    <div ref={root}>
      {!notice && uncertainty && (
        <div className={styles.after}>{uncertainty}</div>
      )}
      <div className={styles.columns}>
        <section aria-label={text.title}>
          <CartLines
            items={cart.items}
            quote={quote}
            fresh={fresh}
            onChange={() => setNotice(null)}
            onRemove={() => {
              setNotice(null);
              focusOn.current = "cart";
            }}
          />
          {failed ? (
            <div className={`note note-bad ${styles.after}`} role="alert">
              <b>{text.quoteFailedTitle}</b>
              <p>{text.quoteFailedText}</p>
              <div className={styles.actions}>
                <button
                  type="button"
                  className="btn btn-line btn-small"
                  onClick={again}
                >
                  {messages.common.retry}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className={styles.delivery}>
                <span>{text.delivery}</span>
                <span className={quote?.deliveryPrice ? "price" : undefined}>
                  {quote ? deliveryLabel(quote.deliveryPrice) : "…"}
                </span>
              </div>
              {quote?.deliveryPrice === null && (
                <p className="help">{text.deliveryByPhoneHelp}</p>
              )}
              <div className="total">
                <span>{text.total}</span>
                <span className="sum">{sum}</span>
              </div>
            </>
          )}
          <p className="small muted" role="status">
            {!fresh && !failed && text.updating}
          </p>
        </section>

        <form
          className={styles.form}
          aria-labelledby={`${id}-title`}
          noValidate
          onSubmit={submit}
        >
          <h2 id={`${id}-title`} className="heading">
            {text.form}
          </h2>
          <FormField {...field("name")} label={text.name}>
            <input
              {...control("name")}
              type="text"
              autoComplete="name"
              maxLength={MAX_NAME}
              required
              value={draft.name}
              onChange={(event) => edit("name", event.target.value)}
            />
          </FormField>
          <FormField {...field("phone", text.phoneHelp)} label={text.phone}>
            <input
              {...control("phone", text.phoneHelp)}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              value={draft.phone}
              onChange={(event) => edit("phone", event.target.value)}
            />
          </FormField>
          <FormField
            {...field("deliveryAddress", text.addressHelp)}
            label={text.address}
          >
            <textarea
              {...control("deliveryAddress", text.addressHelp)}
              autoComplete="street-address"
              maxLength={MAX_ADDRESS}
              required
              value={draft.deliveryAddress}
              onChange={(event) => edit("deliveryAddress", event.target.value)}
            />
          </FormField>
          <LocationField
            location={draft.location}
            onChange={(location) => {
              setEdited(true);
              setDraft((current) => ({ ...current, location }));
            }}
          />

          {day ? (
            <div className={styles.pickup}>
              <div className="field">
                <label htmlFor={`${id}-day`}>{text.day}</label>
                <select
                  id={`${id}-day`}
                  className="input"
                  value={day.date}
                  onChange={(event) => {
                    setDate(event.target.value);
                    edit("pickupAt", "");
                  }}
                >
                  {days.map((one) => (
                    <option key={one.date} value={one.date}>
                      {dayLabel(one, today)}
                    </option>
                  ))}
                </select>
              </div>
              <FormField
                {...field("pickupAt", text.timeHelp)}
                label={text.time}
              >
                <select
                  {...control("pickupAt", text.timeHelp)}
                  required
                  value={pickupAt}
                  onChange={(event) => edit("pickupAt", event.target.value)}
                >
                  <option value="" disabled>
                    {text.chooseTime}
                  </option>
                  {day.slots.map(({ at, time }) => (
                    <option key={at} value={at}>
                      {time}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
          ) : (
            <div className="note">
              <b>{text.noTimesTitle}</b>
              <p>{text.noTimesText}</p>
              <ShopPhone phone={shopPhone} />
            </div>
          )}

          <FormField {...field("cardText", cardHelp)} label={text.card}>
            <textarea
              {...control("cardText", cardHelp)}
              maxLength={MAX_CARD_TEXT}
              value={cart.cardText}
              onChange={(event) => edit("cardText", event.target.value)}
            />
          </FormField>
          {cart.cardText.trim() !== "" && (
            <p className={`greeting ${styles.greeting}`} aria-hidden="true">
              {cart.cardText.trim()}
            </p>
          )}
          <FormField {...field("note", noteHelp)} label={text.note}>
            <textarea
              {...control("note", noteHelp)}
              maxLength={MAX_NOTE}
              value={draft.note}
              onChange={(event) => edit("note", event.target.value)}
            />
          </FormField>

          {notice &&
            (uncertainty || (
              <div
                className="note note-bad"
                role="alert"
                tabIndex={-1}
                data-focus="notice"
              >
                <b>
                  {notice.code === "total_changed"
                    ? text.totalChangedTitle
                    : text.failedTitle}
                </b>
                <p>{noticeText(notice)}</p>
                {notice.code === "too_many_new_orders" && (
                  <ShopPhone phone={shopPhone} />
                )}
              </div>
            ))}

          <div className={styles.finish}>
            <p>{text.payment}</p>
            <div className="total">
              <span className="sum">{sum}</span>
              <button
                type="submit"
                className="btn"
                aria-busy={sending}
                aria-describedby={obstacle ? `${id}-obstacle` : undefined}
                disabled={!fresh || obstacle !== null}
              >
                {sending ? text.sending : text.submit}
              </button>
            </div>
            {obstacle && (
              <p
                id={`${id}-obstacle`}
                className={`error ${styles.obstacle}`}
              >
                {obstacle}
              </p>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

const identify = (account: Launch | null): HeadersInit =>
  account ? { [INIT_DATA_HEADER]: account.initData } : {};

/** What the shop knows about this Telegram customer; null when it cannot say. */
async function loadDefaults(account: Launch, signal: AbortSignal) {
  try {
    const response = await fetch("/api/telegram/me", {
      headers: identify(account),
      signal,
    });
    if (!response.ok) return null;
    const known = (await response.json()) as {
      name: string;
      phone: string | null;
    };
    return { name: known.name, phone: known.phone ?? "" };
  } catch {
    // Only a convenience: the fields simply stay empty.
    return null;
  }
}

function noticeText(notice: Notice): string {
  switch (notice.code) {
    case "total_changed":
      return text.totalChangedText;
    case "too_many_new_orders":
      return text.tooMany;
    case "rate_limited":
      return text.retryIn(Math.ceil((notice.retryAfterSeconds ?? 60) / 60));
    case "unresolved":
      return text.unresolvedChanged;
    case "no_answer":
      return messages.common.failedText;
    default:
      return messages.errors[notice.code];
  }
}

function ShopPhone({ phone }: { phone: string | null }) {
  return (
    phone && (
      <p>
        {text.callShop}{" "}
        <a
          className={`link ${styles.phone}`}
          href={`tel:${phone.replace(/[^+\d]/g, "")}`}
        >
          {phone}
        </a>
      </p>
    )
  );
}

function FormField({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && (
        <p id={`${id}-error`} className="error">
          {error}
        </p>
      )}
      {help && (
        <p id={`${id}-help`} className="help">
          {help}
        </p>
      )}
    </div>
  );
}
