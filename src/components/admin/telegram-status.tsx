import { connection } from "next/server";
import { messages } from "@/messages";
import { requireAdmin } from "@/server/admin-session";
import { getTelegramStatus, type TelegramStatus } from "@/server/telegram";
import styles from "./admin.module.css";

const text = messages.telegram.admin;

/** Tells the owner whether messages get through. Nothing is changed here. */
export async function TelegramStatusBlock() {
  await connection();
  await requireAdmin("/admin/kirish");
  const status = await getTelegramStatus();
  return (
    <section className={styles.telegram}>
      <h2 className="heading">{text.title}</h2>
      {status ? (
        <dl className={styles.stack}>
          <div>
            <dt className="muted">{text.bot}</dt>
            {botLines(status).map((line) => (
              <dd key={line}>{line}</dd>
            ))}
          </div>
          <div>
            <dt className="muted">{text.group}</dt>
            <dd>{groupLine(status.group)}</dd>
          </div>
          <div>
            <dt className="muted">{text.failed}</dt>
            {status.failures.length === 0 && <dd>{text.noFailures}</dd>}
            {status.failures.map((failure) => (
              <dd key={`${failure.toAdmins}-${failure.error}`}>
                {failureLine(failure)}
              </dd>
            ))}
          </div>
        </dl>
      ) : (
        <p>{text.off}</p>
      )}
    </section>
  );
}

function botLines({ username, setupFailure, hasAppUrl }: TelegramStatus) {
  const lines = [];
  if (setupFailure === "bad_token") lines.push(text.badToken);
  else if (setupFailure === "unreachable") lines.push(text.unreachable);
  else if (setupFailure) lines.push(text.setupFailed);
  else lines.push(username ? text.working(username) : messages.common.loading);
  if (!hasAppUrl) lines.push(text.noAppUrl);
  return lines;
}

function groupLine(group: TelegramStatus["group"]): string {
  switch (group.state) {
    case "off":
      return text.groupOff;
    case "on":
      return text.groupOn;
    case "missing":
      return text.groupMissing;
    case "moved":
      return text.groupMoved(group.id);
    case "unknown":
      return text.groupUnknown;
  }
}

function failureLine({
  toAdmins,
  error,
  count,
}: TelegramStatus["failures"][number]): string {
  const { customerBlocked, groupBlocked, ...reasons } = text.reasons;
  const blocked = toAdmins ? groupBlocked : customerBlocked;
  return text.failure(
    toAdmins ? text.toAdmins : text.toCustomers,
    count,
    error === "blocked" ? blocked : reasons[error],
  );
}
