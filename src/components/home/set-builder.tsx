"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import { addToCart } from "@/components/shop/cart-store";
import { ProductImage } from "@/components/shop/product-image";
import { showToast } from "@/components/shop/toaster";
import { formatPrice } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import type { SetBuilderData, SetProduct, SetVariant } from "@/server/catalog";
import { useBuilderTab } from "./builder-tab";
import styles from "./set-builder.module.css";
import {
  boxPositions,
  isTall,
  MAX_GREETING,
  MAX_SET_ITEMS,
  nextHint,
  setTotal,
} from "./set-logic";

const text = messages.home.builder;
// Not a possible category slug.
const GREETING = "_tabrik";

type Item = { slug: string; variantId: number };

/** The width of the arrow that lies over an end of the tab row. */
const ARROW = 48;

export function SetBuilder({ categories, box }: SetBuilderData) {
  const { tab: wantedTab, setTab } = useBuilderTab();
  const [items, setItems] = useState<Item[]>([]);
  // The variant shown in a row, also for products that are not in the box.
  const [shown, setShown] = useState<Record<string, number>>({});
  const [greeting, setGreeting] = useState("");
  const [saved, setSaved] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const cartLink = useRef<HTMLAnchorElement>(null);
  const tabRow = useRef<HTMLDivElement>(null);
  // Which ends of the tab row hide more tabs.
  const [more, setMore] = useState({ left: false, right: false });

  const tabs = [
    ...categories.map(({ slug, name }) => ({
      id: slug,
      name: messages.home.kinds[slug] ?? typo(name),
    })),
    { id: GREETING, name: text.greetingTab },
  ];
  const tab = tabs.some(({ id }) => id === wantedTab)
    ? wantedTab
    : tabs[0]?.id;
  const products = categories.find(({ slug }) => slug === tab)?.products;

  useEffect(() => {
    const row = tabRow.current;
    if (!row) return;
    const measure = () => {
      const left = row.scrollLeft > 1;
      const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
      setMore((now) =>
        now.left === left && now.right === right ? now : { left, right },
      );
    };
    // The tabs too: they grow when the font arrives.
    const sizes = new ResizeObserver(measure);
    for (const element of [row, ...row.children]) sizes.observe(element);
    row.addEventListener("scroll", measure, { passive: true });
    return () => {
      sizes.disconnect();
      row.removeEventListener("scroll", measure);
    };
  }, [tabs.length]);

  // Only the row moves: `scrollIntoView` would move the page as well.
  useEffect(() => {
    const row = tabRow.current;
    const chosen = row?.querySelector('[aria-selected="true"]');
    if (!row || !chosen) return;
    const view = row.getBoundingClientRect();
    const item = chosen.getBoundingClientRect();
    if (item.left < view.left + ARROW) {
      row.scrollBy({ left: item.left - view.left - ARROW });
    } else if (item.right > view.right - ARROW) {
      row.scrollBy({ left: item.right - view.right + ARROW });
    }
  }, [tab]);

  function scrollTabs(direction: 1 | -1) {
    const row = tabRow.current;
    row?.scrollBy({ left: direction * row.clientWidth * 0.6 });
  }

  const inBox = items.flatMap(({ slug, variantId }) => {
    for (const category of categories) {
      const product = category.products.find((one) => one.slug === slug);
      const variant = product?.variants.find((one) => one.id === variantId);
      if (product && variant) {
        return [{ product, variant, category: category.slug }];
      }
    }
    return [];
  });
  const positions = boxPositions(inBox.map(({ category }) => category));
  const hasGreeting = greeting.trim() !== "";
  // A saved set stays in the picture, but the next choice starts a new one:
  // otherwise its things would go into the cart twice.
  const editable = saved ? [] : inBox;
  const hint = nextHint({
    saved,
    inBox: inBox.map(({ category }) => category),
    available: categories.map(({ slug }) => slug),
    greeting,
  });

  function toggle(slug: string, variantId: number) {
    if (saved) {
      setItems([{ slug, variantId }]);
      setGreeting("");
      setSaved(false);
    } else if (inBox.some(({ product }) => product.slug === slug)) {
      setItems(items.filter((item) => item.slug !== slug));
    } else if (inBox.length >= MAX_SET_ITEMS) {
      showToast(text.hints.full);
    } else {
      // Drops anything that has left the shop since it was chosen.
      setItems([
        ...inBox.map(({ product, variant }) => ({
          slug: product.slug,
          variantId: variant.id,
        })),
        { slug, variantId },
      ]);
    }
  }

  function changeVariant(slug: string, variantId: number) {
    setShown({ ...shown, [slug]: variantId });
    if (saved) return;
    setItems(
      items.map((item) => (item.slug === slug ? { slug, variantId } : item)),
    );
  }

  function write(value: string) {
    if (saved) setItems([]);
    setSaved(false);
    setGreeting(value);
  }

  function save() {
    const ids = inBox.map(({ variant }) => variant.id);
    if (!addToCart(box ? [...ids, box.id] : ids, greeting)) {
      showToast(messages.product.cartFull);
      return;
    }
    // The pressed button is switched off now, so the focus moves on.
    flushSync(() => setSaved(true));
    cartLink.current?.focus({ preventScroll: true });
    showToast(text.saved);
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = tabs.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    const target = next === undefined ? undefined : tabs[next];
    if (!target) return;
    event.preventDefault();
    setTab(target.id);
    document.getElementById(`tab-${target.id}`)?.focus({ preventScroll: true });
  }

  if (categories.length === 0) {
    return (
      <div className={`panel empty ${styles.nothing}`}>
        <p>{text.nothing}</p>
        <Link href="/katalog" className="btn">
          {text.toCatalog}
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.columns}>
      <div className={styles.stage}>
        <div
          ref={boxRef}
          className={styles.scene}
          role="group"
          aria-label={text.boxLabel}
          tabIndex={-1}
        >
          <div className={styles.shadow} />
          {inBox.map(({ product, variant, category }, index) => (
            <button
              key={product.slug}
              type="button"
              className={`${styles.item} ${isTall(category) ? styles.tall : styles.small}`}
              style={{ left: `${positions[index]}%` }}
              disabled={saved}
              aria-label={text.takeOutLabel(typo(product.name))}
              onClick={() => {
                toggle(product.slug, variant.id);
                boxRef.current?.focus({ preventScroll: true });
              }}
            >
              <ProductImage
                image={product.image}
                eager
                sizes={
                  isTall(category)
                    ? "(max-width: 760px) 52vw, 390px"
                    : "(max-width: 760px) 32vw, 240px"
                }
              />
              <span>{text.takeOut}</span>
            </button>
          ))}
          {inBox.length === 0 && (
            <p className={styles.boxEmpty}>{text.boxEmpty}</p>
          )}
          <Image
            src="/olam/quti.webp"
            alt=""
            width={1200}
            height={900}
            sizes="(max-width: 760px) 84vw, 640px"
            className={styles.box}
          />
          {hasGreeting && <p className={styles.card}>{typo(greeting)}</p>}
        </div>
      </div>

      <div className={`panel ${styles.panel}`}>
        <div className={styles.tabsBox}>
          <div
            ref={tabRow}
            className={`tabs ${styles.tabs}`}
            role="tablist"
            aria-label={text.tabs}
          >
            {tabs.map(({ id, name }, index) => {
              const filled =
                id === GREETING
                  ? hasGreeting && !saved
                  : editable.some(({ category }) => category === id);
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`tab-${id}`}
                  aria-selected={id === tab}
                  aria-controls="toplam-royxat"
                  tabIndex={id === tab ? 0 : -1}
                  className={filled ? "has" : undefined}
                  onClick={() => setTab(id)}
                  onKeyDown={(event) => moveTab(event, index)}
                >
                  {name}
                </button>
              );
            })}
          </div>
          {more.left && (
            <button
              type="button"
              className={`${styles.more} ${styles.left}`}
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => scrollTabs(-1)}
            >
              ‹
            </button>
          )}
          {more.right && (
            <button
              type="button"
              className={`${styles.more} ${styles.right}`}
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => scrollTabs(1)}
            >
              ›
            </button>
          )}
        </div>
        <div className={styles.hint}>
          <p aria-live="polite">{text.hints[hint]}</p>
          {saved && (
            <Link ref={cartLink} href="/savat" className="link">
              {text.openCart}
            </Link>
          )}
        </div>
        <div
          // A new element for every tab, so its scroll starts at the top.
          key={tab}
          id="toplam-royxat"
          role="tabpanel"
          aria-labelledby={`tab-${tab}`}
          className={styles.list}
        >
          {products ? (
            <ul>
              {products.map((product) => {
                const { slug, variants } = product;
                const chosen = editable.find((one) => one.product.slug === slug);
                const variant =
                  chosen?.variant ??
                  variants.find(({ id }) => id === shown[slug]) ??
                  variants[0];
                return (
                  variant && (
                    <Row
                      key={slug}
                      product={product}
                      variant={variant}
                      isIn={chosen !== undefined}
                      onToggle={() => toggle(slug, variant.id)}
                      onVariant={(id) => changeVariant(slug, id)}
                    />
                  )
                );
              })}
            </ul>
          ) : (
            <Greeting value={saved ? "" : greeting} onChange={write} />
          )}
        </div>
        <div className={styles.total}>
          <div>
            <p className="small muted">
              {inBox.length > 0
                ? text.count(inBox.length, hasGreeting)
                : text.total}
            </p>
            <p className="sum">
              {formatPrice(
                setTotal(
                  inBox.map(({ variant }) => variant.price),
                  box?.price,
                ),
              )}
            </p>
          </div>
          <button
            type="button"
            className="btn"
            disabled={saved || inBox.length === 0}
            onClick={save}
          >
            {saved ? text.inCart : text.toCart}
          </button>
          <p className={`small muted ${styles.boxLine}`}>
            {inBox.length > 0 &&
              (box ? text.boxPrice(formatPrice(box.price)) : text.noBox)}
          </p>
        </div>
      </div>
    </div>
  );
}

function Row({
  product,
  variant,
  isIn,
  onToggle,
  onVariant,
}: {
  product: SetProduct;
  variant: SetVariant;
  isIn: boolean;
  onToggle: () => void;
  onVariant: (id: number) => void;
}) {
  const name = typo(product.name);
  return (
    <li className={`pick ${styles.row} ${isIn ? styles.isIn : ""}`}>
      <ProductImage image={product.image} sizes="96px" />
      <div>
        <b>{name}</b>
        {product.variants.length > 1 ? (
          <select
            aria-label={text.variant(name)}
            value={variant.id}
            onChange={(event) => onVariant(Number(event.target.value))}
          >
            {product.variants.map(({ id, label }) => (
              <option key={id} value={id}>
                {typo(label)}
              </option>
            ))}
          </select>
        ) : (
          <p className="small muted">{typo(variant.label)}</p>
        )}
        <p className="price">{formatPrice(variant.price)}</p>
      </div>
      <button type="button" aria-pressed={isIn} onClick={onToggle}>
        <i>{isIn ? text.added : text.add}</i>
        <span className="sr-only">: {name}</span>
      </button>
    </li>
  );
}

function Greeting({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className={`field ${styles.greeting}`}>
      <label htmlFor="tabrik">{text.greetingLabel}</label>
      <textarea
        id="tabrik"
        className="input"
        maxLength={MAX_GREETING}
        placeholder={text.greetingExample}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="choices">
        {text.greetings.map((ready) => (
          <button
            key={ready}
            type="button"
            className="btn btn-quiet btn-small"
            onClick={() => onChange(ready)}
          >
            {ready}
          </button>
        ))}
      </div>
    </div>
  );
}
