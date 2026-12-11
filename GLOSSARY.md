# Klokkylen

Klokkylen tracks drinks kept at Klok and shows members what is available to buy.

## Language

**Stock**

The drinks currently held at Klok, counted together across the fridge and any reserve.

**Stock count (Inventering)**

A count of one or more drinks sold by the can or bottle, including everything found in the fridge and reserve.

**Partial stock count (Delinventering)**

A stock count saved for the drinks already counted, without a zero check.

**Blind count**

Counting without seeing the expected quantity. Every stock count is a blind count.

**Count review (Granskning)**

The step before saving a stock count where the counter compares counted and expected quantities for each drink.

**Expected stock (Förväntat lager)**

The quantity of a drink that the saved records say should be at Klok at a given time.

**Empty report**

A member’s report that a drink is gone from both the fridge and the reserve, started with **Inga kvar**. While the report is pending, the drink is marked **Slut** with the label **Rapporterad som slut**.

**Zero check (Nollinventering)**

The part of a full stock count's review where each drink with expected stock that wasn't counted is confirmed as zero or given the quantity found. Inactive products are checked only if some stock is expected.

**Count difference (Inventeringsdifferens)**

How much more or less of a drink a stock count found than expected stock. Until sales are recorded in Klokkylen, a shortfall is reported as unrecorded sales.
_Avoid_: Inferred sale, Uppskattad försäljning, Stock adjustment, Lagerjustering

**Stock purchase (Inköp)**

An itemized record of drinks CSK bought for stock at Klok, including what arrived, when it arrived, and what CSK paid.

**Pant**

The refundable container deposit on eligible drinks, shown separately from the drink price on an Inköp.

**Liquor bottle (spritflaska)**

An individual bottle tracked in **Sprit** with how much liquor remains in it, from arrival until it is emptied.

**Opened bottle (Öppnad)**

A liquor bottle someone has started pouring from. It's a status of the bottle, separate from how much remains.

**Standard drink (Standardglas)**

The amount of a drink containing 12 g of alcohol, about 4 cl of liquor at 40% ABV.
_Avoid_: Equivalent shot, motsvarande snaps

**Pour (Shot)**

The fixed amount of liquor poured and priced as one serving of a liquor product.
_Avoid_: Snaps

**Opening stock (Ingångslager)**

The quantity and purchase cost of a drink already at Klok when tracking starts, recorded by its first stock count.

**Purchase cost (Inköpsvärde)**

The value of a drink on hand, averaged over what was paid for it, weighted by quantity. Each liquor bottle keeps its own cost.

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

**Void (Makulera)**

Cancels a saved record by reversing its effect on stock, keeping the record visible with who voided it, when and why. A mistake is fixed by voiding the record and entering it again.
_Avoid_: Correction, Korrigering, delete

**Stock movement (Lagerrörelse)**

One drink's change in stock caused by a saved record, at the record's effective time.

**Waste (Svinn)**

Drinks lost to breakage, spillage or expiry, recorded as they are discovered.

**Representation**

Drinks given away on CSK's behalf, for example at gigs or events.

**Supplier (Leverantör)**

The shop or business a stock purchase was bought from, such as Systembolaget or Coop.

**Inventory valuation (Lagervärde)**

The estimated value of stock on hand at purchase cost (**Inköpsvärde**) and at selling prices (**Försäljningsvärde**).

**Inventory history (Historik)**

The timeline of stock quantities and values at Klok, built from stock movements.

**Record log (Händelser)**

The admin list of every saved and voided record, filterable by kind and drink, from which each record can be opened and voided.
_Avoid_: Event log, Händelselogg, Stock records, Inventeringar och inköp

**Member**

Anyone signed in to Klokkylen with a CSK Hub account. Members see drink availability.

**Admin**

An active CSK Hub administrator or current member of Sexmästeriet with permission to manage Klokkylen’s catalogue and inventory and view liquor, valuation, and history.

**Hub renewal**

Signing in to CSK Hub again after the Hub token behind a session expires. Admin work waits for it; availability doesn't.

**Min level (Miniminivå)**

The stock of a drink at or below which it should be bought.

**Par level (Fyllnadsnivå)**

The stock of a drink wanted after a shopping trip.

**Shopping list (Att köpa)**

The admin's list of what to buy: active drinks at or below their min level, and members' wishes.

**Wish (Önskemål)**

A member’s suggestion to buy a drink, submitted as a Systembolaget product link through **Önska dryck**. The admin view groups wishes by product and counts distinct members.
