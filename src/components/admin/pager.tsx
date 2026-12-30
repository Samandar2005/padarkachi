import Link from "next/link";
import { messages } from "@/messages";
import styles from "./admin.module.css";

const text = messages.admin;

/** `path` with the filters, without the page number. */
export function listHref(
  path: string,
  params: Record<string, string | number | undefined>,
): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(name, String(value));
  }
  const tail = query.toString();
  return tail ? `${path}?${tail}` : path;
}

export function Pager({
  page,
  pageCount,
  href,
}: {
  page: number;
  pageCount: number;
  href: (page: number) => string;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav className={styles.pager} aria-label={text.pages}>
      {page > 1 && (
        <Link className="btn btn-line btn-small" href={href(page - 1)}>
          {text.previous}
        </Link>
      )}
      <span>{text.pageOf(page, pageCount)}</span>
      {page < pageCount && (
        <Link className="btn btn-line btn-small" href={href(page + 1)}>
          {text.next}
        </Link>
      )}
    </nav>
  );
}
