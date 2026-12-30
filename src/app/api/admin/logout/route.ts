import { endAdminSession } from "@/server/admin-session";
import { json, route } from "@/server/http";

export const POST = route(async () => {
  await endAdminSession();
  return json({ status: "ok" });
});
