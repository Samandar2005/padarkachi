import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import styles from "@/components/catalog/catalog.module.css";
import { INSTAGRAM_URL } from "@/components/shop/footer";
import { getDb } from "@/db/client";
import { describeHours } from "@/lib/hours";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { getShopInfo } from "@/server/shop";

const shop = messages.shop;
const text = messages.catalog.shopPage;

export const metadata: Metadata = { title: shop.title };

export default function ShopPage() {
  return (
    <div className="page inner">
      <h1 className="title">{shop.title}</h1>
      <div className={styles.shop}>
        <Suspense
          fallback={
            <div className={`wait ${styles.factsWait}`} aria-busy="true">
              <span className="sr-only">{messages.common.loading}</span>
            </div>
          }
        >
          <Facts />
        </Suspense>
        <section>
          <h2 className="heading">{text.howTitle}</h2>
          <ol className={`path ${styles.steps}`}>
            {text.steps.map((step) => (
              <li key={step.title}>
                <b>{step.title}</b>
                {step.text}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

async function Facts() {
  await connection();
  const { address, phone, workingHours } = await getShopInfo(getDb());
  return (
    <div>
      <dl className={styles.facts}>
        <div>
          <dt className="muted">{shop.address}</dt>
          <dd className="lead">{address ? typo(address) : shop.unknown}</dd>
        </div>
        <div>
          <dt className="muted">{shop.hours}</dt>
          <dd>
            {workingHours
              ? describeHours(workingHours).map(({ days, hours }) => (
                  <p key={days}>
                    {days}, {hours}
                  </p>
                ))
              : shop.unknown}
          </dd>
        </div>
        <div>
          <dt className="muted">{shop.contact}</dt>
          <dd>
            {phone ? (
              <a
                className={`link ${styles.contact}`}
                href={`tel:${phone.replace(/[^+\d]/g, "")}`}
              >
                {phone}
              </a>
            ) : (
              <p>{shop.unknown}</p>
            )}
            <a
              className={`link ${styles.contact}`}
              href={INSTAGRAM_URL}
              rel="noreferrer"
              target="_blank"
            >
              Instagram
            </a>
          </dd>
        </div>
      </dl>
      {address && (
        <a
          className="btn"
          href={`https://yandex.uz/maps/?text=${encodeURIComponent(address)}`}
          rel="noreferrer"
          target="_blank"
        >
          {text.map}
        </a>
      )}
    </div>
  );
}
