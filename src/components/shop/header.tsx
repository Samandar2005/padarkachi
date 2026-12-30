import Link from "next/link";
import { messages } from "@/messages";
import { CartLink, PhoneMenu } from "./header-actions";
import { Logo } from "./logo";

const text = messages.nav;
const links = [
  { href: "/#toplam", text: text.builder },
  { href: "/katalog", text: text.catalog },
  { href: "/dokon", text: text.shop },
] as const;

export function Header() {
  return (
    <header className="site-header">
      <a href="#asosiy" className="skip btn btn-small">
        {text.skip}
      </a>
      <div className="page">
        <Link href="/" aria-label={text.home}>
          <Logo />
        </Link>
        <nav aria-label={text.main} className="site-nav">
          {links.map(({ href, text }) => (
            <Link key={href} href={href}>
              {text}
            </Link>
          ))}
        </nav>
        <div className="site-actions">
          <Link href="/katalog#qidiruv" className="icon-btn" aria-label={text.search}>
            <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4.5 4.5" />
            </svg>
          </Link>
          <CartLink />
          <PhoneMenu links={[...links]} />
        </div>
      </div>
    </header>
  );
}
