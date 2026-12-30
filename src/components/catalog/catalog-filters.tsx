"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { formatPrice } from "@/lib/format";
import { messages } from "@/messages";
import {
  catalogHref,
  MAX_SEARCH_LENGTH,
  parseCatalogQuery,
  priceOptions,
  type CatalogQuery,
} from "./catalog-query";
import styles from "./catalog.module.css";

const text = messages.catalog.list;
const HASH = "qidiruv";

/** A plain GET form; with JavaScript it builds a cleaner address itself. */
export function CatalogFilters({ query }: { query: CatalogQuery }) {
  const { category, search = "", maxPrice, sort = "" } = query;
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  // Back and the category links change the address under a form that stays.
  useLayoutEffect(() => {
    const fields = form.current?.elements;
    const set = (name: string, value: string) => {
      const field = fields?.namedItem(name);
      if (
        field instanceof HTMLInputElement ||
        field instanceof HTMLSelectElement
      ) {
        field.value = value;
      }
    };
    set("q", search);
    set("narx", String(maxPrice ?? ""));
    set("saralash", sort);
  }, [search, maxPrice, sort]);

  // The header's search link: on arrival the hash is set, and on this page
  // already only the click tells.
  useEffect(() => {
    const focus = () => input.current?.focus({ preventScroll: true });
    if (location.hash === `#${HASH}`) focus();
    const onClick = ({ target }: MouseEvent) => {
      if ((target as Element).closest(`a[href$="#${HASH}"]`)) focus();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  function apply() {
    if (!form.current) return;
    const values = Object.fromEntries(new FormData(form.current));
    router.push(catalogHref(parseCatalogQuery(values as Record<string, string>)), {
      scroll: false,
    });
  }

  return (
    <form
      ref={form}
      id={HASH}
      action="/katalog"
      role="search"
      className={styles.filters}
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      {category && <input type="hidden" name="turi" value={category} />}
      <div className={`field ${styles.search}`}>
        <label htmlFor={`${id}q`}>{text.searchLabel}</label>
        <div className={styles.searchRow}>
          <input
            ref={input}
            id={`${id}q`}
            className="input"
            type="search"
            name="q"
            defaultValue={search}
            maxLength={MAX_SEARCH_LENGTH}
            placeholder={text.searchPlaceholder}
          />
          <button type="submit" className="btn btn-line">
            {text.search}
          </button>
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${id}narx`}>{text.priceLabel}</label>
        <select
          id={`${id}narx`}
          className="input"
          name="narx"
          defaultValue={maxPrice ?? ""}
          onChange={apply}
        >
          <option value="">{text.anyPrice}</option>
          {priceOptions(maxPrice).map((price) => (
            <option key={price} value={price}>
              {text.upTo(formatPrice(price))}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}saralash`}>{text.sortLabel}</label>
        <select
          id={`${id}saralash`}
          className="input"
          name="saralash"
          defaultValue={sort}
          onChange={apply}
        >
          <option value="">{text.newest}</option>
          <option value="arzon">{text.cheap}</option>
          <option value="qimmat">{text.expensive}</option>
        </select>
      </div>
    </form>
  );
}
