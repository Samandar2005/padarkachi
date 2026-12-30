import Link from "next/link";
import { messages } from "@/messages";

export default function AdminNotFound() {
  return (
    <div className="empty">
      <h1 className="heading">{messages.common.notFoundTitle}</h1>
      <Link href="/admin/buyurtmalar" className="btn">
        {messages.admin.order.back}
      </Link>
    </div>
  );
}
