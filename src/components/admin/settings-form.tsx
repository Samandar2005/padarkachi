"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { showToast } from "@/components/shop/toaster";
import type { Weekday, WorkingHours } from "@/db/schema";
import { messages } from "@/messages";
import type { SettingsInput } from "@/server/admin-types";
import styles from "./admin.module.css";
import { callApi, type ApiError } from "./api";
import { ErrorNote } from "./error-note";
import { Field } from "./field";
import { NumberInput } from "./number-input";
import { useUnsaved } from "./unsaved";
import { useServerForm } from "./use-server-form";

const text = messages.admin.setting;

const DAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

type Day = { off: boolean; open: string; close: string };

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export function SettingsForm(props: {
  phone: string | null;
  workingHours: WorkingHours | null;
  deliveryPrice: number | null;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const { value, dirty, change, saved } = useServerForm(() => ({
    phone: props.phone ?? "",
    /** Digits; empty when the price is agreed by phone. */
    deliveryPrice: props.deliveryPrice?.toString() ?? "",
    days: Object.fromEntries(
      DAYS.map((day) => {
        const hours = props.workingHours?.[day];
        return [
          day,
          {
            off: props.workingHours !== null && !hours,
            open: hours?.open ?? "",
            close: hours?.close ?? "",
          },
        ];
      }),
    ) as Record<Weekday, Day>,
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const focus = useRef(false);

  useUnsaved(dirty);

  useEffect(() => {
    if (!focus.current) return;
    focus.current = false;
    form.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-focus="notice"]')
      ?.focus();
  });

  function editDay(day: Weekday, next: Partial<Day>) {
    change((current) => ({
      ...current,
      days: { ...current.days, [day]: { ...current.days[day], ...next } },
    }));
    setErrors((current) => ({ ...current, [`workingHours.${day}`]: "" }));
  }

  function copy(from: Weekday) {
    change((current) => ({
      ...current,
      days: Object.fromEntries(
        DAYS.map((day) => [day, { ...current.days[from] }]),
      ) as Record<Weekday, Day>,
    }));
    setErrors({});
    showToast(text.copied);
  }

  const message = (path: string) =>
    path === "phone"
      ? text.phoneWrong
      : path === "deliveryPrice"
        ? text.deliveryWrong
        : text.dayWrong;

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const wrong: string[] = [];
    if (value.phone.replace(/\D/g, "").length < 9) wrong.push("phone");
    for (const day of DAYS) {
      const { off, open, close } = value.days[day];
      if (!off && (!open || !close)) wrong.push(`workingHours.${day}`);
    }
    setFailure(null);
    setErrors(Object.fromEntries(wrong.map((path) => [path, message(path)])));
    focus.current = true;
    if (wrong.length > 0) return;

    const input: SettingsInput = {
      phone: value.phone,
      deliveryPrice:
        value.deliveryPrice === "" ? null : Number(value.deliveryPrice),
      workingHours: Object.fromEntries(
        DAYS.map((day) => {
          const { off, open, close } = value.days[day];
          return [day, off ? null : { open, close }];
        }),
      ) as WorkingHours,
    };
    busy.current = true;
    setSending(true);
    const answer = await callApi("PUT", "/api/admin/settings", input);
    busy.current = false;
    setSending(false);
    if (answer.ok) {
      saved(value);
      showToast(messages.admin.saved);
      router.refresh();
      return;
    }
    focus.current = true;
    const { error } = answer;
    if (error.code === "invalid_input" && error.fields) {
      setErrors(
        Object.fromEntries(error.fields.map((path) => [path, message(path)])),
      );
      setFailure({ ...error, message: messages.admin.checkFields });
    } else {
      setFailure(error);
    }
  }

  return (
    <form ref={form} className={styles.form} noValidate onSubmit={submit}>
      <Field label={text.phone} help={text.phoneHelp} error={errors.phone}>
        {(control) => (
          <input
            {...control}
            type="tel"
            inputMode="tel"
            value={value.phone}
            onChange={(event) => {
              const phone = event.target.value;
              change((current) => ({ ...current, phone }));
              setErrors((current) => ({ ...current, phone: "" }));
            }}
          />
        )}
      </Field>
      <Field
        label={text.delivery}
        help={text.deliveryHelp}
        error={errors.deliveryPrice}
      >
        {(control) => (
          <NumberInput
            {...control}
            value={value.deliveryPrice}
            onChange={(deliveryPrice) => {
              change((current) => ({ ...current, deliveryPrice }));
              setErrors((current) => ({ ...current, deliveryPrice: "" }));
            }}
          />
        )}
      </Field>

      <h2 className="heading">{text.hours}</h2>
      <p className="help">{text.hoursHelp}</p>
      {DAYS.map((day, index) => {
        const { off, open, close } = value.days[day];
        const error = errors[`workingHours.${day}`] || undefined;
        const name = capital(messages.shop.weekdays[index] ?? day);
        return (
          <fieldset key={day} className={styles.variant}>
            <legend className="group-name">{name}</legend>
            <label className="check">
              <input
                type="checkbox"
                checked={off}
                onChange={(event) => editDay(day, { off: event.target.checked })}
              />
              {text.dayOff}
            </label>
            {!off && (
              <div className={styles.pair}>
                {(
                  [
                    ["open", text.open, open],
                    ["close", text.close, close],
                  ] as const
                ).map(([key, label, time]) => (
                  <Field key={key} label={label}>
                    {(control) => (
                      <input
                        {...control}
                        type="time"
                        aria-invalid={error && !time ? true : control["aria-invalid"]}
                        value={time}
                        onChange={(event) =>
                          editDay(day, { [key]: event.target.value })
                        }
                      />
                    )}
                  </Field>
                ))}
              </div>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="btn btn-quiet btn-small"
              aria-label={`${name}: ${text.copy}`}
              onClick={() => copy(day)}
            >
              {text.copy}
            </button>
          </fieldset>
        );
      })}

      {failure && <ErrorNote error={failure} />}
      <button type="submit" className="btn btn-wide" aria-busy={sending}>
        {sending ? messages.admin.saving : messages.admin.save}
      </button>
    </form>
  );
}
