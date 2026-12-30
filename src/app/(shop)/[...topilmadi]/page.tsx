import { notFound } from "next/navigation";

// It never renders anything of its own, so there is nothing to show at once.
export const instant = false;

/** Any unknown address: shows the shop's own "not found" page. */
export default function UnknownPage() {
  notFound();
}
