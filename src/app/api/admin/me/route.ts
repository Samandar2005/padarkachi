import { requireAdmin } from "@/server/admin-session";
import { json, route } from "@/server/http";

export const GET = route(async () => {
  const { login, name } = await requireAdmin();
  return json({ login, name });
});
