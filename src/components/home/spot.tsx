"use client";

import { useBuilderTab } from "./builder-tab";

/** A hint in the hero scene: opens the set builder on its category. */
export function Spot({
  category,
  name,
  price,
  className,
}: {
  category: string;
  name: string;
  price: string;
  className?: string;
}) {
  const { setTab } = useBuilderTab();
  return (
    <a
      href="#toplam"
      className={`spot ${className}`}
      onClick={() => setTab(category)}
    >
      <i aria-hidden="true">+</i>
      <span>
        <b>{name}</b>
        <small>{price}</small>
      </span>
    </a>
  );
}
