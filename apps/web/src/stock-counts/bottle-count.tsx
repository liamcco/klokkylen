import { useId, useState } from "react";
import type { Product } from "@klokkylen/contracts/catalogue";
import type { CountableBottle, ExpectedBottle } from "@klokkylen/contracts/stock-counts";
import { formatPrice } from "~/catalogue/format";
import { bottleLabel, fillPercent, formatCentilitres } from "~/liquor/format";
import { Button } from "~/shared/ui/button";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { fillMillilitres } from "./count-review";

export function BottleFill({ remainingMl, volumeMl }: { remainingMl: number; volumeMl: number }) {
  if (remainingMl < 0) return <span className="font-medium text-destructive">{formatCentilitres(remainingMl)} · Negativt saldo</span>;
  return <>{fillPercent(remainingMl, volumeMl)} % ({formatCentilitres(remainingMl)})</>;
}

function FillSlider({ label, percent, minimum, onChange }: {
  label: string;
  percent: number;
  minimum: number;
  onChange: (percent: number) => void;
}) {
  const id = useId();
  return <div className="grid min-w-0 gap-1">
    <label htmlFor={id} className="text-sm">{label} <span className="tabular-nums">{percent} %</span></label>
    <input id={id} type="range" className="h-9 w-full accent-primary"
      min={minimum} max={100} step={10} value={percent}
      aria-valuetext={percent + " procent"} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
  </div>;
}

export function BottleCountRow({ bottle, remainingMl, onCount, onRemove }: {
  bottle: CountableBottle | ExpectedBottle;
  remainingMl?: number;
  onCount: (remainingMl: number) => void;
  onRemove?: () => void;
}) {
  const [estimate, setEstimate] = useState<number | null>(null);
  const savedPercent = remainingMl === undefined ? 50 : Math.round(fillPercent(remainingMl, bottle.volumeMl) / 10) * 10;
  const percent = estimate ?? savedPercent;
  return <li className="grid gap-2 py-3">
    <div>
      <p className="font-semibold">{bottle.productName} · {bottleLabel(bottle.bottleId)}</p>
      <p className="text-sm text-muted-foreground">
        {"remainingMl" in bottle ? <>Förväntat <BottleFill remainingMl={bottle.remainingMl} volumeMl={bottle.volumeMl} /></>
          : formatCentilitres(bottle.volumeMl)}
        {remainingMl !== undefined && <> · Räknat <BottleFill remainingMl={remainingMl} volumeMl={bottle.volumeMl} /></>}
      </p>
    </div>
    <FillSlider label="Uppskattad fyllnad" minimum={0} percent={percent} onChange={setEstimate} />
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" className="h-11" onClick={() => {
        onCount(fillMillilitres(bottle.volumeMl, percent));
        setEstimate(null);
      }}>Bekräfta fyllnad</Button>
      <Button type="button" variant="outline" className="h-11" onClick={() => { onCount(0); setEstimate(null); }}>Slut</Button>
      {onRemove && <Button type="button" variant="ghost" className="h-11" onClick={() => {
        onRemove();
        setEstimate(null);
      }}>Ta bort uppskattning</Button>}
    </div>
  </li>;
}

export function FoundBottleEntry({ products, onAdd }: {
  products: Product[];
  onAdd: (productId: string, remainingMl: number) => void;
}) {
  const id = useId();
  const [productId, setProductId] = useState("");
  const [percent, setPercent] = useState(100);
  const product = products.find(({ id }) => id === productId);
  return <fieldset className="grid gap-2 rounded-lg border p-3">
    <legend className="px-1 font-semibold">Lägg till hittad flaska</legend>
    <label htmlFor={id} className="text-sm font-medium">Spritprodukt</label>
    <NativeSelect id={id} className="w-full" value={productId} onChange={(event) => setProductId(event.target.value)}>
      <NativeSelectOption value="">Välj produkt</NativeSelectOption>
      {products.map(({ id, name, volumeMl }) => <NativeSelectOption key={id} value={id}>
        {name} · {formatCentilitres(volumeMl ?? 0)}
      </NativeSelectOption>)}
    </NativeSelect>
    {product?.volumeMl && <>
      <FillSlider label="Uppskattad fyllnad" minimum={10} percent={percent} onChange={setPercent} />
      <p className="text-sm text-muted-foreground">
        {product.purchasePriceMinor == null ? "Förvalt inköpspris saknas. Flaskan värderas till 0 kr."
          : <>Förvalt inköpspris {formatPrice(product.purchasePriceMinor)} per flaska</>}
      </p>
    </>}
    <Button type="button" variant="outline" className="h-11 w-fit" disabled={!product?.volumeMl} onClick={() => {
      if (!product?.volumeMl) return;
      onAdd(product.id, Math.max(1, fillMillilitres(product.volumeMl, percent)));
      setProductId("");
      setPercent(100);
    }}>Lägg till flaska</Button>
  </fieldset>;
}
