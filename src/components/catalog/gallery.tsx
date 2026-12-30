"use client";

import { useState } from "react";
import { ProductImage } from "@/components/shop/product-image";
import { messages } from "@/messages";
import styles from "./catalog.module.css";

const text = messages.catalog.product;

export function Gallery({
  images,
  inStock,
}: {
  images: { path: string }[];
  inStock: boolean;
}) {
  const [index, setIndex] = useState(0);

  return (
    <div className={styles.gallery}>
      <div className={inStock ? "moon" : "moon is-out"}>
        <ProductImage
          image={images[index] ?? images[0] ?? null}
          eager
          sizes="(max-width: 760px) 90vw, 520px"
        />
      </div>
      {images.length > 1 && (
        <div className={styles.thumbs} role="group" aria-label={text.photos}>
          {images.map((image, i) => (
            <button
              key={image.path}
              type="button"
              className={styles.thumb}
              aria-label={text.photo(i + 1)}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
            >
              <ProductImage image={image} sizes="80px" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
