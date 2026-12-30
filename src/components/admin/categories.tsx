"use client";

import { useRouter } from "next/navigation";
import {
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type SubmitEvent,
} from "react";
import { showToast } from "@/components/shop/toaster";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import type { AdminCategory } from "@/server/admin-types";
import styles from "./admin.module.css";
import { callApi, type ApiError } from "./api";
import { Dialog } from "./confirm-dialog";
import { ErrorNote } from "./error-note";
import { Field } from "./field";

const text = messages.admin.category;

const nameError = (name: string) => {
  const length = name.trim().length;
  return length < 2 || length > 60 ? text.nameWrong : "";
};

export function Categories({ categories }: { categories: AdminCategory[] }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [name, setName] = useState("");
  const [addError, setAddError] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [editError, setEditError] = useState("");
  const [removing, setRemoving] = useState<AdminCategory | null>(null);
  const busy = useRef(false);
  const waiting = sending || refreshing;

  useLayoutEffect(() => () => setFailure(null), []);

  async function send(
    method: "POST" | "PUT" | "DELETE",
    url: string,
    body: unknown,
    done: string,
  ): Promise<boolean> {
    if (busy.current || refreshing) return false;
    busy.current = true;
    setSending(true);
    setFailure(null);
    const answer = await callApi(method, url, body);
    busy.current = false;
    setSending(false);
    if (answer.ok) showToast(done);
    else setFailure(answer.error);
    if (
      answer.ok ||
      answer.error.code === "categories_changed" ||
      answer.error.code === "category_not_found"
    ) {
      startRefresh(() => router.refresh());
    }
    return answer.ok;
  }

  async function add(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const wrong = nameError(name);
    setAddError(wrong);
    if (wrong) {
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    const body = { name, isActive: true };
    if (await send("POST", "/api/admin/categories", body, text.added)) {
      setName("");
    }
  }

  async function rename(
    event: SubmitEvent<HTMLFormElement>,
    category: AdminCategory,
  ) {
    event.preventDefault();
    if (!editing) return;
    const wrong = nameError(editing.name);
    setEditError(wrong);
    if (wrong) {
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    const body = { name: editing.name, isActive: category.isActive };
    const url = `/api/admin/categories/${category.id}`;
    if (await send("PUT", url, body, messages.admin.saved)) setEditing(null);
  }

  function move(index: number, step: -1 | 1) {
    const ids = categories.map(({ id }) => id);
    const [moved] = ids.splice(index, 1);
    if (moved === undefined) return;
    ids.splice(index + step, 0, moved);
    void send("PUT", "/api/admin/categories/order", { ids }, messages.admin.saved);
  }

  return (
    <div className={styles.form}>
      <form className={styles.stack} noValidate onSubmit={add}>
        <Field label={text.newName} error={addError || undefined}>
          {(control) => (
            <input
              {...control}
              maxLength={60}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setAddError("");
              }}
            />
          )}
        </Field>
        <button type="submit" className="btn" aria-busy={waiting}>
          {text.add}
        </button>
      </form>

      {failure && <ErrorNote error={failure} />}

      {categories.length === 0 && <p className="empty">{text.none}</p>}
      <ul className="rows">
        {categories.map((category, index) => {
          const shown = typo(category.name);
          const url = `/api/admin/categories/${category.id}`;
          return (
            <li key={category.id} className={styles.category}>
              <div className={styles.categoryHead}>
                <div>
                  <b>{shown}</b>
                  <p className="small muted">
                    {text.count(category.productCount)},{" "}
                    {category.isActive ? text.shown : text.hidden}
                  </p>
                </div>
                <div className={styles.photoButtons}>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={text.up(shown)}
                    disabled={index === 0 || waiting}
                    onClick={() => move(index, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={text.down(shown)}
                    disabled={index === categories.length - 1 || waiting}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </button>
                </div>
              </div>
              {editing?.id === category.id ? (
                <form
                  className={styles.stack}
                  noValidate
                  onSubmit={(event) => void rename(event, category)}
                >
                  <Field label={text.name} error={editError || undefined}>
                    {(control) => (
                      <input
                        {...control}
                        autoFocus
                        maxLength={60}
                        value={editing.name}
                        onChange={(event) => {
                          setEditing({ id: category.id, name: event.target.value });
                          setEditError("");
                        }}
                      />
                    )}
                  </Field>
                  <div className={styles.actions}>
                    <button
                      type="submit"
                      className="btn btn-line btn-small"
                      aria-busy={waiting}
                    >
                      {messages.admin.save}
                    </button>
                    <button
                      type="button"
                      className="btn btn-quiet btn-small"
                      onClick={() => setEditing(null)}
                    >
                      {messages.admin.cancel}
                    </button>
                  </div>
                </form>
              ) : (
                <div className={styles.actions}>
                  <button
                    type="button"
                    className="btn btn-line btn-small"
                    onClick={() => {
                      setEditError("");
                      setEditing({ id: category.id, name: category.name });
                    }}
                  >
                    {text.rename}
                  </button>
                  <button
                    type="button"
                    className="btn btn-line btn-small"
                    disabled={waiting}
                    onClick={() =>
                      void send(
                        "PUT",
                        url,
                        { name: category.name, isActive: !category.isActive },
                        messages.admin.saved,
                      )
                    }
                  >
                    {category.isActive ? text.hide : text.show}
                  </button>
                  {category.productCount === 0 && (
                    <button
                      type="button"
                      className="btn btn-danger btn-small"
                      disabled={waiting}
                      onClick={() => setRemoving(category)}
                    >
                      {text.remove}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="help">{text.removeHelp}</p>

      <Dialog
        open={removing !== null}
        title={removing ? text.removeTitle(typo(removing.name)) : ""}
        onClose={() => setRemoving(null)}
      >
        <p className="muted">{text.removeText}</p>
        <div className={styles.actions}>
          <button
            type="button"
            className="btn btn-line btn-small"
            onClick={() => setRemoving(null)}
          >
            {messages.admin.cancel}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-small"
            aria-busy={sending}
            onClick={async () => {
              if (!removing) return;
              const url = `/api/admin/categories/${removing.id}`;
              await send("DELETE", url, undefined, text.removed);
              setRemoving(null);
            }}
          >
            {text.remove}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
