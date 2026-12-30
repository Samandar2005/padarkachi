import type { Metadata } from "next";
import { Forum, Marck_Script, Onest } from "next/font/google";
import { messages } from "@/messages";
import "@/styles/tokens.css";
import "@/styles/ui.css";

const forum = Forum({
  weight: "400",
  subsets: ["latin", "cyrillic"],
  variable: "--font-forum",
});
const onest = Onest({
  subsets: ["latin", "cyrillic"],
  variable: "--font-onest",
});
// Only the greeting card uses it, so most pages never need the file.
const marck = Marck_Script({
  weight: "400",
  subsets: ["latin", "cyrillic"],
  variable: "--font-marck",
  preload: false,
});

export const metadata: Metadata = {
  title: {
    default: `${messages.meta.title}: ${messages.meta.description}`,
    template: `%s | ${messages.meta.title}`,
  },
  description: messages.meta.description,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="uz"
      className={`${forum.variable} ${onest.variable} ${marck.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
