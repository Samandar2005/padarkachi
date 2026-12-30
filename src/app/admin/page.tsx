import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireAdmin } from "@/server/admin-session";

export default function AdminHome() {
  return (
    <Suspense>
      <Go />
    </Suspense>
  );
}

async function Go(): Promise<never> {
  await connection();
  await requireAdmin("/admin/kirish");
  redirect("/admin/buyurtmalar");
}
