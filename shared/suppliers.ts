import { isRecordId } from "./http-values";
import { hasFields, isString, type Check } from "./wire-checks";

export const suppliersPath = "/suppliers";
export const maxSupplierNameLength = 80;

export type Supplier = { id: string; name: string };

/** Picks a supplier for an Inköp: an existing one by ID, or a name that is added when it is new (ignoring case). */
export type SupplierChoice = { id: string } | { name: string };

export const isSupplier: Check<Supplier> = (value): value is Supplier =>
  hasFields<Supplier>(value, { id: isRecordId, name: isString });

export function sameSupplierName(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Turns the text typed in a supplier field into a choice: blank is no supplier, a known name picks that supplier. */
export function supplierChoice(text: string, known: readonly Supplier[]): SupplierChoice | null {
  const name = text.trim();
  if (!name) return null;
  const existing = known.find((supplier) => sameSupplierName(supplier.name, name));
  return existing ? { id: existing.id } : { name };
}
