# Klokkylen

Klokkylen tracks drinks kept at Klok and shows members what is available to buy.

## Language

**Stock**

The drinks currently held at Klok, counted together across the fridge and any reserve.

**Stock count**

A physical count of the cans and bottles of a drink at Klok.

**Empty report**

A member’s report that a drink is gone from both the fridge and the reserve. A pending report shows the drink as sold out until an admin resolves it or newer inventory supersedes it.

**Zero check**

The last step of a stock count, where the admin confirms each drink they did not count but whose stock is known, either as gone (0) or with the amount found. Inactive products are included only while expected stock is above zero. In the Swedish UI, this step is called **Nollinventering**.

**Inferred sale**

A decrease from the expected stock to the stock count for a drink sold by the can or bottle.

**Shipment**

An incoming purchase of drinks for Klok with an itemized record of what was bought and for how much. In the Swedish UI, this record is called an **Inköp**.

**Pant**

The refundable container deposit on eligible drinks, shown separately from the drink price on an Inköp.

**Liquor bottle**

An individual bottle tracked as present until it is emptied. A bottle counts as present regardless of how much liquor remains.

**Equivalent shot**

The amount of liquor containing as much alcohol as a 4 cL shot at 40% ABV. Liquor inventory uses full bottles until they are emptied.

**Opening stock**

The first counted quantity of a drink already at Klok when tracking starts.

**Stock adjustment**

An increase recorded when a stock count finds more of a drink than expected stock.

**Availability label**

The member-facing stock state of a drink: In stock, Low stock, or Sold out.

**Shelf**

A visual grouping of drinks in the illustrated fridge by drink category. A shelf has no stock of its own.

**Tag**

A free-text label that can be shared by products across the catalogue. Tag names are unique regardless of letter case.

**Heart**

A member’s reversible preference for a drink. Each member has one heart per drink, and it persists across restocks.

**Inactive product**

A product the admins don't expect to restock soon. It is hidden from members once its stock reaches zero.

**Correction**

A change to a saved record that keeps the prior values and any recorded reason, and recalculates affected results.

**Member**

Anyone signed in to Klokkylen with a CSK Hub account. Members see drink availability.

**Admin**

A member whose CSK Hub `klokkylen-roles` claim contains `klokkyl_admin`: an active Hub administrator or a current member of Sexmästeriet. Admins also see liquor and manage the catalogue, stock counts, shipments, corrections, valuation, and history.

**Hub renewal**

Signing in to CSK Hub again after the Hub token behind a session expires. Admin work waits for it; availability doesn't.

**Wish**

A member’s suggestion to buy a drink, submitted as a Systembolaget product link. Admins see wishes for the same product grouped by the number of distinct members.
