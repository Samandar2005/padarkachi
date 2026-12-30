import "./load-env";
import { getDb } from "@/db/client";
import { MIN_PASSWORD_LENGTH, saveAdmin } from "@/server/auth";
import { createPrompt } from "./prompt";

const FIELD_ERRORS: Record<string, string> = {
  login: "Login 3–32 belgi: lotin harflari, raqam, nuqta, chiziqcha.",
  name: "Ism 2–60 belgi bo'lishi kerak.",
  password: `Parol ${MIN_PASSWORD_LENGTH}–200 belgi bo'lishi kerak.`,
};

async function main() {
  // Arguments end up in the shell history and the process list.
  if (process.argv.length > 2) {
    throw new Error("Bu buyruq argument olmaydi: hammasini o'zi so'raydi.");
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("Bu buyruqni terminalda ishga tushiring.");
  }

  const prompt = createPrompt(process.stdin, process.stdout);
  const db = getDb();
  try {
    console.log("Login band bo'lsa, o'sha adminning ismi va paroli yangilanadi.");
    const login = await prompt.ask("Login: ");
    const name = await prompt.ask("Ism: ");
    const password = await prompt.askHidden(
      `Parol (kamida ${MIN_PASSWORD_LENGTH} belgi, ekranda ko'rinmaydi): `,
    );
    if (password !== (await prompt.askHidden("Parolni takrorlang: "))) {
      throw new Error("Parollar bir xil emas. Hech narsa o'zgarmadi.");
    }

    const result = await saveAdmin(db, { login, name, password });
    if (!result.ok) {
      const problems = result.error.fields.map((field) => FIELD_ERRORS[field]);
      throw new Error([...problems, "Hech narsa o'zgarmadi."].join("\n"));
    }
    const { value: admin } = result;
    console.log(
      admin.created
        ? `Admin yaratildi: ${admin.login}`
        : `Parol yangilandi, eski kirishlar yopildi: ${admin.login}. Telegram ulangan bo'lsa, u ham uzildi, paneldan qayta ulang.`,
    );
    if (!admin.isActive) {
      console.log("Diqqat: bu admin o'chirib qo'yilgan, tizimga kira olmaydi.");
    }
  } finally {
    prompt.close();
    await db.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
