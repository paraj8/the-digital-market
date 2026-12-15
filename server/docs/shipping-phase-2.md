# Shipping Phase 2

Phase 2 adds authenticated shipping serviceability and quote previews. A
quote is not a stock reservation, does not create a shipment, and does not
change the checkout/payment total. The customer shipping charge remains zero;
the quoted courier cost is recorded separately. COD is not offered.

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

Product measurements are kilograms and centimetres for one packed,
ready-to-ship unit. Weight overhead is added per package. Dimension overhead
is a per-side margin and twice the configured value is added to each package
dimension. The package planner places one product unit in each package and
does not claim to optimize carton packing. Missing/non-positive product
measurements, package-limit violations, and package-count violations fail
explicitly.

`SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG` is an explicit platform configuration,
not inferred from a courier response. Confirm the value against each intended
carrier/account; a future adapter with different billing rules must translate
from normalized package volume and weights without changing the product
measurement contract.

Optional controls:

- `SHIPPING_QUOTE_TTL_MINUTES` (default 10; 1-1440)
- `SHIPPING_PROVIDER_TIMEOUT_MS` (default 5000; 100-30000)
- `SHIPPING_SCORE_COST_WEIGHT` (default 0.6)
- `SHIPPING_SCORE_ETA_WEIGHT` (default 0.4)
- `SHIPPING_SCORE_PERFORMANCE_WEIGHT` (default 0)

Scoring weights must be non-negative and not all zero. Missing ETA or
historical-performance data is omitted and the remaining available metrics
are reweighted for that candidate. Equal scores are resolved by provider ID.

## Delhivery integration status

The Delhivery adapter has an isolated HTTP boundary, normalized error handling,
server-only token input, configured base URL/environment, and timeout support.
PIN serviceability is the only operation enabled in production:
`GET /c/api/pin-codes/json/?filter_codes=<PIN>`. The adapter accepts only a
valid six-digit Indian PIN, maps the documented `delivery_codes[].postal_code`
fields, and fails closed on malformed or mismatched responses. A route is
serviceable only when prepaid and pickup are supported and `is_oda` is `N`.
COD capability is reported as provider metadata only; the store remains
prepaid-only. Serviceability does not estimate or promise a delivery date.
Production being enabled in the adapter is a technical permission only; it
does not verify that Delhivery has authorized the token or account for
production serviceability.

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

The adapter reads the server-only `DELHIVERY_EXPRESS_TOKEN`,
`DELHIVERY_EXPRESS_API_ENV`, and the URL variable for the selected environment:
`DELHIVERY_EXPRESS_STAGING_BASE_URL` or
`DELHIVERY_EXPRESS_PRODUCTION_BASE_URL`. Staging may omit its URL and uses the
documented `https://staging-express.delhivery.com` host; production must
explicitly configure its trusted HTTPS URL. The legacy
`DELHIVERY_EXPRESS_API_BASE_URL` is accepted only when it is valid for the
selected environment and does not conflict with its environment-specific URL.
Generic Delhivery/LTL configuration names are not accepted. Requests use
`Authorization: Token <raw-token>`; whitespace and one existing `Token `
prefix are normalized, while empty or multiply-prefixed values are rejected.
Redirects are disabled, the token is never passed to provider request builders,
and `DELHIVERY_EXPRESS_USERNAME` is not used as an authentication credential.
Environment permissions are operation-specific: only serviceability is
permitted in production. Other operations remain staging-only or unavailable
without separately verified contracts. Tracking has a staging request builder,
but its response mapping remains unsupported.

The adapter also constructs the documented tracking request
`GET /api/v1/packages/json/?waybill=<WAYBILL>` in staging, but its response
mapper intentionally returns `SHIPPING_PROVIDER_RESPONSE_UNSUPPORTED` until
the account response schema is verified. Tracking events are not accepted from
that response. Shipment creation, reconciliation, cancellation, rate
estimation, and label retrieval remain unavailable without separately verified
operation contracts. Never put Delhivery credentials in client environment
variables.

## API

- `POST /api/v1/shipping/serviceability`
- `POST /api/v1/shipping/quotes`

Both require the existing customer authentication middleware and are rate
limited. The server loads the saved address and current cart or buy-now
product; it does not trust client-supplied inventory quantities, warehouse
allocations, package measurements, or costs. Quote responses include a
server-computed input fingerprint and expiry. Before later fulfilment, the
quote must be current, its fingerprint must match, inventory must be
reallocated from currently available stock, and route serviceability must be
checked again.

Products requiring shipment must use warehouse-managed inventory with an
active warehouse origin. Legacy/untracked physical products currently fail
with `SHIPPING_ORIGIN_UNAVAILABLE`; no default pickup origin is assumed.

## Product weight and shipping charge configuration

- Administrator weight input is `Weight (g)`. The server converts new and edited
  physical-product values to kilogram storage (`weight / 1000`) and records
  `weightUnit: "kg"`.
- Existing database weights remain kilograms. The code does not infer grams from
  legacy values and does not migrate existing rows implicitly.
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
