import Image from "next/image";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import { BuilderTabProvider } from "@/components/home/builder-tab";
import { Finder } from "@/components/home/finder";
import { Hero } from "@/components/home/hero";
import heroStyles from "@/components/home/hero.module.css";
import homeStyles from "@/components/home/home.module.css";
import { SetBuilder } from "@/components/home/set-builder";
import builderStyles from "@/components/home/set-builder.module.css";
import { COSMETICS, FLOWERS, PERFUMES } from "@/components/home/set-logic";
import { Spot } from "@/components/home/spot";
import { Steps } from "@/components/home/steps";
import { TelegramSection } from "@/components/home/telegram-section";
import { getDb } from "@/db/client";
import { formatPriceFrom } from "@/lib/format";
import { typo } from "@/lib/text";
import { messages } from "@/messages";
import {
  getSetBuilderData,
  listCategories,
  listProducts,
} from "@/server/catalog";

const text = messages.home;

export default function HomePage() {
  return (
    <BuilderTabProvider>
      <Hero>
        <Suspense>
          <Spots />
        </Suspense>
      </Hero>

      <section id="toplam" className={builderStyles.section}>
        <Image
          src="/olam/sahna.webp"
          alt=""
          width={2000}
          height={1125}
          sizes="(max-width: 760px) 1351px, max(100vw, 1950px)"
          className={builderStyles.backdrop}
        />
        <div className="page">
          <h2 className="title">{text.builder.title}</h2>
          <p className={`lead ${builderStyles.lead}`}>{text.builder.lead}</p>
          <Suspense fallback={<BuilderWait />}>
            <Builder />
          </Suspense>
        </div>
      </section>

      <section id="tayyor" className={homeStyles.find}>
        <div className="page">
          <h2 className="sr-only">{text.finder.title}</h2>
          <Suspense
            fallback={<div className={`wait ${homeStyles.waiting}`} />}
          >
            <ReadyGifts />
          </Suspense>
        </div>
      </section>

      <Steps />

      <Suspense>
        <TelegramSection />
      </Suspense>
    </BuilderTabProvider>
  );
}

/** The hints in the hero and the builder share one read per request. */
const loadSet = cache(async () => {
  await connection();
  return getSetBuilderData(getDb());
});

const spotPlaces: Record<string, string | undefined> = {
  [FLOWERS]: heroStyles.flowers,
  [PERFUMES]: heroStyles.perfumes,
  [COSMETICS]: heroStyles.cosmetics,
};

async function Spots() {
  const { categories } = await loadSet();
  return categories.map(({ slug, name, products }) => {
    const place = spotPlaces[slug];
    if (!place) return null;
    const prices = products.flatMap(({ variants }) =>
      variants.map(({ price }) => price),
    );
    return (
      <Spot
        key={slug}
        category={slug}
        name={typo(name)}
        price={formatPriceFrom(Math.min(...prices))}
        className={`${heroStyles.spot} ${place}`}
      />
    );
  });
}

async function Builder() {
  return <SetBuilder {...await loadSet()} />;
}

function BuilderWait() {
  return (
    <div className={builderStyles.columns}>
      <div className={builderStyles.stage}>
        <div className={builderStyles.scene} />
      </div>
      <div
        className={`wait ${builderStyles.panel} ${builderStyles.waiting}`}
      />
    </div>
  );
}

async function ReadyGifts() {
  await connection();
  const db = getDb();
  const categories = await listCategories(db);
  // By category, so that cheap goods of one cannot push out all of another.
  const lists = await Promise.all(
    categories.map(({ slug }) =>
      listProducts(db, {
        categorySlug: slug,
        sort: "price_asc",
        pageSize: 24,
      }),
    ),
  );
  return (
    <Finder
      categories={categories}
      products={lists
        .flatMap(({ items }) => items)
        .filter(({ inStock }) => inStock)
        .sort((a, b) => a.price - b.price)}
    />
  );
}
