# Discounts Module README

This document explains how the discount engine works and which APIs the main website should use to show discounted prices on products.

## Base URL and Response Shape

- Base API prefix: `/api/v1`
- Most responses are wrapped by the global response interceptor:

```json
{
  "success": true,
  "data": { ... }
}
```

---

## How Discounts Work (Core Rules)

A discount is considered usable only when all conditions pass:

1. `isActive = true`
2. `deletedAt = null`
3. Current time is between `startDate` and `endDate`
4. `usageLimit` is not exceeded
5. `minOrderValue` (if set) is satisfied
6. Scope matches the target (`GLOBAL`, `PRODUCT`, `VARIANT`, or `CATEGORY`)

### Conflict Resolution

If multiple campaigns match the same item:

1. Split into non-stackable and stackable campaigns.
2. For non-stackable campaigns, choose winner by:
   - Higher `priority`
   - Narrower scope rank: `VARIANT > PRODUCT > CATEGORY > GLOBAL`
   - Higher computed savings
   - Earlier `createdAt`
3. For stackable campaigns, apply in the same priority order until no more savings.
4. If both paths exist, engine picks whichever yields higher savings.

### Coupon Interaction

- In checkout summary, campaign discounts are applied first.
- Coupon is applied after discounted subtotal.

---

## Storefront Endpoints (Main Website)

These are the endpoints your website should use.

## 1) Product Listing (PLP)

### GET `/api/v1/products`

Use this for category/search listings. Discount fields are already included in each product.

Important product fields:

- `startingPrice`: base lowest variant price before campaign
- `discountedStartingPrice`: lowest variant price after campaign engine
- `dynamicDiscount`: `startingPrice - discountedStartingPrice`
- `isDiscounted`: boolean for quick UI toggle
- `variants[]` include per-variant pricing details:
  - `originalPrice`
  - `finalPrice`
  - `savingsAmount`
  - `discountPercentage`
  - `isDiscounted`
  - `appliedDiscounts`
  - `limitedTime`
  - `bestDeal`

Suggested PLP UI logic:

- Show `discountedStartingPrice` as primary price when `isDiscounted = true`
- Show `startingPrice` as struck-through compare price
- Show badge from `dynamicDiscount` or `discountPercentage`

---

## 2) Product Detail Page (PDP)

### GET `/api/v1/products/:id`

Use this for a single product detail. Same dynamic pricing fields are returned, including variant-level discount breakdown.

Suggested PDP UI logic:

- Variant selector uses `variants[].finalPrice` as sale price
- Show compare price from `variants[].originalPrice`
- Show offer badge from `variants[].discountPercentage`
- Show campaign chips from `variants[].appliedDiscounts[].name`

---

## 3) Recommendations with Discounted Prices

### GET `/api/v1/products/:id/recommendations?limit=6`

Recommended products also come from product mapping, so discount fields are present and can be rendered exactly like PLP cards.

---

## 4) Direct Variant Price Calculation (Quick Price Check)

### POST `/api/v1/pricing/calculate`

Use for instant recalculation when quantity changes before adding to cart.

Request:

```json
{
  "variantId": "variant_cuid",
  "quantity": 2
}
```

Response data shape:

```json
{
  "variantId": "...",
  "productId": "...",
  "quantity": 2,
  "originalPrice": 499,
  "discountedPrice": 399,
  "totalPrice": 798,
  "totalSavings": 200,
  "appliedDiscounts": [
    {
      "id": "...",
      "name": "Summer Sale",
      "scope": "PRODUCT",
      "type": "PERCENTAGE",
      "value": 20,
      "amount": 200,
      "amountPerUnit": 100,
      "stackable": false,
      "startsAt": "...",
      "endsAt": "...",
      "limitedTime": false
    }
  ],
  "isDiscounted": true
}
```

---

## 5) Cart Price Revalidation

### POST `/api/v1/cart/validate`

Auth required: Bearer JWT (user)

Use before checkout page render (or when cart screen opens) to ensure:

- all items are purchasable
- prices are recomputed with latest campaigns
- totals and savings are correct
- warnings are returned for invalid/expired cases

Response includes:

- `items[]` with original/final unit and line prices
- `pricing.originalSubtotal`
- `pricing.finalSubtotal`
- `pricing.totalSavings`
- `warnings[]`

---

## 6) Checkout Summary (Campaign + Coupon)

### POST `/api/v1/checkout/summary`

Auth required: Bearer JWT (user)

This is the canonical endpoint to compute payable amount.

Request:

```json
{
  "items": [
    { "variantId": "variant_1", "quantity": 1 },
    { "variantId": "variant_2", "quantity": 2 }
  ],
  "couponCode": "WELCOME10",
  "shippingFee": 49
}
```

If `items` is omitted, server uses current user cart items.

Response includes:

- line item pricing with applied campaign discounts
- `pricing.originalSubtotal`
- `pricing.discountedSubtotal`
- `pricing.discountSavings`
- `pricing.couponDiscount`
- `pricing.shippingFee`
- `pricing.finalTotal`
- `coupon.valid` and failure reason when invalid

---

## 7) Active Campaign Feed (Banners/Promo Sections)

### GET `/api/v1/discounts/active`

Use this for homepage promo strips, campaign widgets, and countdown UI.

Returned fields:

- `id`, `name`, `description`
- `scope`, `type`, `value`
- `startsAt`, `endsAt`
- `limitedTime` (true when ending within 48h)

---

## Integration Blueprint for Main Website

1. PLP and search pages: call `GET /products`
2. PDP: call `GET /products/:id`
3. Quantity selector quick preview: call `POST /pricing/calculate`
4. Cart page open/update: call `POST /cart/validate`
5. Checkout summary and coupon: call `POST /checkout/summary`
6. Promo modules and countdowns: call `GET /discounts/active`

---

## Performance Notes

- Active discounts are cached in-memory/redis for 30 seconds.
- Pricing endpoints are safe to call frequently for frontend price freshness.
- Product APIs already include precomputed dynamic fields, so avoid recomputing client-side.

---

## Admin Endpoints (Reference)

These are used by admin panel, not by customer-facing website:

- `POST /api/v1/admin/discounts`
- `GET /api/v1/admin/discounts`
- `GET /api/v1/admin/discounts/:id`
- `PATCH /api/v1/admin/discounts/:id`
- `DELETE /api/v1/admin/discounts/:id`
- `PATCH /api/v1/admin/discounts/:id/activate`
- `PATCH /api/v1/admin/discounts/:id/deactivate`
- `GET /api/v1/admin/discounts/targets/options`

---

## Common Gotchas

1. Showing only `price` from products API will miss campaign display logic. Prefer `discountedStartingPrice` and variant `finalPrice`.
2. Checkout total must come from `/checkout/summary`, not frontend arithmetic.
3. If cart prices look stale, call `/cart/validate` before render.
4. Conflict warnings in admin are advisory; final winning logic is enforced in engine.
