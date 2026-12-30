import Image from "next/image";
import { isPhoto } from "@/lib/photo";

/** Decorative: the product name is always next to it, so `alt` is empty. */
export function ProductImage({
  image,
  sizes,
  eager = false,
  className,
}: {
  image: { path: string } | null;
  /** The width it is shown at, as in the `sizes` attribute. */
  sizes: string;
  eager?: boolean;
  className?: string;
}) {
  return (
    <Image
      src={image?.path ?? "/logo.svg"}
      alt=""
      width={640}
      height={800}
      sizes={sizes}
      loading={eager ? "eager" : "lazy"}
      className={className}
      // An opaque photo is cropped into the circle: see ui.css.
      data-photo={image && isPhoto(image.path) ? "" : undefined}
    />
  );
}
