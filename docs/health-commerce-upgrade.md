# Prakritify Health Commerce Upgrade

## Example product JSON

```json
{
  "title": "Gluco Balance Advanced",
  "description": "Daily diabetes and metabolic support formulation.",
  "category": "Medicines",
  "conditions": ["diabetes", "blood pressure"],
  "symptoms": ["fatigue", "high sugar", "frequent urination"],
  "benefits": [
    "supports blood sugar control",
    "helps reduce fatigue",
    "daily metabolic wellness"
  ],
  "healthCategoryId": "hc_diabetes_care",
  "isDoctorRecommended": true,
  "isClinicallyTested": true,
  "priorityScore": 92,
  "popularityScore": 78,
  "composition": "Berberine, Chromium Picolinate, Gymnema",
  "medicalInfo": {
    "dosage": ["1 tablet after breakfast", "1 tablet after dinner"],
    "warnings": ["Consult physician if pregnant", "Monitor glucose levels regularly"],
    "sideEffects": ["Mild nausea in first week"]
  },
  "variants": [
    {
      "form": "TABLET",
      "strength": "500mg",
      "packSize": "60 tablets",
      "price": 699,
      "mrp": 899,
      "stock": 140,
      "sku": "GLUCO-BAL-500-60",
      "expiryDate": "2027-12-31T00:00:00.000Z",
      "requiresPrescription": false,
      "isActive": true
    }
  ]
}
```

## Query optimization strategy

- Added `GIN` indexes on `Product.conditions` and `Product.symptoms` for fast array membership search.
- Added compound index `Product(healthCategoryId, priorityScore, popularityScore)` to speed ranked condition feeds.
- Added trust index `Product(isDoctorRecommended, isClinicallyTested)` for trust badge filters.
- Query path uses `variants.some` with active/in-stock/non-expired constraints to avoid showing expired or dead inventory.
- Recommendation endpoint narrows candidate set at DB layer (`hasSome` on conditions/symptoms + category relation) before scoring in memory.
- API supports bounded pagination and cache keys by query payload for hot listing paths.
- Health category endpoints return product counts for efficient homepage concern cards without extra joins per card.
