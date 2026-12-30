import { messages } from "@/messages";
import styles from "./order.module.css";

export function CheckoutWait() {
  return (
    <div className={styles.columns} aria-busy="true">
      <span className="sr-only">{messages.common.loading}</span>
      <div className={`wait ${styles.cartWait}`} />
      <div className={`wait ${styles.formWait}`} />
    </div>
  );
}
