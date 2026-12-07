import type { ProductDetails } from "../../../../shared/catalogue";
import { defaultCanPantMinor } from "../../../../shared/shipments";

type DemoDrink = Pick<ProductDetails, "name" | "kind" | "shelf" | "container"> & {
  volumeMl: number;
  alcoholByVolume: number;
  costMinor: number;
  pantPerCanMinor: number | null;
  targetStock: number;
  source: string;
};

function beer(name: string, slug: string, volumeMl: number, alcoholByVolume: number, costMinor: number,
  pantPerCanMinor: number, targetStock: number): DemoDrink {
  return {
    name, kind: "unit", shelf: "beer", container: "can", volumeMl, alcoholByVolume, costMinor,
    pantPerCanMinor, targetStock, source: `https://www.systembolaget.se/produkt/ol/${slug}/`,
  };
}

function cider(name: string, slug: string, volumeMl: number, alcoholByVolume: number, costMinor: number,
  targetStock: number): DemoDrink {
  return {
    name, kind: "unit", shelf: "cider-seltzer", container: "can", volumeMl, alcoholByVolume, costMinor,
    pantPerCanMinor: 200, targetStock,
    source: `https://www.systembolaget.se/produkt/cider-blanddrycker/${slug}/`,
  };
}

function soda(name: string, slug: string, listedPriceMinor: number, targetStock: number): DemoDrink {
  return {
    name, kind: "unit", shelf: "alcohol-free", container: "can", volumeMl: 330, alcoholByVolume: 0,
    costMinor: listedPriceMinor - defaultCanPantMinor, pantPerCanMinor: defaultCanPantMinor, targetStock,
    source: `https://www.ica.se/catering/ica-kvantum-mall-of-scandinavia-1004581/dryck/${slug}/`,
  };
}

function liquor(name: string, slug: string, alcoholByVolume: number, costMinor: number, targetStock: number): DemoDrink {
  return {
    name, kind: "liquor", shelf: null, container: null, volumeMl: 700, alcoholByVolume, costMinor,
    pantPerCanMinor: null, targetStock, source: `https://www.systembolaget.se/produkt/sprit/${slug}/`,
  };
}

// Retail listings checked on 2026-12-07. All amounts are in öre.
export const demoCatalogue = [
  beer("Norrlands Guld Export", "norrlands-guld-141232", 500, 5.3, 1620, 200, 18),
  beer("Mariestads Export", "mariestads-export-120335", 330, 5.3, 1450, 200, 15),
  beer("Pistonhead Regular Lager", "pistonhead-1204415", 330, 4, 990, 200, 13),
  beer("Gränges Original Lager", "granges-147532", 500, 4.5, 1290, 200, 12),
  beer("Eriksberg", "eriksberg-158435", 330, 5.3, 1390, 200, 12),
  beer("Pistonhead Kustom Lager", "pistonhead-145414", 330, 4.9, 1190, 100, 11),
  beer("S:t Eriks Bryggeri Helgon Lager", "s-t-eriks-bryggeri-471935", 330, 4.3, 1090, 200, 9),
  beer("Omnipollo Sundbybergs IPA", "omnipollo-142535", 330, 5.9, 3390, 200, 6),
  beer("Tofta DDH IPA", "tofta-3359815", 330, 6.3, 3170, 100, 4),
  cider("Somersby Pear Cider", "somersby-182435", 330, 4.5, 1590, 12),
  cider("Briska Fläder", "briska-181235", 330, 4.5, 1650, 8),
  cider("Kopparberg Cider Apple", "kopparberg-cider-182832", 500, 7, 2090, 8),
  cider("Somersby Strawberry & Lime", "somersby-148635", 330, 4.5, 1590, 7),
  cider("Bambus Sour & Dry Apple", "bambus-122135", 330, 4.5, 1540, 6),
  cider("Cid Kaktus/Lime", "cid-kaktus-lime-174135", 330, 4.5, 1550, 5),
  soda("Coca-Cola", "coca-cola", 1136, 14),
  soda("Coca-Cola Zero", "cola-zero", 1136, 14),
  soda("Fanta Orange", "fanta-33cl", 1136, 10),
  soda("Sprite", "sprite-33cl", 1136, 8),
  soda("Sprite Zero", "sprite-zero-33cl", 1136, 8),
  liquor("Absolut Vodka", "absolut-vodka-8801", 40, 25300, 4),
  liquor("Beefeater London Dry Gin", "beefeater-3901", 40, 26000, 4),
  liquor("Bacardi Carta Blanca", "bacardi-55901", 37.5, 26300, 3),
  liquor("Captain Morgan Spiced Gold", "captain-morgan-37001", 35, 26500, 3),
  liquor("Jameson", "jameson-49801", 40, 30900, 3),
  liquor("Jägermeister", "jagermeister-74901", 35, 30900, 3),
  liquor("Jack Daniel's", "jack-daniels-58501", 40, 34900, 2),
];
