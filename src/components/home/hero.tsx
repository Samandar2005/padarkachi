import Image, { getImageProps } from "next/image";
import type { ReactNode } from "react";
import { messages } from "@/messages";
import styles from "./hero.module.css";

const text = messages.home.hero;

export function Hero({ children }: { children: ReactNode }) {
  return (
    <section className={styles.hero}>
      <h1 className={`hero-title ${styles.title}`}>
        <span>{text.title[0]}</span> <span>{text.title[1]}</span>
      </h1>
      <div className={styles.lead}>
        <p>{text.lead}</p>
        <div className={styles.actions}>
          <a href="#toplam" className="btn">
            {text.toBuilder}
          </a>
          <a href="#tayyor" className={`btn btn-quiet ${styles.ghost}`}>
            {text.toFinder}
          </a>
        </div>
      </div>
      <div className={styles.scene}>
        <Landscape />
        <Image
          src="/namuna/lab-boyogi.webp"
          alt=""
          width={895}
          height={1120}
          sizes="(max-width: 760px) 33vw, 17vw"
          loading="eager"
          className={styles.lipstick}
        />
        {children}
      </div>
    </section>
  );
}

/** Wide and tall screens have their own picture; the browser loads only one. */
function Landscape() {
  const { props: wide } = getImageProps({
    src: "/olam/manzara.webp",
    alt: "",
    width: 2400,
    height: 1350,
    sizes: "110vw",
  });
  const { props: tall } = getImageProps({
    src: "/olam/manzara-telefon.webp",
    alt: "",
    width: 1200,
    height: 2133,
    sizes: "118vw",
    loading: "eager",
    fetchPriority: "high",
  });
  return (
    <picture>
      <source
        media="(min-width: 760.02px)"
        srcSet={wide.srcSet}
        sizes={wide.sizes}
        width={wide.width}
        height={wide.height}
      />
      {/* eslint-disable-next-line jsx-a11y/alt-text -- `tall` has it */}
      <img {...tall} className={styles.landscape} />
    </picture>
  );
}
