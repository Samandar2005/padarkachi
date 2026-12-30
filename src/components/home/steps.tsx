import Image from "next/image";
import { messages } from "@/messages";
import styles from "./home.module.css";

const text = messages.home.steps;

export function Steps() {
  return (
    <section className={`section ${styles.road}`} data-surface="blush">
      <h2 className="page title">{text.title}</h2>
      <Image
        src="/olam/lenta.webp"
        alt=""
        width={1720}
        height={737}
        sizes="(max-width: 760px) 900px, max(1720px, 100vw)"
        className={styles.ribbon}
      />
      <ol className={`page ${styles.steps}`}>
        {text.list.map((step) => (
          <li key={step.name}>
            <h3 className="heading">{step.name}</h3>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
