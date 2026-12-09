import type { ProductDetails } from "@klokkylen/contracts/catalogue";
import { defaultCanPantMinor } from "@klokkylen/contracts/stock-purchases";

type DemoDrink = Pick<ProductDetails, "name" | "kind" | "shelf" | "container" | "imageUrl"> & {
  volumeMl: number;
  alcoholByVolume: number;
  costMinor: number;
  pantPerCanMinor: number | null;
  targetStock: number;
  source: string;
};

// Image IDs come from the product image links on the corresponding detail pages.
function systembolagetImage(imageId: number) {
  const image = `https://product-cdn.systembolaget.se/productimages/${imageId}/${imageId}_400.webp`;
  return `https://www.systembolaget.se/_next/image/?url=${encodeURIComponent(image)}&w=768&q=75`;
}

function beer(name: string, slug: string, imageId: number, volumeMl: number, alcoholByVolume: number, costMinor: number,
  pantPerCanMinor: number, targetStock: number): DemoDrink {
  return {
    name, kind: "unit", shelf: "beer", container: "can", volumeMl, alcoholByVolume, costMinor,
    pantPerCanMinor, targetStock, imageUrl: systembolagetImage(imageId), source: `https://www.systembolaget.se/produkt/ol/${slug}/`,
  };
}

function cider(name: string, slug: string, imageId: number, volumeMl: number, alcoholByVolume: number, costMinor: number,
  targetStock: number): DemoDrink {
  return {
    name, kind: "unit", shelf: "cider-seltzer", container: "can", volumeMl, alcoholByVolume, costMinor,
    pantPerCanMinor: 200, targetStock, imageUrl: systembolagetImage(imageId),
    source: `https://www.systembolaget.se/produkt/cider-blanddrycker/${slug}/`,
  };
}

function soda(name: string, slug: string, listedPriceMinor: number, targetStock: number): DemoDrink {
  return {
    name, kind: "unit", shelf: "alcohol-free", container: "can", volumeMl: 330, alcoholByVolume: 0,
    costMinor: listedPriceMinor - defaultCanPantMinor, pantPerCanMinor: defaultCanPantMinor, targetStock, imageUrl: null,
    source: `https://www.ica.se/catering/ica-kvantum-mall-of-scandinavia-1004581/dryck/${slug}/`,
  };
}

function liquor(name: string, slug: string, imageId: number, volumeMl: number, alcoholByVolume: number,
  costMinor: number, targetStock: number): DemoDrink {
  return {
    name, kind: "liquor", shelf: null, container: null, volumeMl, alcoholByVolume, costMinor,
    pantPerCanMinor: null, targetStock, imageUrl: systembolagetImage(imageId),
    source: `https://www.systembolaget.se/produkt/sprit/${slug}/`,
  };
}

// Retail listings checked on 2026-12-07. All amounts are in öre.
export const demoCatalogue = [
  beer("Norrlands Guld Export", "norrlands-guld-141232", 65773391, 500, 5.3, 1620, 200, 18),
  beer("Mariestads Export", "mariestads-export-120335", 65394425, 330, 5.3, 1450, 200, 15),
  beer("Pistonhead Regular Lager", "pistonhead-1204415", 54346946, 330, 4, 990, 200, 13),
  beer("Gränges Original Lager", "granges-147532", 62098835, 500, 4.5, 1290, 200, 12),
  beer("Eriksberg", "eriksberg-158435", 61404219, 330, 5.3, 1390, 200, 12),
  beer("Pistonhead Kustom Lager", "pistonhead-145414", 586898, 330, 4.9, 1190, 100, 11),
  beer("S:t Eriks Bryggeri Helgon Lager", "s-t-eriks-bryggeri-471935", 66014938, 330, 4.3, 1090, 200, 9),
  beer("Omnipollo Sundbybergs IPA", "omnipollo-142535", 63045060, 330, 5.9, 3390, 200, 6),
  beer("Tofta DDH IPA", "tofta-3359815", 53537025, 330, 6.3, 3170, 100, 4),
  cider("Somersby Pear Cider", "somersby-182435", 62239878, 330, 4.5, 1590, 12),
  cider("Briska Fläder", "briska-181235", 65945908, 330, 4.5, 1650, 8),
  cider("Kopparberg Cider Apple", "kopparberg-cider-182832", 61555722, 500, 7, 2090, 8),
  cider("Somersby Strawberry & Lime", "somersby-148635", 62239839, 330, 4.5, 1590, 7),
  cider("Bambus Sour & Dry Apple", "bambus-122135", 63024770, 330, 4.5, 1540, 6),
  cider("Cid Kaktus/Lime", "cid-kaktus-lime-174135", 65942228, 330, 4.5, 1550, 5),
  soda("Coca-Cola", "coca-cola", 1136, 14),
  soda("Coca-Cola Zero", "cola-zero", 1136, 14),
  soda("Fanta Orange", "fanta-33cl", 1136, 10),
  soda("Sprite", "sprite-33cl", 1136, 8),
  soda("Sprite Zero", "sprite-zero-33cl", 1136, 8),
  liquor("O.P. Anderson Aquavit", "o-p-anderson-aquavit-4201", 92, 700, 40, 29900, 4),
  liquor("Skåne Akvavit", "skane-akvavit-8401", 638385, 700, 38, 27500, 3),
  liquor("Gammal Norrlands Akvavit", "gammal-norrlands-22102", 65870333, 500, 37.5, 24700, 2),
  liquor("Hallands Fläder", "hallands-flader-701", 20, 700, 38, 27900, 2),
  liquor("Aalborg Taffel Akvavit", "aalborg-8120101", 56583547, 700, 41, 30500, 2),
  liquor("Carlshamns Flaggpunsch", "carlshamns-58802", 9050, 500, 26, 19900, 4),
  liquor("Cederlunds Caloric Punsch", "cederlunds-59202", 535, 350, 26, 12900, 2),
];
