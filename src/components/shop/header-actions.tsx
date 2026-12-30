"use client";

import Link from "next/link";
import { useRef } from "react";
import { messages } from "@/messages";
import { useCart } from "./cart-store";

export function CartLink() {
  const count = useCart().items.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <Link href="/savat" className="icon-btn" aria-label={messages.nav.cart(count)}>
      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 8h14l1 12H4zM8.5 8a3.5 3.5 0 0 1 7 0" />
      </svg>
      {count > 0 && <span className="count">{count}</span>}
    </Link>
  );
}

/** The menu of narrow screens. */
export function PhoneMenu({ links }: { links: { href: "/" | "/katalog" | "/dokon" | "/#toplam"; text: string }[] }) {
  const menu = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        type="button"
        className="icon-btn phone-only"
        popoverTarget="phone-menu"
        aria-label={messages.nav.menu}
      >
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 8h16M4 16h16" />
        </svg>
      </button>
      <div ref={menu} id="phone-menu" popover="auto" className="phone-menu">
        <button
          type="button"
          className="icon-btn"
          popoverTarget="phone-menu"
          popoverTargetAction="hide"
          aria-label={messages.nav.close}
        >
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
        <nav aria-label={messages.nav.menu}>
          {links.map(({ href, text }) => (
            <Link
              key={href}
              href={href}
              className="heading"
              onClick={() => menu.current?.hidePopover()}
            >
              {text}
            </Link>
          ))}
        </nav>
      </div>
    </>
  );
}
