import Link from "next/link";
import { messages } from "@/messages";

export default function NotFound() {
  const text = messages.common;
  return (
    <div className="page inner empty">
      <h1 className="title">{text.notFoundTitle}</h1>
      <p>{text.notFoundText}</p>
      <Link href="/" className="btn">
        {text.toHome}
      </Link>
    </div>
  );
}
