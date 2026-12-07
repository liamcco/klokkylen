import { maxStockQuantity } from "../../../../shared/stock-counts";

export type ScannedReceiptLine = {
  description: string;
  quantity: number;
  unitPriceMinor: number;
};

const price = String.raw`\d{1,7}[,.]\d{2}`;
const trailingAmount = new RegExp(String.raw`^(.+?)\s+(-?${price})(?:\s*(?:kr|SEK))?$`, "i");
const quantityAndPrice = new RegExp(String.raw`^(\d+)\s*(?:st\.?\s*)?[x×*]{1,2}\s*(${price})(?:\s*(?:kr|SEK))?$`, "i");
const totalLabel = /^(?:totalt?|summa|att betala|belopp att betala)(?:\s*[:=]?\s*(?:sek|kr))?\s*[:=]?$/i;
const receiptFooter = /^(?:totalt?|summa|att betala|belopp att betala|delsumma|moms|inkl\.?\s*moms|kortköp|kortbetalning|betalat|betalning|kontant)(?:\W|$)/i;

function minor(amount: string) {
  return Number(amount.replace(/[,.]/, ""));
}

// Prototype for Swedish thermal-receipt text. Keep the original OCR output for review.
export function parseSystembolagetReceipt(text: string) {
  const lines = text.split(/\r?\n/).map((line) => line.trim().replace(/\s+/g, " ")).filter(Boolean);
  const merchantIndex = lines.findIndex((line) => /\bsystem\s*bolaget\b/i.test(line));
  const isSystembolaget = merchantIndex !== -1;
  const items: ScannedReceiptLine[] = [];
  const adjustments: string[] = [];
  let totalMinor: number | null = null;

  if (!isSystembolaget) return { isSystembolaget, items, adjustments, totalMinor };

  let inItems = true;
  for (let index = merchantIndex + 1; index < lines.length; index++) {
    const line = lines[index]!;
    const match = trailingAmount.exec(line);
    if (match && totalLabel.test(match[1]!)) totalMinor ??= minor(match[2]!);
    if (receiptFooter.test(line)) inItems = false;
    if (!inItems || !match || quantityAndPrice.test(line)) continue;

    const description = match[1]!;
    const amount = match[2]!;
    if (/\b(?:pant|returglas|rabatt|avrundning)\b/i.test(description) || amount.startsWith("-")) {
      adjustments.push(line);
      continue;
    }
    if (!/\p{L}/u.test(description) || /^(?:system\s*bolaget|kvitto|butik|kassa|org\.?nr|datum|tid|tel(?:efon)?)(?:\W|$)/i.test(description)) continue;

    const inline = /^(.*?)\s+(\d+\s*(?:st\.?\s*)?[x×*].+)$/i.exec(description);
    const quantityLine = inline?.[2] ?? lines[index + 1] ?? "";
    const quantityMatch = quantityAndPrice.exec(quantityLine);
    if (inline && !quantityMatch) continue;

    const quantity = quantityMatch ? Number(quantityMatch[1]) : 1;
    const total = minor(amount);
    const unitPriceMinor = quantityMatch ? minor(quantityMatch[2]!) : total;
    if (quantity < 1 || quantity > maxStockQuantity || total > maxStockQuantity || quantity * unitPriceMinor !== total) continue;
    items.push({ description: inline?.[1] ?? description, quantity, unitPriceMinor });
  }

  return { isSystembolaget, items, adjustments, totalMinor };
}
