import { sql } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import type { WorkingHours } from "./schema";

// Sample data for development only: generic names, invented prices.

type SeedVariant = {
  label: string;
  price: number;
  oldPrice?: number;
  stock: number;
};

type SeedProduct = {
  slug: string;
  name: string;
  description: string;
  isActive?: boolean;
  isFeatured?: boolean;
  inSetBuilder?: boolean;
  isGiftBox?: boolean;
  variants: SeedVariant[];
};

type SeedCategory = {
  slug: string;
  name: string;
  products: SeedProduct[];
};

const catalog: SeedCategory[] = [
  {
    slug: "gullar",
    name: "Gullar",
    products: [
      {
        slug: "qizil-atirgullar-guldastasi",
        name: "Qizil atirgullar guldastasi",
        description: "Namuna: qizil atirgullardan yig'ilgan guldasta.",
        isFeatured: true,
        variants: [
          { label: "11 dona", price: 180_000, stock: 10 },
          { label: "25 dona", price: 390_000, stock: 6 },
          { label: "51 dona", price: 750_000, stock: 3 },
        ],
      },
      {
        slug: "oq-lolalar-guldastasi",
        name: "Oq lolalar guldastasi",
        description: "Namuna: oq lolalardan yig'ilgan guldasta.",
        variants: [
          { label: "15 dona", price: 210_000, stock: 8 },
          { label: "25 dona", price: 330_000, stock: 5 },
        ],
      },
      {
        slug: "aralash-guldasta",
        name: "Aralash guldasta",
        description: "Namuna: mavsumiy gullardan tuzilgan guldasta.",
        // The discounted product.
        variants: [
          { label: "Standart", price: 240_000, oldPrice: 290_000, stock: 7 },
        ],
      },
      {
        slug: "qutidagi-gullar",
        name: "Qutidagi gullar",
        description: "Namuna: sovg'a qutisiga terilgan gullar.",
        inSetBuilder: false,
        // The product that is out of stock.
        variants: [{ label: "Standart", price: 320_000, stock: 0 }],
      },
    ],
  },
  {
    slug: "atirlar",
    name: "Atirlar",
    products: [
      {
        slug: "gulli-atir",
        name: "Gulli atir",
        description: "Namuna: yengil gulli hid.",
        isFeatured: true,
        variants: [
          { label: "30 ml", price: 350_000, stock: 9 },
          { label: "50 ml", price: 520_000, stock: 6 },
          { label: "100 ml", price: 840_000, stock: 2 },
        ],
      },
      {
        slug: "yogochli-atir",
        name: "Yog'ochli atir",
        description: "Namuna: iliq, yog'ochli hid.",
        variants: [
          { label: "50 ml", price: 560_000, stock: 5 },
          { label: "100 ml", price: 890_000, stock: 4 },
        ],
      },
      {
        slug: "sitrusli-atir",
        name: "Sitrusli atir",
        description: "Namuna: tetik, sitrusli hid.",
        variants: [{ label: "50 ml", price: 480_000, stock: 7 }],
      },
      {
        slug: "mini-atirlar-toplami",
        name: "Mini atirlar to'plami",
        description: "Namuna: kichik hajmdagi atirlar to'plami.",
        // The product hidden from customers.
        isActive: false,
        variants: [{ label: "4 x 10 ml", price: 420_000, stock: 5 }],
      },
    ],
  },
  {
    slug: "kosmetika",
    name: "Kosmetika",
    products: [
      {
        slug: "lab-boyogi",
        name: "Lab bo'yog'i",
        description: "Namuna: kundalik foydalanish uchun lab bo'yog'i.",
        variants: [
          { label: "Pushti", price: 95_000, stock: 12 },
          { label: "Qizil", price: 95_000, stock: 9 },
        ],
      },
      {
        slug: "qol-kremi",
        name: "Qo'l kremi",
        description: "Namuna: qo'l terisi uchun krem.",
        variants: [{ label: "75 ml", price: 65_000, stock: 20 }],
      },
      {
        slug: "yuz-niqoblari-toplami",
        name: "Yuz niqoblari to'plami",
        description: "Namuna: yuz uchun mato niqoblar to'plami.",
        variants: [{ label: "5 dona", price: 110_000, stock: 14 }],
      },
      {
        slug: "parvarish-sovga-toplami",
        name: "Parvarish sovg'a to'plami",
        description: "Namuna: teri parvarishi vositalaridan iborat sovg'a.",
        isFeatured: true,
        inSetBuilder: false,
        variants: [{ label: "Standart", price: 275_000, stock: 6 }],
      },
    ],
  },
  {
    slug: "shokoladlar",
    name: "Shokoladlar",
    products: [
      {
        slug: "shokolad-toplami",
        name: "Shokolad to'plami",
        description: "Namuna: lentali qutidagi turli shokoladlar.",
        isFeatured: true,
        variants: [{ label: "30 dona", price: 185_000, stock: 10 }],
      },
      {
        slug: "import-shokoladlar",
        name: "Import shokoladlar",
        description: "Namuna: chetdan keltirilgan uchta shokolad.",
        variants: [{ label: "3 dona", price: 95_000, stock: 15 }],
      },
    ],
  },
  {
    slug: "kichik-sovgalar",
    name: "Kichik sovg'alar",
    products: [
      {
        slug: "yumshoq-quyoncha",
        name: "Yumshoq quyoncha",
        description: "Namuna: chetdan keltirilgan yumshoq o'yinchoq.",
        variants: [{ label: "30 sm", price: 120_000, stock: 8 }],
      },
      {
        slug: "oy-chirogi",
        name: "Oy chirog'i",
        description: "Namuna: yotoqxona uchun oy shaklidagi chiroq.",
        variants: [{ label: "15 sm", price: 160_000, stock: 6 }],
      },
    ],
  },
  {
    slug: "texnika",
    name: "Texnika",
    products: [
      {
        slug: "soch-feni",
        name: "Soch feni",
        description: "Namuna: uy uchun soch feni.",
        variants: [{ label: "Pushti", price: 450_000, stock: 4 }],
      },
    ],
  },
  {
    slug: "qadoq",
    name: "Qadoq",
    products: [
      {
        slug: "sovga-qutisi",
        name: "Sovg'a qutisi",
        description: "Namuna: o'zingiz yig'gan to'plam uchun lentali quti.",
        inSetBuilder: false,
        isGiftBox: true,
        // A placeholder price until the owner names the real one.
        variants: [{ label: "Lenta bilan", price: 45_000, stock: 100 }],
      },
    ],
  },
];

/** The hidden product has no photo of its own, which shows the placeholder. */
const samplePhoto = (category: string, product: string) =>
  product === "mini-atirlar-toplami"
    ? `/placeholders/${category}.svg`
    : `/namuna/${product}.webp`;

const everyDay = { open: "09:00", close: "21:00" };

const sampleWorkingHours: WorkingHours = {
  mon: everyDay,
  tue: everyDay,
  wed: everyDay,
  thu: everyDay,
  fri: everyDay,
  sat: everyDay,
  sun: everyDay,
};

/**
 * Adds only what is missing, matched by slug. Rows that already exist are left
 * alone, so running it again neither duplicates nor resets edited data.
 */
export async function seed(
  db: PgDatabase<NodePgQueryResultHKT, typeof schema>,
): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed sample data when NODE_ENV=production");
  }

  await db.transaction(async (tx) => {
    await tx
      .insert(schema.categories)
      .values(
        catalog.map(({ slug, name }, index) => ({
          slug,
          name,
          sortOrder: index,
        })),
      )
      .onConflictDoNothing({ target: schema.categories.slug });

    const categoryRows = await tx
      .select({ id: schema.categories.id, slug: schema.categories.slug })
      .from(schema.categories);
    const categoryIds = new Map(categoryRows.map((row) => [row.slug, row.id]));

    for (const category of catalog) {
      const categoryId = categoryIds.get(category.slug);
      if (categoryId === undefined) {
        throw new Error(`Category was not created: ${category.slug}`);
      }

      for (const product of category.products) {
        const { variants, ...values } = product;
        const [created] = await tx
          .insert(schema.products)
          .values({ ...values, categoryId })
          .onConflictDoNothing({ target: schema.products.slug })
          .returning({ id: schema.products.id });
        if (!created) continue;

        await tx.insert(schema.productVariants).values(
          variants.map((variant, index) => ({
            ...variant,
            productId: created.id,
            sortOrder: index,
          })),
        );
        await tx.insert(schema.productImages).values({
          productId: created.id,
          path: samplePhoto(category.slug, product.slug),
          alt: `${product.name} (namuna surat)`,
        });
      }
    }

    // The row itself comes from a migration; fill only what is still empty.
    const settings = schema.storeSettings;
    await tx.update(settings).set({
      phone: sql`coalesce(${settings.phone}, ${"+998 00 000 00 00"})`,
      workingHours: sql`coalesce(${settings.workingHours}, ${JSON.stringify(sampleWorkingHours)}::jsonb)`,
    });
  });
}
