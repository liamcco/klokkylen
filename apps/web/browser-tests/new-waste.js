// Run with playwright-cli run-code after opening the signed-in app.
async (page) => {
  const errors = [];
  const recordError = (error) => errors.push(error.message);
  const recordConsole = (message) => {
    if (message.type() === "error") errors.push(message.text());
  };
  page.on("pageerror", recordError);
  page.on("console", recordConsole);

  try {
    await page.goto(new URL("/admin/write-offs", page.url()).href);
    await page.getByRole("button", { name: "Nytt svinn" }).click();
    const dialog = page.getByRole("dialog", { name: "Nytt svinn" });
    const quantity = dialog.getByLabel("Antal");
    await quantity.fill("3", { timeout: 3000 });
    await dialog.getByRole("button", { name: "Lägg till dryck" }).click();
    if (await quantity.count() !== 2 || await quantity.first().inputValue() !== "3") {
      throw new Error("Adding a line changed the existing quantity or failed to add a row.");
    }
    await dialog.getByRole("button", { name: "Ta bort rad 2" }).click();
    if (await quantity.count() !== 1 || await quantity.inputValue() !== "3") {
      throw new Error("Removing a line changed the existing quantity or failed to remove a row.");
    }
  } finally {
    page.off("pageerror", recordError);
    page.off("console", recordConsole);
    if (errors.some((error) => error.includes("Maximum update depth exceeded"))) {
      throw new Error("Nytt svinn: Maximum update depth exceeded");
    }
  }
}
