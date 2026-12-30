"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type SubmitEvent } from "react";
import { showToast } from "@/components/shop/toaster";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import type { AdminCategory, AdminProduct } from "@/server/admin-types";
import styles from "./admin.module.css";
import { callApi, type ApiError } from "./api";
import { Dialog } from "./confirm-dialog";
import { ErrorNote } from "./error-note";
import { Field } from "./field";
import { NumberInput } from "./number-input";
import { Photos } from "./photos";
import {
  fieldMessage,
  MAX_VARIANTS,
  newVariant,
  toForm,
  toInput,
  validate,
  type Errors,
  type ProductForm as Form,
  type VariantForm,
} from "./product-model";
import { useUnsaved } from "./unsaved";
import { useServerForm } from "./use-server-form";

const text = messages.admin.product;
const LIST = "/admin/mahsulotlar";

type Props = { product: AdminProduct | null; categories: AdminCategory[] };

/** Starts over on a new visit, and after something was saved. */
export function ProductForm(props: Props) {
  const { bfcacheId } = useRouter();
  const [round, setRound] = useState(0);
  const done = useRef(false);

  // Next.js keeps a left page alive; a saved form must not come back filled.
  useLayoutEffect(
    () => () => {
      if (!done.current) return;
      done.current = false;
      setRound((value) => value + 1);
    },
    [],
  );

  return (
    <Editor
      key={`${bfcacheId}:${round}`}
      {...props}
      onDone={() => {
        done.current = true;
      }}
    />
  );
}

function Editor({
  product,
  categories,
  onDone,
}: Props & { onDone: () => void }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const { value, dirty, change, saved } = useServerForm(() => toForm(product));
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [stocks, setStocks] = useState<Record<number, number>>({});
  const [expanded, setExpanded] = useState<string[]>([]);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [asking, setAsking] = useState(false);
  const [hasOrders, setHasOrders] = useState("");
  const sending = useRef(false);
  const focus = useRef(false);
  const isBox = product?.isGiftBox ?? false;
  const several = value.variants.length > 1;

  useUnsaved(dirty);

  useEffect(() => {
    if (!focus.current) return;
    focus.current = false;
    form.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-focus="notice"]')
      ?.focus();
  });

  function clear(...paths: string[]) {
    setErrors((current) => {
      const next = { ...current };
      for (const path of paths) delete next[path];
      return next;
    });
  }

  function edit<K extends keyof Form>(name: K, next: Form[K]) {
    change((current) => ({ ...current, [name]: next }));
    clear(name, name === "isActive" ? "variants" : name);
  }

  function editVariant(index: number, next: Partial<VariantForm>) {
    change((current) => ({
      ...current,
      variants: current.variants.map((variant, i) =>
        i === index ? { ...variant, ...next } : variant,
      ),
    }));
    clear("variants", ...Object.keys(next).map((k) => `variants.${index}.${k}`));
  }

  function showErrors(next: Errors) {
    setErrors(next);
    focus.current = true;
  }

  async function save(data: Form) {
    if (sending.current) return;
    const wrong = validate(data);
    if (data.photos.some(({ status }) => status === "uploading")) {
      wrong.images = text.waitPhotos;
    } else if (data.photos.some(({ status }) => status === "failed")) {
      wrong.images = text.failedPhotos;
    }
    setFailure(null);
    showErrors(wrong);
    if (Object.keys(wrong).length > 0) return;

    sending.current = true;
    setBusy("save");
    const answer = await callApi(
      product ? "PUT" : "POST",
      product ? `/api/admin/products/${product.id}` : "/api/admin/products",
      toInput(data),
    );
    if (answer.ok) {
      finish(messages.admin.saved);
      return;
    }
    sending.current = false;
    setBusy(null);
    const { error } = answer;
    if (error.code === "stock_changed" && error.variants) {
      takeStocks(error.variants);
    } else if (error.code === "invalid_input" && error.fields) {
      showErrors(
        Object.fromEntries(
          error.fields.map((path) => {
            const key = path.startsWith("images") ? "images" : path;
            return [key, fieldMessage(key)];
          }),
        ),
      );
      setFailure({ ...error, message: messages.admin.checkFields });
    } else {
      setFailure(error);
      focus.current = true;
    }
  }

  // Everything typed stays; the next save counts from the current numbers.
  function takeStocks(current: { id: number; stock: number }[]) {
    const now = Object.fromEntries(current.map((v) => [v.id, v.stock]));
    setStocks(now);
    change((data) => ({
      ...data,
      variants: data.variants.map((variant) => {
        const stock = variant.id === null ? undefined : now[variant.id];
        return stock === undefined ? variant : { ...variant, stockWas: stock };
      }),
    }));
    focus.current = true;
  }

  function finish(message: string) {
    // `saved` also switches the leave warning off before going.
    saved();
    onDone();
    showToast(message);
    router.push(LIST);
    router.refresh();
  }

  async function remove() {
    if (!product || sending.current) return;
    sending.current = true;
    setBusy("delete");
    setFailure(null);
    const answer = await callApi("DELETE", `/api/admin/products/${product.id}`);
    if (answer.ok) {
      finish(text.removed);
      return;
    }
    sending.current = false;
    setBusy(null);
    setAsking(false);
    if (answer.error.code === "product_has_orders") {
      setHasOrders(answer.error.message);
    } else {
      setFailure(answer.error);
    }
    focus.current = true;
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(value);
  }

  return (
    <>
      <form ref={form} className={styles.form} noValidate onSubmit={submit}>
        {isBox && <p className="note">{text.boxNote}</p>}

        <Photos
          photos={value.photos}
          error={errors.images}
          onChange={(next) => {
            change((current) => ({ ...current, photos: next(current.photos) }));
            clear("images");
          }}
        />

        <Field label={text.name} error={errors.name}>
          {(control) => (
            <input
              {...control}
              maxLength={120}
              value={value.name}
              onChange={(event) => edit("name", event.target.value)}
            />
          )}
        </Field>

        {!isBox && (
          <Field label={text.category} error={errors.categoryId}>
            {(control) => (
              <select
                {...control}
                value={value.categoryId}
                onChange={(event) => edit("categoryId", event.target.value)}
              >
                <option value="" disabled>
                  {text.chooseCategory}
                </option>
                {categories.map(({ id, name, isActive }) => (
                  <option key={id} value={id}>
                    {isActive ? typo(name) : text.hiddenCategory(typo(name))}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}

        {value.variants.map((variant, index) => {
          const path = (name: string) => `variants.${index}.${name}`;
          const full =
            several ||
            variant.label !== text.defaultLabel ||
            variant.oldPrice !== "" ||
            expanded.includes(variant.key) ||
            errors[path("label")] !== undefined ||
            errors[path("oldPrice")] !== undefined;
          const now = variant.id === null ? undefined : stocks[variant.id];
          const fields = (
            <>
              {full && (
                <Field
                  label={text.label}
                  help={text.labelHelp}
                  error={errors[path("label")]}
                >
                  {(control) => (
                    <input
                      {...control}
                      maxLength={60}
                      value={variant.label}
                      onChange={(event) =>
                        editVariant(index, { label: event.target.value })
                      }
                    />
                  )}
                </Field>
              )}
              <div className={styles.pair}>
                <Field label={text.price} error={errors[path("price")]}>
                  {(control) => (
                    <NumberInput
                      {...control}
                      value={variant.price}
                      onChange={(price) => editVariant(index, { price })}
                    />
                  )}
                </Field>
                <Field label={text.stockField} error={errors[path("stock")]}>
                  {(control) => (
                    <NumberInput
                      {...control}
                      value={variant.stock}
                      onChange={(stock) => editVariant(index, { stock })}
                    />
                  )}
                </Field>
              </div>
              {now !== undefined && (
                <div
                  className="note note-bad"
                  role="alert"
                  tabIndex={-1}
                  data-focus="notice"
                >
                  <p>{text.stockNow(now)}</p>
                  <button
                    type="button"
                    className="btn btn-line btn-small"
                    onClick={() => editVariant(index, { stock: String(now) })}
                  >
                    {text.keepStock(now)}
                  </button>
                </div>
              )}
              {full ? (
                <Field
                  label={text.oldPrice}
                  help={text.oldPriceHelp}
                  error={errors[path("oldPrice")]}
                >
                  {(control) => (
                    <NumberInput
                      {...control}
                      value={variant.oldPrice}
                      onChange={(oldPrice) => editVariant(index, { oldPrice })}
                    />
                  )}
                </Field>
              ) : (
                <button
                  type="button"
                  className="btn btn-quiet btn-small"
                  onClick={() => setExpanded([...expanded, variant.key])}
                >
                  {text.moreFields}
                </button>
              )}
              {several && variant.id !== null && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={variant.isActive}
                    onChange={(event) =>
                      editVariant(index, { isActive: event.target.checked })
                    }
                  />
                  {text.variantActive}
                </label>
              )}
              {several && variant.id === null && (
                <button
                  type="button"
                  className="btn btn-quiet btn-small"
                  onClick={() => {
                    edit(
                      "variants",
                      value.variants.filter((one) => one.key !== variant.key),
                    );
                    // The errors are numbered; the numbers have moved.
                    setErrors({});
                  }}
                >
                  {text.removeVariant}
                </button>
              )}
            </>
          );
          return several ? (
            <fieldset key={variant.key} className={styles.variant}>
              <legend className="group-name">{text.variant(index + 1)}</legend>
              {fields}
            </fieldset>
          ) : (
            <div key={variant.key} className={styles.stack}>
              {/* A single switched-off variant must still be switchable. */}
              {!variant.isActive && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={false}
                    onChange={() => editVariant(index, { isActive: true })}
                  />
                  {text.variantActive}
                </label>
              )}
              {fields}
            </div>
          );
        })}
        {errors.variants && (
          <p className="error" role="alert">
            {errors.variants}
          </p>
        )}
        {!isBox && value.variants.length < MAX_VARIANTS && (
          <button
            type="button"
            className="btn btn-line btn-small"
            onClick={() =>
              edit("variants", [
                ...value.variants,
                newVariant(crypto.randomUUID()),
              ])
            }
          >
            {text.addVariant}
          </button>
        )}

        {!isBox && (
          <>
            <Field
              label={text.description}
              help={text.descriptionHelp}
              error={errors.description}
            >
              {(control) => (
                <textarea
                  {...control}
                  maxLength={3000}
                  value={value.description}
                  onChange={(event) => edit("description", event.target.value)}
                />
              )}
            </Field>
            <div>
              {(["isActive", "isFeatured", "inSetBuilder"] as const).map(
                (name) => (
                  <label key={name} className="check">
                    <input
                      type="checkbox"
                      checked={value[name]}
                      onChange={(event) => edit(name, event.target.checked)}
                    />
                    {text[name]}
                  </label>
                ),
              )}
            </div>
          </>
        )}

        {failure && (
          <ErrorNote error={failure}>
            {(failure.code === "product_changed" ||
              failure.code === "product_not_found") && (
              <p>
                {/* A full load: the form starts over from the saved data. */}
                <button
                  type="button"
                  className="btn btn-line btn-small"
                  onClick={() => window.location.reload()}
                >
                  {text.reload}
                </button>
              </p>
            )}
          </ErrorNote>
        )}

        <button
          type="submit"
          className="btn btn-wide"
          aria-busy={busy === "save"}
          disabled={busy === "delete"}
        >
          {busy === "save" ? messages.admin.saving : messages.admin.save}
        </button>
      </form>

      {product && !isBox && (
        <div className={styles.danger}>
          {hasOrders && (
            <div className="note note-bad" role="alert">
              <p>{hasOrders}</p>
              {value.isActive && (
                <>
                  <p>{text.hasOrders}</p>
                  <button
                    type="button"
                    className="btn btn-line btn-small"
                    aria-busy={busy === "save"}
                    onClick={() => {
                      const hidden = { ...value, isActive: false };
                      change(() => hidden);
                      void save(hidden);
                    }}
                  >
                    {text.hide}
                  </button>
                </>
              )}
            </div>
          )}
          <button
            type="button"
            className="btn btn-danger btn-small"
            disabled={busy !== null}
            onClick={() => setAsking(true)}
          >
            {text.remove}
          </button>
          <Dialog
            open={asking}
            title={text.removeTitle}
            onClose={() => setAsking(false)}
          >
            <p>
              <b>{typo(product.name)}</b>
            </p>
            <p className="muted">{text.removeText}</p>
            <div className={styles.actions}>
              <button
                type="button"
                className="btn btn-line btn-small"
                onClick={() => setAsking(false)}
              >
                {messages.admin.cancel}
              </button>
              <button
                type="button"
                className="btn btn-danger btn-small"
                aria-busy={busy === "delete"}
                onClick={() => void remove()}
              >
                {busy === "delete" ? text.removing : text.removeConfirm}
              </button>
            </div>
          </Dialog>
        </div>
      )}
      <p>
        <Link href={LIST} className={`link ${styles.back}`}>
          {text.back}
        </Link>
      </p>
    </>
  );
}
