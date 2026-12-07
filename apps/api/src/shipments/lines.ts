import { eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { ProductDetails } from "../../../../shared/catalogue";
import { maxLiquorBottlesPerEntry } from "../../../../shared/liquor";
import { isShipmentProduct, shipmentUnits } from "../../../../shared/shipments";
import { shipmentLines, shipments } from "../db/schema";
import { RequestError } from "../http-input";
import { reconcileShipmentBottles } from "../liquor/shipment-bottles";
import type { readShipment } from "./input";

type SavedLine = typeof shipmentLines.$inferSelect;
type IncomingLine = Omit<ReturnType<typeof readShipment>["lines"][number], "pantPerCanMinor" | "purchasePriceMinor"> & { pantMinor: number | null };

export function lineDetails({ productId, quantity, unitsPerPack, netAmountMinor, pantMinor, note }: SavedLine | IncomingLine) {
  return { productId, quantity, unitsPerPack, netAmountMinor, pantMinor, note };
}

function matchLines(previous: SavedLine[], lines: IncomingLine[], liquorIds: Set<string>) {
  const available = new Map(previous.map((line) => [line.id, line]));
  const matched = lines.map(({ id }) => {
    if (!id) return undefined;
    const line = available.get(id);
    if (!line) throw new RequestError("Choose each existing receipt line at most once.");
    available.delete(id);
    return line;
  });

  for (const productId of liquorIds) {
    const idless = lines.filter((line) => line.id === undefined && line.productId === productId);
    const candidates = [...available.values()].filter((line) => line.productId === productId);
    if (!idless.length || !candidates.length || (idless.length === 1 && candidates.length === 1)) continue;
    const facts = (rows: (SavedLine | IncomingLine)[]) => rows.map((line) => JSON.stringify(lineDetails(line))).sort();
    if (JSON.stringify(facts(idless)) !== JSON.stringify(facts(candidates))) {
      throw new RequestError("Reload the shipment before correcting duplicate liquor lines.", 409);
    }
  }

  // Older clients omit line IDs. Match unchanged receipt facts before matching other lines of the same product.
  for (const exact of [true, false]) {
    lines.forEach((line, position) => {
      if (line.id !== undefined || matched[position]) return;
      const match = [...available.values()].find((candidate) => candidate.productId === line.productId &&
        (!exact || JSON.stringify(lineDetails(candidate)) === JSON.stringify(lineDetails(line))));
      if (!match) return;
      available.delete(match.id);
      matched[position] = match;
    });
  }
  return matched.map((line, position) => line?.productId === lines[position]?.productId ? line : undefined);
}

export async function saveLines(
  db: PostgresJsDatabase,
  shipment: typeof shipments.$inferSelect,
  previous: SavedLine[],
  lines: IncomingLine[],
  products: Map<string, Pick<ProductDetails, "kind" | "container">>,
  reason: string,
  accountId: string | null,
) {
  const isLiquor = (line: { productId: string }) => products.get(line.productId)?.kind === "liquor";
  const liquorUnits = lines.filter(isLiquor).reduce((count, line) => count + shipmentUnits(line), 0);
  const previousLiquorUnits = previous.filter(isLiquor).reduce((count, line) => count + shipmentUnits(line), 0);
  if (liquorUnits > Math.max(maxLiquorBottlesPerEntry, previousLiquorUnits)) {
    throw new RequestError(`A shipment can contain up to ${maxLiquorBottlesPerEntry} liquor bottles.`);
  }

  const matched = matchLines(previous, lines, new Set(lines.filter(isLiquor).map(({ productId }) => productId)));
  if (lines.some((line, position) => !matched[position] && !isShipmentProduct(products.get(line.productId)!))) {
    throw new RequestError("Välj en registrerad burk eller spritprodukt för varje ny kvittorad.");
  }
  const retainedIds = new Set(matched.map((line) => line?.id));
  for (const line of previous) {
    if (retainedIds.has(line.id)) continue;
    if (isLiquor(line)) await reconcileShipmentBottles(db, line, shipment.arrivedAt, reason, accountId, 0);
    await db.delete(shipmentLines).where(eq(shipmentLines.id, line.id));
  }
  // Move retained lines out of the submitted positions while applying reorders.
  if (previous.length) {
    const offset = Math.max(lines.length, previous.at(-1)!.position + 1);
    await db.update(shipmentLines).set({ position: sql`${shipmentLines.position} + ${offset}` })
      .where(eq(shipmentLines.shipmentId, shipment.id));
  }

  for (const [position, line] of lines.entries()) {
    const values = { ...lineDetails(line), shipmentId: shipment.id, position };
    const existing = matched[position];
    const [saved] = existing
      ? await db.update(shipmentLines).set(values).where(eq(shipmentLines.id, existing.id)).returning()
      : await db.insert(shipmentLines).values(values).returning();
    if (!saved) throw new Error("Receipt line save returned no record.");
    if (isLiquor(saved)) await reconcileShipmentBottles(db, saved, shipment.arrivedAt, reason, accountId);
  }
}
