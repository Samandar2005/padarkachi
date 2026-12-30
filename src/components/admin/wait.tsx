import { messages } from "@/messages";
import styles from "./admin.module.css";

export function Wait() {
  return (
    <div className={styles.stack} aria-busy="true">
      <span className="sr-only">{messages.common.loading}</span>
      <div className={`wait ${styles.wait}`} />
      <div className={`wait ${styles.wait}`} />
      <div className={`wait ${styles.wait}`} />
    </div>
  );
}
