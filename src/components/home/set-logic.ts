/** The drawing gets crowded with more. */
export const MAX_SET_ITEMS = 6;
export const MAX_GREETING = 90;

/** The categories the home page knows by name; the shop can have others too. */
export const FLOWERS = "gullar";
export const PERFUMES = "atirlar";
export const COSMETICS = "kosmetika";
export const CHOCOLATE = "shokoladlar";

/** Only flowers stand tall, behind everything else. */
export const isTall = (category: string) => category === FLOWERS;

function spread(count: number, from: number, to: number): number[] {
  if (count === 1) return [(from + to) / 2];
  return Array.from(
    { length: count },
    (_, index) => from + ((to - from) * index) / (count - 1),
  );
}

/** Where the middle of each item stands, in percent of the box width. */
export function boxPositions(categories: string[]): number[] {
  const tallCount = categories.filter(isTall).length;
  const smallCount = categories.length - tallCount;

  const tall =
    tallCount === 1
      ? [smallCount > 0 ? 33 : 50]
      : spread(tallCount, 26, smallCount > 0 ? 68 : 74);
  const small =
    tallCount > 0
      ? smallCount === 1
        ? [72]
        : spread(smallCount, smallCount > 2 ? 22 : 55, 83)
      : smallCount === 2
        ? [34, 66]
        : spread(smallCount, 20, 80);

  return categories.map(
    (category) => (isTall(category) ? tall : small).shift() ?? 50,
  );
}

/** Nothing in the box costs nothing; the box is paid for with its first item. */
export function setTotal(prices: number[], boxPrice = 0): number {
  if (prices.length === 0) return 0;
  return prices.reduce((sum, price) => sum + price, boxPrice);
}

export type Hint =
  | "saved"
  | "full"
  | "startWithFlowers"
  | "start"
  | "addFlowers"
  | "addChocolate"
  | "addPerfume"
  | "addCosmetics"
  | "writeGreeting"
  | "ready";

export function nextHint({
  saved,
  inBox,
  available,
  greeting,
}: {
  saved: boolean;
  /** The category of every item in the box. */
  inBox: string[];
  /** The categories that can be chosen from. */
  available: string[];
  greeting: string;
}): Hint {
  const missing = (category: string) =>
    available.includes(category) && !inBox.includes(category);

  if (saved) return "saved";
  if (inBox.length === 0) {
    return available.includes(FLOWERS) ? "startWithFlowers" : "start";
  }
  if (inBox.length >= MAX_SET_ITEMS) return "full";
  if (missing(FLOWERS)) return "addFlowers";
  if (missing(CHOCOLATE)) return "addChocolate";
  if (missing(PERFUMES)) return "addPerfume";
  if (missing(COSMETICS)) return "addCosmetics";
  return greeting.trim() === "" ? "writeGreeting" : "ready";
}
