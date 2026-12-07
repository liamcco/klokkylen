import { Link } from "@tanstack/react-router";
import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { Button, buttonVariants } from "~/shared/ui/button";
import { CountForm } from "./count-form";
import { CountHistory } from "./count-history";

export function StockCountPage() {
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <main className="page-shell max-w-[56rem]">
      <header className="mb-6">
        <nav aria-label="Navigation" className="mb-2 flex flex-wrap gap-x-4">
          <Link to="/" className={buttonVariants({ variant: "link", className: "px-0" })}>
            <ArrowLeft data-icon="inline-start" /> Klokkylen
          </Link>
          <Link to="/admin/products" className={buttonVariants({ variant: "link", className: "px-0" })}>
            Product catalogue
          </Link>
          <Link to="/admin/shipments" className={buttonVariants({ variant: "link", className: "px-0" })}>
            Shipments
          </Link>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>Stock counts</h1>
          <Button type="button" disabled={creating} onClick={() => setCreating(true)}>
            <Plus data-icon="inline-start" /> New stock count
          </Button>
        </div>
      </header>
      <div className="grid gap-6">
        {creating && <CountForm onCancel={() => setCreating(false)} onSave={(id) => {
          setCreating(false);
          setSelected(id);
        }} />}
        <CountHistory selected={selected} select={setSelected} />
      </div>
    </main>
  );
}
