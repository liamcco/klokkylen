import { useRef } from "react";
import type { FridgeDrink } from "@klokkylen/contracts/catalogue";
import { BarcodeCamera } from "~/shared/ui/barcode-camera";
import { findFridgeDrink } from "~/catalogue/api";

export function FridgeScanner({ onMatch }: { onMatch: (drink: FridgeDrink) => void }) {
  const checked = useRef(new Set<string>());
  const lookingUp = useRef(false);

  return <BarcodeCamera onFrame={async (barcode, { signal, stop, showError }) => {
    if (!barcode || lookingUp.current || checked.current.has(barcode)) return;
    lookingUp.current = true;
    checked.current.add(barcode);

    try {
      const drink = await findFridgeDrink(barcode, signal);
      if (signal.aborted) return;
      if (drink) {
        stop();
        onMatch(drink);
      } else {
        showError("Ingen dryck matchar streckkoden.");
      }
    } catch {
      if (!signal.aborted) showError("Kunde inte söka efter drycken. Öppna kameran igen för att försöka på nytt.");
    } finally {
      lookingUp.current = false;
    }
  }} />;
}
