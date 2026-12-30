import { connection } from "next/server";
import { OutsideTelegram } from "@/components/telegram/telegram-app";
import { messages } from "@/messages";
import { botLink } from "@/server/telegram";
import styles from "./home.module.css";

const text = messages.telegram.home;

/** Only while the bot can answer. */
export async function TelegramSection() {
  await connection();
  const link = botLink();
  if (!link) return null;
  return (
    <OutsideTelegram>
      <section className={styles.telegram}>
        <div className="page">
          <div>
            <h2 className="title">{text.title}</h2>
            <p className="muted">{text.text}</p>
          </div>
          <a href={link} target="_blank" rel="noreferrer" className="btn">
            {text.open}
          </a>
        </div>
      </section>
    </OutsideTelegram>
  );
}
