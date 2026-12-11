// Run with playwright-cli run-code against a signed-in app backed by a disposable database.
async (page) => {
  const origin = new URL(page.url()).origin;
  const name = "Redo drink " + crypto.randomUUID();
  const supplierName = "Redo supplier " + crypto.randomUUID();
  const effectiveAt = new Date(Math.floor((Date.now() - 60_000) / 60_000) * 60_000 + 1234).toISOString();
  const api = async (path, data) => {
    const url = origin + "/api" + path;
    const response = data ? await page.request.post(url, { data }) : await page.request.get(url);
    if (!response.ok()) throw new Error(path + " returned " + response.status() + " " + await response.text());
    return response.json();
  };

  const { id: productId } = await api("/products", {
    name, kind: "unit", container: "can", shelf: "beer", barcodes: [],
    initialPrice: { effectiveDate: "2025-01-01", amountMinor: 2500 },
  });
  const purchase = await api("/stock-purchases", {
    effectiveAt, supplier: { name: supplierName }, lines: [{ productId, quantity: 7, netAmountMinor: 8400 }],
  });
  const count = await api("/stock-counts", { effectiveAt, partial: true, items: [{ productId, quantity: 5 }] });
  await page.goto(origin + "/admin/records");
  await page.getByRole("combobox", { name: "Dryck", exact: true }).selectOption(productId);

  async function voidAndRedo(recordName, recordId) {
    await page.getByRole("button", { name: recordName }).click();
    await page.getByRole("button", { name: "Makulera och gör om", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "Makulera och gör om?" });
    await confirm.getByLabel("Anledning").fill("Testar att göra om");
    await confirm.getByRole("button", { name: "Makulera och gör om", exact: true }).click();
    await confirm.waitFor({ state: "hidden" });
    const saved = await api("/records/" + recordId);
    if (saved.status !== "void" || saved.voidReason !== "Testar att göra om") {
      throw new Error("The original record was not voided with its reason.");
    }
  }

  await voidAndRedo(new RegExp(supplierName), purchase.id);
  const receipt = page.getByRole("dialog", { name: "Registrera inköp" });
  if (await receipt.getByLabel("Leverantör").inputValue() !== supplierName ||
      await receipt.getByLabel("Antal", { exact: true }).inputValue() !== "7") {
    throw new Error("The replacement receipt did not restore the supplier and quantity.");
  }
  const replacementPurchase = page.waitForResponse(response =>
    response.url().endsWith("/api/stock-purchases") && response.request().method() === "POST");
  await receipt.getByRole("button", { name: "Spara inköp" }).click();
  const purchaseResponse = await replacementPurchase;
  if (!purchaseResponse.ok()) throw new Error(await purchaseResponse.text());
  const savedPurchase = await purchaseResponse.json();
  if (savedPurchase.id === purchase.id || savedPurchase.effectiveAt !== effectiveAt || savedPurchase.supplier?.id !== purchase.supplier.id ||
      savedPurchase.lines[0]?.quantity !== 7 || savedPurchase.lines[0]?.netAmountMinor !== 8400) {
    throw new Error("The replacement receipt changed the supplier or its line.");
  }

  await page.goto(origin + "/admin/records");
  await page.getByRole("combobox", { name: "Dryck", exact: true }).selectOption(productId);
  await voidAndRedo(/^Inventering Gäller/, count.id);
  const countForm = page.getByRole("dialog", { name: "Ny inventering" });
  if (await countForm.getByLabel("Antal för " + name).inputValue() !== "5") {
    throw new Error("The replacement count did not restore the observed quantity.");
  }
  await countForm.getByRole("button", { name: "Granska delinventering" }).click();
  const replacementCount = page.waitForResponse(response =>
    response.url().endsWith("/api/stock-counts") && response.request().method() === "POST");
  await countForm.getByRole("button", { name: "Spara delinventering" }).click();
  const countResponse = await replacementCount;
  if (!countResponse.ok()) throw new Error(await countResponse.text());
  const savedCount = await countResponse.json();
  if (savedCount.id === count.id || savedCount.effectiveAt !== effectiveAt || savedCount.items[0]?.quantity !== 5 || savedCount.items[0]?.expectedQuantity !== 7) {
    throw new Error("The replacement count did not keep the original time and save against the replacement purchase.");
  }
}
