# Shipping Phase 2

Phase 2 adds authenticated shipping serviceability and quote previews. A
quote is not a stock reservation, does not create a shipment, and does not
change the checkout/payment total. The customer shipping charge remains zero;
the quoted courier cost is recorded separately. COD is not offered.
The PIN checker reports prepaid serviceability and, when a warehouse origin
and verified route estimate are available, a transit duration only. It does
not return a rate or delivery date.

## Package planning configuration

Package limits are loaded only when package planning or quote/shipment
operations perform measurements. The PIN-only
`POST /api/v1/shipping/serviceability` path loads the saved address and trusted
warehouse origins, then calls the Delhivery provider directly. It does not load
package maximums, volumetric divisor, packaging overhead, or package-count
configuration.

Set these server environment variables before requesting package plans. There
are no defaults for physical package limits, overhead, or volumetric divisor:

- `SHIPPING_WEIGHT_UNIT=kg`
- `SHIPPING_DIMENSION_UNIT=cm`
- `SHIPPING_MAX_PACKAGE_WEIGHT_KG`
- `SHIPPING_MAX_PACKAGE_LENGTH_CM`
- `SHIPPING_MAX_PACKAGE_WIDTH_CM`
- `SHIPPING_MAX_PACKAGE_HEIGHT_CM`
- `SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG`
- `SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG`
- `SHIPPING_DIMENSION_OVERHEAD_CM`
- `SHIPPING_MAX_PACKAGES_PER_SHIPMENT`

Product measurements are kilograms and centimetres for one complete sellable
unit, excluding outer courier packaging. For a single product/variant
allocation, the conservative plan places identical units in one linear row:
unit weight is multiplied by quantity, packaging weight overhead is added once,
and dimension overhead is applied to both sides of each outer dimension.
Different product, variant, or warehouse allocations remain separate
packages. This plan does not rotate, stack, combine allocations, or optimize
carton packing. Missing/non-positive or unverified measurements,
package-limit violations, and package-count violations fail explicitly.

At the Delhivery API boundary, chargeable kg is converted to integer grams by
rounding upward, except for floating-point values within a small numerical
tolerance of an exact gram, which are treated as that exact gram. This avoids
understating package weight; it is an application policy, not a claimed
Delhivery rounding rule.

`SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG` is an explicit platform configuration,
not inferred from a courier response. Confirm the value against each intended
carrier/account; a future adapter with different billing rules must translate
from normalized package volume and weights without changing the product
measurement contract.

Optional controls:

- `SHIPPING_QUOTE_TTL_MINUTES` (default 10; 1-1440)
- `SHIPPING_PROVIDER_TIMEOUT_MS` (default 5000; 100-30000)
- `DELHIVERY_SERVICEABILITY_REQUEST_BUDGET` (default 4500 per process per
  five-minute window; may be lowered for the account)
- `DELHIVERY_EXPECTED_TAT_REQUEST_BUDGET` (default 750 per process per
  five-minute window)
- `DELHIVERY_RATE_ESTIMATION_REQUEST_BUDGET` (default 50 per process per
  five-minute window)
- `SHIPPING_SCORE_COST_WEIGHT` (default 0.6)
- `SHIPPING_SCORE_ETA_WEIGHT` (default 0.4)
- `SHIPPING_SCORE_PERFORMANCE_WEIGHT` (default 0)

Scoring weights must be non-negative and not all zero. Missing ETA or
historical-performance data is omitted and the remaining available metrics
are reweighted for that candidate. Equal scores are resolved by provider ID.

## Delhivery integration status

The Delhivery adapter has an isolated HTTP boundary, normalized error handling,
server-only token input, configured base URL/environment, and timeout support.
PIN serviceability and read-only Expected TAT are enabled in production:
`GET /c/api/pin-codes/json/?filter_codes=<PIN>`. The adapter accepts only a
valid six-digit Indian PIN, maps the documented `delivery_codes[].postal_code`
fields, and fails closed on malformed or mismatched responses. A route is
serviceable only when prepaid and pickup are supported and `is_oda` is `N`.
COD capability is reported as provider metadata only; the store remains
prepaid-only. Expected TAT is normalized as a duration only; it is not used to
derive a delivery date or customer promise. Production checkout remains disabled.
Production being enabled in the adapter is a technical permission only; it
does not verify that Delhivery has authorized the token or account for
production serviceability.

Customers can use the public, rate-limited
`POST /api/v1/shipping/pincode-serviceability` endpoint from the product and
cart pages. Its request contains only `{ "pinCode": "700012" }`; the server
validates the PIN, sends no customer-supplied measurements, and returns the
normalized provider serviceability record. The adapter caches successful
results for five minutes and coalesces concurrent checks for the same
environment/PIN within one process. The endpoint limiter and cache are
process-local. `DELHIVERY_SERVICEABILITY_REQUEST_BUDGET` configures a
per-process sliding five-minute limit (default 4500; allowed range 1-4500,
matching the documented provider limit). Deployments with multiple server
instances also need a shared rate-limit/cache strategy for both serviceability
and Expected TAT before relying on aggregate request budgets. No deployment
manifest is present to verify whether production runs one or multiple server
instances.

The current official B2C portal entry points are the [B2C API documents](https://one.delhivery.com/developer-portal/documents/b2c/),
[B2C FAQ](https://one.delhivery.com/developer-portal/document/b2c/detail/faq),
and [order tracking API document](https://one.delhivery.com/developer-portal/document/b2c/detail/order-tracking).
The public portal shell is accessible, but the operation schemas require the
account's authenticated portal access.

Delhivery's [Client Developer Portal guide](https://help.delhivery.com/docs/client-developer-portal-1.md)
describes the account portal as the source for exact API URLs, request/response
schemas, and validations. Its [API token guide](https://help.delhivery.com/docs/api-token-generation.md)
describes account-managed token generation and rotation. These public
references do not provide this merchant account's verified request contract.

The adapter prefers the server-only
`DELHIVERY_EXPRESS_STAGING_TOKEN` or
`DELHIVERY_EXPRESS_PRODUCTION_TOKEN` selected by environment. There is no
generic or cross-environment credential fallback: staging requires the staging
token and cannot use the production token. Never print or return these values.
It also reads
`DELHIVERY_EXPRESS_API_ENV`, and the URL variable for the selected environment:
`DELHIVERY_EXPRESS_STAGING_BASE_URL` or
`DELHIVERY_EXPRESS_PRODUCTION_BASE_URL`. Staging may omit its URL and uses the
documented `https://staging-express.delhivery.com` host; production must
explicitly configure its trusted HTTPS URL. Generic and legacy URL settings
are ignored. Generic Delhivery/LTL configuration names are not accepted. Requests use
`Authorization: Token <raw-token>`; whitespace and one existing `Token `
prefix are normalized, while empty or multiply-prefixed values are rejected.
Redirects are disabled, the token is never passed to provider request builders,
and `DELHIVERY_EXPRESS_USERNAME` is not used as an authentication credential.
Environment permissions are operation-specific: serviceability and read-only
Expected TAT are permitted in production. Other operations remain staging-only
or unavailable without separately verified contracts. Tracking has a staging
request builder, but its response mapping remains unsupported.

The adapter constructs documented request shapes for PIN serviceability,
expected TAT, shipping cost, and tracking. Expected TAT is restricted to
production because the portal's staging URLs conflict. The production response
shape has now been observed and is mapped only when `success` is `true` and
`data.tat` is a finite, non-negative number. The adapter returns `{ tatDays }`;
it does not infer a calendar date or whether the days are working or calendar
days. Expected TAT successful reads are cached and coalesced per process for
five minutes and use the configured request budget. Shipping-cost requests
convert explicit chargeable weight to whole grams. Delhivery confirmed the
pre-shipment `ss=Delivered` use, and an approved four-request production
diagnostic has now observed the raw response shape. Rate estimation remains
unavailable because the response semantics are not fully confirmed, the
Delhivery mapper is absent, and the checkout call omits required builder
context. The rate builder also refuses multi-package requests rather than
guessing how Delhivery prices them.

The opt-in read-only diagnostic
`npm --prefix server run delhivery:readonly-diagnostic` requires
`--execute-read-only`,
`--environment production`, an explicit `--operations` selection, and inputs
for those selected operations. It also requires
`DELHIVERY_EXPRESS_API_ENV=production` and the distinct
`DELHIVERY_EXPRESS_PRODUCTION_TOKEN`; unlike application config, the
diagnostic refuses the legacy shared-token fallback. It runs only PIN
serviceability and Expected TAT by default. A separate raw rate diagnostic is
available only with explicit synthetic inputs, Surface mode, `ss=Delivered`,
and `--confirm-pre-shipment-status-verified`. That flag is an operator
attestation, not evidence by itself; the diagnostic was run only after
account confirmation and separate approval. Requests run sequentially without
retries. Response bodies are bounded and redacted before printing.

The official [Expected TAT API document](https://one.delhivery.com/developer-portal/document/b2c/detail/expected-tat-api)
confirms `mot` values `S` (Surface), `E` (Express), and `N` (NDD/Next Day
Delivery). It says TAT is returned as a number of days and starts when the
shipment is handed over to Delhivery. When an expected pickup date is supplied,
the expected delivery date accounts for holidays and moves a holiday/Sunday
date to the next non-holiday. The production response observed for the approved
request was `{"success":true,"msg":"","data":{"tat":6}}`; the mapper validates
the successful envelope and returns `{ "tatDays": 6 }`. The day basis remains
undocumented, and error response schemas remain unverified; malformed or
unsuccessful responses fail closed. No delivery date is derived. The page shows
conflicting staging hosts; only production is permitted for this operation.

The official [Calculate Shipping Cost document](https://one.delhivery.com/developer-portal/document/b2c/detail/calculate-shipping-cost)
documents `GET /api/kinko/v1/invoice/charges/.json`, `md` (`E` or `S`), `ss`
(`Delivered`, `RTO`, or `DTO`), six-digit `o_pin` and `d_pin`, integer `cgm`
in grams, and `pt` (`Pre-paid` or `COD`). It demonstrates Token
authentication. Optional `l`,
`b`, and `h` values are integers, but the page does not specify their units.
The page lists a limit of 50 requests per five minutes per IP and says the
returned charges are approximate. The adapter's request budget is per
process, so it does not enforce an IP-wide cap across multiple processes.
The account confirmed that `ss=Delivered` is supported for pre-shipment
estimates. After separate approval, the following raw diagnostic was executed
once and made four authenticated production GETs. It uses the previously
verified 700012-to-136118 route and synthetic integer-gram weights:

```powershell
npm run delhivery:readonly-diagnostic -- --execute-read-only --environment production --operations rateEstimate --origin-pin 700012 --destination-pin 136118 --transport-mode S --shipment-status Delivered --confirm-pre-shipment-status-verified --weights-grams 250,500,1000,2000
```

All four returned HTTP 200 and a one-record JSON array. The observed fields
included `status`, `zone`, `gross_amount`, `total_amount`, `tax_data`,
`charged_weight`, `divisor`, and `wt_sop_type`. On this route, the returned
`charged_weight` matched each requested `cgm` value, and `divisor` was 5000.
Observed monetary values were:

| `cgm` / `charged_weight` (g) | `gross_amount` | `total_amount` | SGST | CGST |
| ---: | ---: | ---: | ---: | ---: |
| 250 | 55.92 | 65.98 | 5.03 | 5.03 |
| 500 | 55.92 | 65.98 | 5.03 | 5.03 |
| 1000 | 106.72 | 125.92 | 9.60 | 9.60 |
| 2000 | 174.12 | 205.46 | 15.67 | 15.67 |

For these responses, `total_amount` arithmetically equals `gross_amount` plus
the reported SGST and CGST. The response has no currency field; therefore the
currency and whether `total_amount` is the final payable courier amount still
require written account/provider confirmation. These samples do not establish
the contractual meanings of the amount/tax fields, charged-weight calculation,
divisor, weight-tier behavior, or Delhivery's rounding rules. No carrier
rounding rule is inferred from the samples.

The response mapper now validates the captured one-record structure, status,
charged weight, divisor, monetary precision, tax fields, and arithmetic
consistency, and maps `total_amount` as the candidate estimate. Checkout passes
the confirmed request mode/status and uses this mapper through the existing
quote service. Production `rateEstimation` remains gated: after the
currency/amount/tax semantics are confirmed, explicitly configure
`DELHIVERY_RATE_CURRENCY=INR` and
`DELHIVERY_RATE_CONTRACT_VERIFIED=true`. Multi-package checkout uses separate
verified single-piece rate requests for each physical package, using that
package's origin warehouse and chargeable weight; it does not send an
unverified multi-piece shipment or assume multi-piece pricing equals a single
combined rate. Package requests are bounded and processed with limited
concurrency. Package estimates are summed in integer paise, while only
chargeable packages are passed through to the customer. Free-shipping parcel
expense remains absorbed by the business.

The earlier approved serviceability and Expected TAT commands were executed
exactly once, for seven read-only GETs:

```powershell
# Six serviceability GETs
npm --prefix server run delhivery:readonly-diagnostic -- --execute-read-only --environment production --operations serviceability --pins 834001,110001,400001,700001,560001,600001

# One Expected TAT GET
npm --prefix server run delhivery:readonly-diagnostic -- --execute-read-only --environment production --operations expectedTat --origin-pin 700012 --destination-pin 136118 --transport-mode S
```

The six serviceability requests returned HTTP 200 with one matching delivery
record each and empty `remarks`. All six reported `pre_paid=Y`, `cod=Y`,
`pickup=Y`, and `is_oda=N`, and therefore matched the existing prepaid,
pickup, non-ODA serviceability rule:

| PIN | Reported location |
| --- | --- |
| 834001 | Ranchi, Jharkhand |
| 110001 | New Delhi, Delhi |
| 400001 | Mumbai, Maharashtra |
| 700001 | Kolkata, West Bengal |
| 560001 | Bangalore, Karnataka |
| 600001 | Chennai, Tamil Nadu |

The existing serviceability mapper accepts the observed
`delivery_codes[].postal_code` fields, checks the returned PIN against the
request, and preserves prepaid/COD/pickup/ODA values. It does not expose
provider `center` details or use `remarks` to determine serviceability. The
diagnostic now redacts center records and `u` fields before printing.

The Expected TAT request returned HTTP 200 for origin `700012`, destination
`136118`, mode `S`. `700012` was supplied for this approved check; a registered
warehouse origin could not be verified from repository configuration. The
response value `6` is a TAT duration starting at handover according to the
official document; whether it is measured in working or calendar days is not
specified.

The six serviceability requests went to
`https://track.delhivery.com/c/api/pin-codes/json/`; the Expected TAT request
went to
`https://track.delhivery.com/api/dc/expected_tat`. The production-specific
token variable was selected without printing its value; successful HTTP
responses confirmed authentication at the time of that read-only check.

The adapter also constructs the documented tracking request
`GET /api/v1/packages/json/?waybill=<WAYBILL>` in staging, but its response
mapper intentionally returns `SHIPPING_PROVIDER_RESPONSE_UNSUPPORTED` until
the account response schema is verified. Tracking events are not accepted from
that response. Documented RT/RTO status pairs can be retained as a basic
return-to-origin tracking state once provided in a verified normalized event;
this does not trigger refunds or inventory restoration. Shipment creation,
reconciliation, cancellation, rate estimation, and label retrieval remain
unavailable without separately verified response contracts.
Application-facing rate estimation remains disabled; raw rate diagnostics do
not enable or normalize shipping quotes.
Never put Delhivery credentials in client environment variables.

## API

- `POST /api/v1/shipping/serviceability`
- `POST /api/v1/shipping/quotes`
- `POST /api/v1/shipping/pincode-serviceability` (public, PIN-only,
  rate-limited)
- `POST /api/v1/shipping/pincode-transit-estimate` (public product context,
  rate-limited)
- `POST /api/v1/shipping/pincode-transit-estimate/cart` (authenticated current
  cart context, rate-limited)

The transit-estimate endpoints first recheck prepaid serviceability, then
resolve active warehouse inventory and allocation on the server. Product
requests contain only product ID, selected variant ID, and quantity; cart
requests read the authenticated user's current cart. Client measurements,
warehouse IDs, and origin PINs are not accepted. Surface (`S`) is the only
enabled mode. The UI displays `Estimated transit: X days after handover` and
does not convert TAT to a delivery date or promise. When inventory allocates
across warehouses, each warehouse receives a separate estimate; results are
never combined into one duration. Failed TAT calls and unresolved origins do
not change the separately verified PIN serviceability result. No shipping
price is displayed, and checkout remains disabled.

The checkout serviceability and quote endpoints require the existing customer
authentication middleware and are rate limited. The server loads the saved
address and current cart or buy-now product; it does not trust client-supplied
inventory quantities, warehouse allocations, package measurements, or costs.
Quote responses include a server-computed input fingerprint and expiry.
Before later fulfilment, the quote must be current, its fingerprint must
match, inventory must be reallocated from currently available stock, and
route serviceability must be checked again.

Products requiring shipment must use warehouse-managed inventory with an
active warehouse origin. Legacy/untracked physical products currently fail
with `SHIPPING_ORIGIN_UNAVAILABLE`; no default pickup origin is assumed.

## Product weight and shipping charge configuration

- Administrator weight input is `Weight (g)`. The server converts new and edited
  physical-product values to kilogram storage (`weight / 1000`) and records
  `weightUnit: "kg"`.
- New writes store weights in kilograms. Legacy rows may have missing unit
  metadata or ambiguous historical values; the code does not infer grams from
  magnitude or migrate existing rows implicitly. Use the shipping measurement
  review to verify each legacy record.
- Physical products require a positive, finite weight. Digital products use no
  physical shipping charge and set `shippingRequired: false`.
- `shippingChargeType` is `free` or `charge`. Existing products and omitted
  values default safely to `free`; customers cannot submit or change this field
  through checkout payloads.
- Free-shipping products are excluded from customer charge calculation.
  Digital-only carts require no PIN verification. Mixed carts verify physical
  products, but only `shippingChargeType: "charge"` products participate in a
  possible charge quote.
- No arbitrary per-kg or flat customer rate is configured. If a chargeable
  cart is submitted without a verified account-specific Delhivery customer
  rate source, the backend rejects the quote/order with
  `SHIPPING_CUSTOMER_RATE_NOT_CONFIGURED`. The checkout remains fail-closed
  and never silently displays or charges the product as free.

## Shipping measurement review

The admin product-management area includes a paginated **Shipping Measurements**
review. The API reads raw product collection documents so absent persisted
`weightUnit` values are not hidden by Mongoose schema defaults:

- `GET /admin/products/shipping-measurements`
- `GET /admin/products/:id/shipping-measurements/:measurementKey/history`
- `PUT /admin/products/:id/shipping-measurements/product`
- `PUT /admin/products/:id/shipping-measurements/variant/:variantId`

Legacy numeric weights are never classified as grams from magnitude. An
administrator must enter the physically verified weight in grams and
dimensions in centimetres, inspect the conversion preview, and explicitly
confirm before saving. Variant fallback can be explicitly confirmed only
after the parent product measurements are verified. Multi-selection supports
review planning only; there is no bulk conversion endpoint.

Approval was obtained for additive Mongoose fields: optional verification
metadata on products and variants, plus an append-only
`ProductShippingMeasurementAudit` collection recording actor, timestamp,
before/after values, raw unit-metadata presence, and product version. No
existing records were migrated or updated during implementation. The audit
collection is created only on an explicit correction/review request. That
write and the measurement update run in a MongoDB transaction; configure
MongoDB transactions (replica set or mongos) before using correction actions.

Package planning now requires a current verification fingerprint for the
selected measurement source. An incomplete variant using product fallback
requires both verified product measurements and an explicit verification of
that fallback. Changes to values make the verification stale, and unresolved
measurements fail package planning with `SHIPPING_MEASUREMENTS_UNVERIFIED`.
Order and shipment snapshots are not updated by product corrections. Checkout
configuration was not changed or enabled.

## Shipping readiness diagnostics

The admin Products area includes a **Shipping Readiness** section backed by:

- `GET /admin/products/shipping-readiness`
- `POST /admin/products/shipping-package-preview`

The diagnostics use the existing shipping configuration parser, the raw
measurement-audit classifier, active warehouse `postalCode` values, the
Delhivery adapter capabilities, and read-only MongoDB topology/privilege
commands. The readiness endpoint scans the physical-product collection once
for measurement totals. It never returns token values, URLs containing
credentials, or other secret environment values.

The package configuration requires:

| Environment variable | Unit / accepted value | Purpose |
| --- | --- | --- |
| `SHIPPING_WEIGHT_UNIT` | `kg` | Internal and stored weight unit |
| `SHIPPING_DIMENSION_UNIT` | `cm` | Internal and stored dimension unit |
| `SHIPPING_MAX_PACKAGE_WEIGHT_KG` | Positive kg | Maximum actual weight per package |
| `SHIPPING_MAX_PACKAGE_LENGTH_CM` | Positive cm | Maximum package length |
| `SHIPPING_MAX_PACKAGE_WIDTH_CM` | Positive cm | Maximum package width |
| `SHIPPING_MAX_PACKAGE_HEIGHT_CM` | Positive cm | Maximum package height |
| `SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG` | Positive cm^3/kg | Volumetric weight divisor |
| `SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG` | Non-negative kg | Per-package packaging weight |
| `SHIPPING_DIMENSION_OVERHEAD_CM` | Non-negative cm per side | Per-side package dimension allowance |
| `SHIPPING_MAX_PACKAGES_PER_SHIPMENT` | Positive whole number | Package expansion limit |
| `SHIPPING_CHECKOUT_ENABLED` | Exact `true` or `false` | Checkout activation; missing or invalid values fail closed |

No values or defaults are assigned by the diagnostics. Warehouse origin PINs
come from configured active warehouses, not a hardcoded origin. Surface (`S`)
is the only Expected TAT mode currently enabled; Express (`E`) and Next Day
Delivery (`N`) remain unverified. Rate estimation stays disabled pending
carrier confirmation of the pre-shipment `ss` parameter semantics.

Transaction readiness checks `hello` topology metadata and
`connectionStatus` effective privileges. It reports whether the MongoDB
topology supports transactions and whether the application role has the
collection-creation and write actions required for product measurement
corrections and audit entries. No test writes are performed. A topology and
privilege check does not exercise a transaction commit; no such write probe
was run.

The package calculator accepts synthetic weight in grams, dimensions in
centimetres, and quantity, then invokes the existing backend package planner.
It reports per-package actual, volumetric, and chargeable weights, configured
overheads, package count, and a single-package Delhivery `cgm` conversion when
the current rate-request contract permits it. It makes no carrier request,
does not calculate a price, and does not consolidate packages.

## Preview-only consolidation planning

The admin Products area also exposes:

- `GET /admin/products/shipping-packaging-profiles`
- `POST /admin/products/shipping-packaging-profiles`
- `PUT /admin/products/shipping-packaging-profiles/:id`
- `POST /admin/products/shipping-packaging-profiles/:id/verify`
- `POST /admin/products/shipping-consolidation-preview`

These routes remain behind the existing authentication and product-admin
middleware. Packaging profiles are configuration only; they do not track
stock. Profile weights are entered in grams and stored as kilograms. Changes
use an expected revision, and physical profile changes invalidate prior
verification. A profile is eligible for preview only while active and
explicitly verified.

Product and variant packing policies default to `separate`. Compatibility
classes, measurement basis, stacking permission and stack-load limits must be
entered and verified explicitly; categories and variant names are not used to
infer compatibility. The packing-rule fingerprint includes the sellable-unit
measurements, so measurement or rule changes make a previous verification
stale.

The isolated deterministic planner partitions by warehouse, uses verified
variant-level measurements and policy overrides, and packs using bounded
non-overlapping 3D placements. Distinct compatibility classes can share a
package only if one active verified profile explicitly lists every class.
Rotation, stacking support, cumulative stack loads, payload capacity, external
dimensions and configured carrier package limits are enforced. It adds
profile tare once and does not apply the legacy package overhead to profiled
packages. The planner is a bounded first-fit heuristic, not a globally optimal
packing solver; unsupported or unplaceable units produce explicit blockers.
Expanded quantities, package count and placement attempts are bounded.

The consolidation preview accepts synthetic items and packaging profiles only.
It compares the unchanged individual-package planner with the isolated 3D
planner. It does not read or update product records, create packaging profiles,
generate prices, call Delhivery, or feed quote generation or shipment booking.
Missing configuration and unverified synthetic measurements/profiles remain
visible blockers; missing values are not filled with operational defaults.

Quote and shipment package schemas have additive version-2 contents and
packaging-profile snapshots, with legacy single-item fields retained for
existing records. Quote package plans store a nullable `fingerprint`; shipments
have a nullable immutable `packagePlanFingerprint`. The
`consolidation_snapshot.js` helper prepares immutable package snapshots only
after exact quantity/warehouse reconciliation and verifies gross weight, tare,
external dimensions, volume, and chargeable weight. It also builds
deterministic fingerprints and versioned idempotency inputs. This helper is
not connected to production quote or booking flows. No migration, collection
creation, index creation, packaging profile, or production record write is
part of this phase. Before profile management is used operationally, provision
the `shippingpackagingprofiles` collection and its declared indexes through
the deployment's normal database change process; Mongoose automatic
collection and index creation is disabled for this model.
