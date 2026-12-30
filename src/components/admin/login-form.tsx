"use client";

import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { messages } from "@/messages";
import { callApi, type ApiError } from "./api";
import { Field } from "./field";

const text = messages.admin.login;

export function LoginForm() {
  const form = useRef<HTMLFormElement>(null);
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ login?: string; password?: string }>({});
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const focus = useRef(false);

  useEffect(() => {
    if (!focus.current) return;
    focus.current = false;
    form.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-focus="notice"]')
      ?.focus();
  });

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const wrong = {
      login: login.trim() === "" ? text.loginWrong : undefined,
      password: password === "" ? text.passwordWrong : undefined,
    };
    setErrors(wrong);
    setFailure(null);
    focus.current = true;
    if (wrong.login || wrong.password) return;

    busy.current = true;
    setSending(true);
    const answer = await callApi("POST", "/api/admin/login", { login, password });
    if (answer.ok) {
      // A full load, so that the typed password does not stay in the page.
      window.location.replace("/admin");
      return;
    }
    focus.current = true;
    setFailure(answer.error);
    busy.current = false;
    setSending(false);
  }

  return (
    <form ref={form} noValidate onSubmit={submit}>
      <Field label={text.login} error={errors.login}>
        {(control) => (
          <input
            {...control}
            name="login"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={login}
            onChange={(event) => setLogin(event.target.value)}
          />
        )}
      </Field>
      <Field label={text.password} error={errors.password}>
        {(control) => (
          <input
            {...control}
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
      </Field>
      {failure && (
        <p className="note note-bad" role="alert" tabIndex={-1} data-focus="notice">
          {failure.code === "rate_limited"
            ? text.retryIn(
                Math.ceil((failure.retryAfterSeconds ?? 60) / 60),
              )
            : failure.message}
        </p>
      )}
      <button type="submit" className="btn btn-wide" aria-busy={sending}>
        {sending ? text.sending : text.submit}
      </button>
    </form>
  );
}
