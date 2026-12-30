"use client";

import { useEffect, useRef, useState } from "react";
import type {
  CartItem,
  CartQuote,
  LineProblem,
  QuotedLine,
} from "@/server/cart";
import { withProblems } from "./order-logic";
import { postJson } from "./post-json";

const DEBOUNCE = 300;

type Request = { body: string; round: number };

export type Quote = {
  lines: Map<number, QuotedLine>;
  /** Includes `deliveryPrice`, unless that is agreed by phone. */
  total: number;
  deliveryPrice: number | null;
  /** Kept from earlier answers: the server does not name unavailable lines. */
  names: Map<number, string>;
};

/**
 * Prices the cart again whenever it changes. The last answer stays visible
 * until the next one; `fresh` tells whether it belongs to the cart as it is.
 */
export function useQuote(items: CartItem[], onAnswer: () => void) {
  const [round, setRound] = useState(0);
  const [quote, setQuote] = useState<(Quote & Request) | null>(null);
  const [failure, setFailure] = useState<Request | null>(null);
  const answered = useRef(onAnswer);
  const waited = useRef(false);

  useEffect(() => {
    answered.current = onAnswer;
  });

  const body = JSON.stringify({ items });
  const isEmpty = items.length === 0;
  const isCurrent = (request: Request | null) =>
    request?.body === body && request.round === round;

  useEffect(() => {
    if (isEmpty) return;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        const answer = await postJson(
          "/api/cart/quote",
          body,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (!answer?.ok) {
          setFailure({ body, round });
          return;
        }
        const { lines, total, deliveryPrice } = answer.body as CartQuote;
        setFailure(null);
        setQuote((previous) => {
          const names = new Map(previous?.names);
          for (const line of lines) {
            if ("productName" in line) {
              names.set(line.variantId, line.productName);
            }
          }
          return {
            body,
            round,
            lines: new Map(lines.map((line) => [line.variantId, line])),
            total,
            deliveryPrice,
            names,
          };
        });
        answered.current();
      },
      waited.current ? DEBOUNCE : 0,
    );
    waited.current = true;
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body, isEmpty, round]);

  return {
    quote,
    fresh: isCurrent(quote),
    failed: isCurrent(failure),
    again: () => setRound((value) => value + 1),
    addProblems: (found: { variantId: number; problem: LineProblem }[]) =>
      setQuote(
        (current) =>
          current && {
            ...current,
            lines: new Map(
              withProblems([...current.lines.values()], found).map((line) => [
                line.variantId,
                line,
              ]),
            ),
          },
      ),
  };
}
