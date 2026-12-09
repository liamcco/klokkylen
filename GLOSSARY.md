# Klokkylen

Klokkylen tracks drinks kept at Klok and shows members what is available to buy.

## Language

**Stock**

The drinks currently held at Klok, counted together across the fridge and any reserve.

**Stock count (Inventering)**

A count of one or more drinks sold by the can or bottle, including everything found in the fridge and reserve.

**Partial stock count (Delinventering)**

A stock count saved for the drinks already counted, without a zero check.

**Stock count draft (Utkast)**

The one shared, unsaved stock count that admins join and fill in together before finishing it. Newcomers can join for an hour after it opens. After that, they can only remove it.

**Undo finish (Ångra slutförande)**

Withdraws a stock count saved from the draft within two minutes and reopens the draft. A later stock count or a purchase arriving after the count for any of its drinks makes undo unavailable.

**Stock records (Inventeringar och inköp)**

The admin view that brings together saved stock counts and stock purchases.

**Expected stock (Förväntat lager)**

The last counted quantity plus arrivals since that count, or recorded arrivals for a drink that has yet to be counted.

**Empty report**

A member’s report that a drink is gone from both the fridge and the reserve, started with **Inga kvar**. While the report is pending, the drink is marked **Slut** with the label **Rapporterad som slut**.

**Zero check (Nollinventering)**

The final stock count check for uncounted drinks with known expected stock, where the admin records zero or the quantity found. Inactive products are checked only if some stock is expected.

**Inferred sale (Uppskattad försäljning)**

An estimate of sales based on how many fewer cans or bottles were counted than expected.

**Stock purchase (Inköp)**

An itemized record of drinks CSK bought for stock at Klok, including what arrived, when it arrived, and what CSK paid.

**Pant**

The refundable container deposit on eligible drinks, shown separately from the drink price on an Inköp.

**Liquor bottle (spritflaska)**

An individual bottle tracked in **Sprit** as present until it is emptied, regardless of how much liquor remains.

**Equivalent shot (motsvarande snaps)**

The amount of liquor containing as much alcohol as a 4 cl shot at 40% ABV.

**Opening stock (Ingångslager)**

The quantity of a drink already at Klok when tracking starts.

**Stock adjustment (Lagerjustering)**

An increase recorded when a stock count finds more of a drink than expected stock.

**Availability label**

The stock status shown to members for a drink. The Swedish UI labels are **I lager**, **Få kvar**, and **Slut**.

**Shelf**

A visual grouping of drinks in the illustrated fridge by drink category. A shelf has no stock of its own.

**Product catalogue (Produktkatalog)**

The admin list of registered products, including liquor, inactive products, and products with zero stock.

**Tag (Taggar)**

A free-text label that can be shared by products across the catalogue.

**Heart (gillamarkering)**

A member’s reversible like for a drink, set with **Gilla**. Each member has one heart per drink, and it persists across restocks.

**Inactive product (Inaktiv)**

A product the admins don't expect to restock soon. Inactive drinks disappear from the member fridge once their expected stock reaches zero.

**Correction (Korrigering)**

A change to a saved record that keeps the prior values and any recorded reason, and recalculates affected results.

**Bottle status correction**

A correction to the recorded opening or emptying of a liquor bottle. The Swedish actions for undoing these records are **Ångra öppning** and **Ångra tömning**.

**Inventory valuation (Lagervärde)**

The estimated value of stock on hand at purchase cost (**Inköpsvärde**) and at selling prices (**Försäljningsvärde**).

**Inventory history (Historik)**

The timeline of estimated stock quantities and values recalculated from the current records and their effective dates.

**Event log (Händelselogg)**

The list of dated stock, price, and bottle events that links to the underlying records.

**Member**

Anyone signed in to Klokkylen with a CSK Hub account. Members see drink availability.

**Admin**

An active CSK Hub administrator or current member of Sexmästeriet with permission to manage Klokkylen’s catalogue and inventory and view liquor, valuation, and history.

**Hub renewal**

Signing in to CSK Hub again after the Hub token behind a session expires. Admin work waits for it; availability doesn't.

**Wish (Önskemål)**

A member’s suggestion to buy a drink, submitted as a Systembolaget product link through **Önska dryck**. The admin view groups wishes by product and counts distinct members.
