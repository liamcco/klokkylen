import type { ProductDetails } from "@klokkylen/contracts/catalogue";

type ReferenceProduct = Pick<ProductDetails, "name" | "kind" | "shelf" | "container" | "volumeMl" | "alcoholByVolume" | "productUrl"> & {
  /** Systembolaget's price excluding pant, in öre. */
  purchasePriceMinor: number;
  imageId: number;
};

// Image IDs come from the product image links on each Systembolaget product page. Checked on 2026-12-11.
export function systembolagetImage(imageId: number) {
  const image = `https://product-cdn.systembolaget.se/productimages/${imageId}/${imageId}_400.webp`;
  return `https://www.systembolaget.se/_next/image/?url=${encodeURIComponent(image)}&w=768&q=75`;
}

function can(name: string, group: string, slug: string, shelf: "beer" | "cider-seltzer", imageId: number,
  alcoholByVolume: number, purchasePriceMinor: number): ReferenceProduct {
  return {
    name, kind: "unit", shelf, container: "can", volumeMl: 330, alcoholByVolume, purchasePriceMinor, imageId,
    productUrl: `https://www.systembolaget.se/produkt/${group}/${slug}/`,
  };
}

function bottle(name: string, slug: string, imageId: number, alcoholByVolume: number, purchasePriceMinor: number): ReferenceProduct {
  return {
    name, kind: "liquor", shelf: null, container: null, volumeMl: 700, alcoholByVolume, purchasePriceMinor, imageId,
    productUrl: `https://www.systembolaget.se/produkt/sprit/${slug}/`,
  };
}

/** The drinks the club buys most often, from Systembolaget. Barcodes are left for scanning in the catalogue. */
export const referenceCatalogue: ReferenceProduct[] = [
  can("Ey'Bro", "ol", "eybro-143215", "beer", 24463370, 5, 1070),
  can("Eriksberg Karaktär", "ol", "eriksberg-8993715", "beer", 25149191, 5.4, 1420),
  can("Cid Kaktus/Lime", "cider-blanddrycker", "cid-kaktus-lime-174115", "cider-seltzer", 637035, 4.5, 1550),
  can("A Ship Full of IPA", "ol", "brutal-brewing-8313035", "beer", 60583315, 5.8, 1690),
  can("Norrlands Guld Export", "ol", "norrlands-guld-141215", "beer", 805587, 5.3, 1320),
  can("Melleruds Paradpilsner", "ol", "melleruds-paradpilsner-148415", "beer", 3999412, 6, 1590),
  bottle("O.P. Anderson Aquavit", "o-p-anderson-aquavit-4201", 92, 40, 29900),
  bottle("Skåne Akvavit", "skane-akvavit-8401", 638385, 38, 27500),
  bottle("Hallands Fläder", "hallands-flader-701", 20, 38, 27900),
];
