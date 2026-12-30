import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { describeHours } from "@/lib/hours";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import { getShopInfo } from "@/server/shop";

export const INSTAGRAM_URL = "https://www.instagram.com/padarkachi_okaman/";

const text = messages.shop;

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="page site-footer-info">
        <Suspense fallback={<p className="muted">{messages.common.loading}</p>}>
          <ShopFacts />
        </Suspense>
      </div>
      <p className="site-footer-name" aria-hidden="true">
        PADARKA UZ
      </p>
    </footer>
  );
}

async function ShopFacts() {
  await connection();
  const { address, phone, workingHours } = await getShopInfo(getDb());
  return (
    <>
      <div>
        <h2>{text.address}</h2>
        <p>{address ? typo(address) : text.unknown}</p>
      </div>
      <div>
        <h2>{text.hours}</h2>
        {workingHours
          ? describeHours(workingHours).map(({ days, hours }) => (
              <p key={days}>
                {days}, {hours}
              </p>
            ))
          : text.unknown}
      </div>
      <div>
        <h2>{text.contact}</h2>
        {phone && (
          <p>
            <a href={`tel:${phone.replace(/[^+\d]/g, "")}`}>{phone}</a>
          </p>
        )}
        <p>
          <a href={INSTAGRAM_URL} rel="noreferrer" target="_blank">
            Instagram
          </a>
        </p>
      </div>
    </>
  );
}
