# Shipping Operational Setup

## Database provisioning

The Shipping Packaging Profile model declares three indexes. The
Product Shipping Measurement Audit model declares a compound history index on
`product`, `variantId`, `createdAt`, and `_id`; the measurement history query
filters by product and variant and sorts newest-first.

From the `server` directory, inspect the target database and proposed work with
the default dry-run command:

```powershell
npm run db:provision-shipping
```

Only after reviewing its exact dry-run output and approving writes, run:

```powershell
npm run db:provision-shipping -- --execute
```

Do not run the execute command against production until that exact command has
been approved. The script loads the server's existing `MONGO_URI` without
printing it, reports whether each collection and declared index exists, and
creates only missing collections/indexes. A same-key index with incompatible
options is reported as a conflict and left untouched. The script does not drop
collections or indexes, alter product records, or seed packaging profiles.

Dry-run permissions: `listCollections` and `listIndexes`. Execution additionally
requires `createCollection` when a collection is absent and `createIndex` on
the two target collections. No broader database role should be granted solely
for this script.

## Admin navigation and workflow

Sign in to the admin application, open **Products** (`/admin/products`), then
use the shipping tabs at the top of the page.

### Packaging profiles

1. Select **Packaging Profiles**, then **Create profile**.
2. Enter a unique profile code and name, choose carton/courier bag/other, and
   measure internal and external dimensions in **cm**.
3. Enter empty packaging tare and maximum payload in **g**. The interface
   converts these weights to kg for storage.
4. Select every applicable active warehouse. Enter compatible packing classes
   as comma-separated values; leave the list empty for single-item-only use.
5. Set the profile's allowed rotation, stacking, and single-item packing
   options. Save the profile.
6. Physically check the packaging, its dimensions, tare, payload, warehouse
   applicability, and packing limits, then choose **Verify** (or **Verify
   physical profile** in the form) and confirm. Newly created or edited
   profiles must be verified before activation. Activation is disabled until
   verification. Changes to the verified physical packing configuration
   invalidate verification; deactivate an active profile before changing those
   settings, then verify and activate it again. Unchanged verification is
   retained when a save does not alter its fingerprint.
7. Use **Edit** to update a profile. **Deactivate** removes it from active use
   without deleting it; **Activate** is available for an eligible verified
   profile. Confirm the profile's verification status after every edit.

This is configuration only; it does not track packaging inventory.

### Product measurements and packing rules

Use **Shipping Measurements** to find products needing review. Search or filter
the list, select an individual row, and compare the stored value/unit with a
physical measurement of the complete sellable unit, packed as it is intended
to ship but **excluding the outer courier packaging**. Enter verified weight in
**g** and length, width, and height in **cm**. Review the before/after
conversion preview and confirm the physical-verification prompt before saving.
For variants, use their actual measurements when available; confirm the
product-level fallback only when it was already measured and verified and is
the correct physical basis. Every correction is individual and audited; stale
snapshots must be reviewed again.

After measurement verification, open **Products**, edit the product, and
expand **Shipping and dimensions**. In **Packing rules**, choose separate
packages unless physical evidence supports consolidation; otherwise set the
compatibility class. Set the measured sellable-unit basis, allowed rotation,
and stacking. When stacking is allowed, enter the verified maximum stack load
in **g**. Confirm the packing-rules verification checkbox and save.

The measurement and packing-rule confirmations are distinct because they
verify different facts. Do them once in this order; unchanged measurements and
policy retain a current fingerprint, so an unchanged rule does not need
re-verification. Changing a measurement or packing rule invalidates the
relevant verification and requires checking the changed facts again.

Finally return to **Shipping Readiness** to review measurement readiness and
package-limit blockers. Use the synthetic package calculation and
**Consolidation preview** to inspect results; these are previews, not quotes.
The consolidation preview accepts synthetic data and does not create records.

### Warehouse pickup mappings

Open **Warehouses** (`/admin/warehouses`) and edit the relevant active
warehouse. Enter the exact pickup-location name registered with Delhivery,
preserving its spelling, case, and spacing. Do not copy the internal warehouse
name unless it has been confirmed as the registered carrier name. Select the
verification checkbox only after checking the value against the Delhivery
account. Saving a changed name clears its previous verification; existing
warehouses remain unmapped until an administrator explicitly enters and
verifies a mapping.

Open **Products → Shipping Readiness** to see each warehouse's pickup mapping
as missing, unverified, or verified. The operational order view exposes a
separate **Shipment readiness preview** when opening an order from
**Orders** (`/admin/orders`); it shows payment, inventory, address, warehouse,
and package checks, shipment references, package grouping, and blockers
without showing consignee contact details.

Shipment references are deterministic provider-scoped hashes derived from the
existing internal shipment idempotency key. The internal 64-character key is
preserved. Payload preparation uses saved order and package snapshots, retains
kg/cm internally, and has a gram-conversion helper for the future Delhivery
boundary. This preparation is not a manifestation request. Shipment booking,
AWB allocation, and status progression remain disabled pending verified
carrier request/response and uncertain-booking reconciliation contracts.

### Labels and pickup preparation

The [Delhivery Generate Shipping Label documentation](https://one.delhivery.com/developer-portal/document/b2c/detail/generate-shipping-label)
documents `GET /api/p/packing_slip`, with
`pdf=true` returning an S3 PDF link and `pdf_size=A4` or `4R`. Its parameter
table calls the waybill parameter `waybill`, while the generated production
example uses `wbns`. A pure request builder is prepared using the example's
`wbns` form, but label generation remains disabled until Delhivery confirms
the parameter and documents the returned body, document URL lifetime, and
content-type behavior. Existing Delhivery label links are not displayed in
admin and are redacted from serialized shipment responses because their
lifetime and any URL-embedded access token are unverified.
The portal samples authenticate with an `Authorization: Token ...` header.
Any future request must use the existing server-side adapter; credentials are
not part of either request builder or browser controls.

The [Delhivery Pickup Request Creation documentation](https://one.delhivery.com/developer-portal/document/b2c/detail/pickup-scheduling)
specifies JSON fields
`pickup_location`, `pickup_date` (`YYYY-MM-DD`), `pickup_time` (`HH:mm:ss`),
and `expected_package_count`. The portal says counts are physical packages,
requests are per warehouse, and another request for that warehouse/day is
allowed only after the prior request is closed. Pickup is optional, can be
created in One Panel, and account auto-pickup may be enabled. The portal gives
no date window, local-time interpretation, or cutoff. The read-only order UI
shows package counts scoped to that order, not a warehouse-wide total, and
does not schedule pickups.

The portal lists production rate limits of 3,000 requests per five minutes per
IP for label generation and 4,000 per five minutes per IP for pickup
requests. These operations are not enabled, so no additional live request
budget or client-side retry behavior is configured.

### Tracking and Scan Push readiness

The [Delhivery Shipment Tracking documentation](https://one.delhivery.com/developer-portal/document/b2c/detail/order-tracking)
documents `GET /api/v1/packages/json/`, `waybill`, optional `ref_ids`, up to
50 comma-separated waybills per request, and a production limit of 750
requests per five minutes per IP. Its sample uses the server-side
`Authorization: Token ...` header.

The portal does not publish the tracking response envelope, scan fields,
NSL codes, attempt/exception details, or timestamp format/timezone. Tracking
request preparation supports the documented one-to-50 waybill form, but
polling remains disabled because there is no verified response mapper.

The [Webhook Functionality documentation](https://one.delhivery.com/developer-portal/document/b2c/detail/webhook_functionality)
says Scan Push is configured by submitting an account name, endpoint URL, and
authorization details to Delhivery; Scan Push and Document Push are separate,
and Delhivery tests status push before production release. The published page
does not state HTTP method, concrete authorization headers/signature, raw
payload schema, timestamp/timezone, acknowledgement, replay protection, or
retry behavior. The endpoint therefore rejects Delhivery events as
unsupported until those terms are confirmed; no webhook has been registered.

Only documented forward `Status Type`/`Status` pairs are prepared for
normalization: `UD/Manifested` and `UD/Not Picked` to `shipment_created`,
`UD/In Transit` and `UD/Pending` to `in_transit`, `UD/Dispatched` to
`out_for_delivery`, and `DL/Delivered` to `delivered`. Return-to-origin,
delivery-attempt, exception, lost, reverse-pickup, and unlisted pairs remain
`unknown`; no new status enum is introduced. These pair mappings are not
connected to provider payload parsing until Delhivery confirms the event
fields. The existing event processor deduplicates events, quarantines missing
or invalid timestamps, ignores stale/invalid transitions, and changes only
fulfilment/order progress—not payment or inventory.

### Cancellation, refund, and return-to-origin readiness

#### Order and shipment cancellation

Order cancellation is an admin-only order-status action; there is no customer
order-cancellation route. Before a courier booking attempt, cancellation runs
in the existing inventory transaction: deducted stock is restored, and an
unpaid reservation is released only when no payment attempt is ambiguous. An
ambiguous payment attempt remains in reconciliation. After a successful
capture, an order can still be cancelled before shipment activity, but its
payment remains paid and is not refunded. Any persisted shipment attempt
blocks order-level cancellation; shipped and delivered orders are also
blocked.

Shipment cancellation requires a booked shipment and a current provider
capability. It is now blocked after courier handover or a terminal tracking
event; those cases require manual return review, not order cancellation.
An explicit normalized provider rejection is recorded as
`cancellation_rejected` while retaining the booked state. A confirmed
cancellation requires an explicit normalized `cancelled: true`; missing,
malformed, or uncertain results remain `cancellation_unknown` and are never
automatically retried.

The [Delhivery Shipment Cancellation documentation](https://one.delhivery.com/developer-portal/document/b2c/detail/order-cancellation)
documents `POST /api/p/edit` with JSON `waybill` and
`cancellation: "true"`, using the server-side `Authorization: Token ...`
header. Its documented production limit is 12,200 requests per five minutes
per IP. Forward package statuses listed as eligible are `Manifested`,
`In Transit`, and `Pending`; RVP `Scheduled` and REPL `Manifested`, `In
Transit`, and `Pending` are also listed. The page says a forward cancellation
before pickup remains `UD / Manifested`, while cancellation in `In Transit`
or `Pending` remains `In Transit` with status type `RT` (Return to Origin).
RVP `Scheduled` becomes `CN / Canceled`.

The cancellation page does not publish an HTTP response schema or a
cancellation-reconciliation contract. The request builder validates and
prepares only the documented JSON body. Delhivery cancellation is hard-gated
off in the adapter, including staging, until the response and reconciliation
contracts are verified. No live request or cancellation was made. Existing
orders and shipment states are not rewritten.

#### Razorpay refund readiness

Razorpay documents normal refunds at
`POST /v1/payments/{payment_id}/refund`; only captured payments can be
refunded. The optional `amount` is an integer in the currency's smallest
unit; for INR this is paise. Omitting it means a full refund. Partial refunds
must be below the payment amount, cannot exceed the remaining captured
amount, and the documented minimum is INR 1.00. Responses may be `pending`,
`processed`, or `failed`; request acceptance is not evidence that a refund
was processed. Refunds can be listed with
`GET /v1/payments/{payment_id}/refunds` (default 10, maximum `count` 100) or
fetched by refund ID.

Razorpay documents the `X-Refund-Idempotency` header for supported
geographies including India. Keys must be at least 10 characters and contain
only letters, digits, hyphens, or underscores. Retries must reuse the same
key and identical body; each distinct refund needs its own key. The admin
Refund Management workflow and persistent refund ledger are implemented.
Refund requests use an explicit integer-paise amount, persisted idempotency
key, and the remaining captured balance; no full refund is inferred from an
omitted amount. External provider refunds are included in balance
reconciliation, and pending or uncertain refunds reserve their amounts.
Partial refunds do not mark the payment fully refunded until processed totals
equal the captured amount.

The existing Razorpay webhook verifies `X-Razorpay-Signature` as HMAC-SHA256
over the raw request body using the configured webhook secret. It currently
handles payment capture/failure and refund events `refund.created`,
`refund.processed`, `refund.failed`, and `refund.speed_changed`, deduplicated
by `x-razorpay-event-id`. Refund reconciliation and webhooks are separate
from refund initiation.

Refund execution is default-disabled by `RAZORPAY_REFUND_ENABLED`; the backend
service and provider boundary enforce the flag, and admin confirmation cannot
bypass it. Keep it unset or `false`. Actual refunds and production refund
webhook registration have not been performed. See
[Refund Management](./refund-management.md) for admin steps and activation
requirements.

#### Return-to-origin readiness

The portal's Scan Push status list names return statuses `RT / In Transit`,
`RT / Pending`, `RT / Dispatched`, and `DL / RTO`. These labels are not
implemented as Delhivery mappings; the webhook authentication and payload
contracts remain unresolved. Treat carrier status as a prompt for manual
review, never as proof that goods reached a warehouse.

Persistent warehouse return cases are implemented: one case per source
shipment, multiple package/item lines, partial receipts and inspections, and
an audited internal lifecycle independent of order, payment, shipment, and
refund statuses. Administrators record externally verified RTO information;
courier events never advance physical receipt or inspection. Only explicit
physical receipt and inspection can establish received, sellable, damaged,
missing, or mismatched quantities.

Sellable inventory restoration uses the existing inventory ledger and is
transactional and idempotent, but remains default-disabled by
`RETURN_INVENTORY_RESTORATION_ENABLED`. Damaged, missing, and mismatched units
are not restored. Refund decisions remain manual and separate; cases may
record processed refund references or an audited no-refund outcome. Receipt
and inspection never initiate a refund. The Returns and RTO queue and order
details access the same case records. See
[Warehouse Return and RTO Management](./return-management.md) for the
operator workflow and database provisioning requirements.

Duplicate prevention across orders, durable uncertain-attempt reconciliation,
and accounting for manually/automatically scheduled pickups require a
persistent pickup-request record and a cross-order warehouse/date guard.
Nothing is provisioned or written for pickup scheduling. Before implementing
that workflow, approve a minimal `ShippingPickupRequest` record containing
warehouse and registered-location snapshots, pickup date/time, physical
package count, included shipment keys, status (`started`, `confirmed`,
`unknown`, `closed`, `failed`), safe provider outcome, and timestamps. Its
minimum guard is a unique partial index on `{ warehouseId, pickupDate }` for
requests not confirmed closed/failed; `unknown` must retain the guard until
reconciled. The carrier provides no response/reconciliation schema in the
reviewed documentation, so a timeout must remain blocked for manual
reconciliation and must never be retried automatically.

## Package configuration template

Set these on the server deployment environment; do not copy blank limits into
an active package-planning deployment:

```dotenv
SHIPPING_WEIGHT_UNIT=kg
SHIPPING_DIMENSION_UNIT=cm
SHIPPING_MAX_PACKAGE_WEIGHT_KG=
SHIPPING_MAX_PACKAGE_LENGTH_CM=
SHIPPING_MAX_PACKAGE_WIDTH_CM=
SHIPPING_MAX_PACKAGE_HEIGHT_CM=
SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG=
SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG=
SHIPPING_DIMENSION_OVERHEAD_CM=
SHIPPING_MAX_PACKAGES_PER_SHIPMENT=
SHIPPING_CHECKOUT_ENABLED=false
```

| Variable | Purpose and units |
| --- | --- |
| `SHIPPING_WEIGHT_UNIT` | Required internal/stored weight unit; must be `kg`. |
| `SHIPPING_DIMENSION_UNIT` | Required internal/stored dimension unit; must be `cm`. |
| `SHIPPING_MAX_PACKAGE_WEIGHT_KG` | Positive per-package cap for actual packed weight, in kg. Confirm carrier/account constraints and apply any stricter business handling cap. |
| `SHIPPING_MAX_PACKAGE_LENGTH_CM` | Positive per-package length cap, in cm. Confirm the carrier's applicable maximum and any stricter business packaging cap. |
| `SHIPPING_MAX_PACKAGE_WIDTH_CM` | Positive per-package width cap, in cm; confirm carrier and business limits. |
| `SHIPPING_MAX_PACKAGE_HEIGHT_CM` | Positive per-package height cap, in cm; confirm carrier and business limits. |
| `SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG` | Positive divisor, in cm³/kg, for converting package volume into volumetric weight. This is carrier/account-specific; confirm it rather than guessing. |
| `SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG` | Non-negative added packaging weight per planned package, in kg. Measure representative packaging; use `0` only if justified. |
| `SHIPPING_DIMENSION_OVERHEAD_CM` | Non-negative allowance per side, in cm. Twice this amount is added to each package dimension. This is a business measurement allowance, not a carrier limit. |
| `SHIPPING_MAX_PACKAGES_PER_SHIPMENT` | Positive whole-number application cap on package expansion per shipment; choose based on confirmed carrier capability and business operations. |
| `SHIPPING_CHECKOUT_ENABLED` | Exact `true`/`false` switch for shipping checkout. Keep `false`; checkout is intentionally disabled. |

Carrier/account limits are external constraints that must be confirmed for the
merchant's service and account. Packaging measurements and overhead are
business/physical inputs measured from the selected packaging and sellable
unit. Use the stricter applicable per-package limit; do not substitute
measured box dimensions or packing capacity for a carrier's published rules.
The current planner uses the entered maximums to reject packages; it does not
discover or synchronize carrier limits.

## Shipping quote and checkout readiness

The provider-independent quote path snapshots the normalized courier estimate
and customer shipping charge separately. Its initial policy is exact
pass-through with no markup or hidden fee; monetary values must be representable
in whole paise. Configured free-shipping products remain free and are not
reported as a zero-cost courier estimate. A missing, malformed, or unavailable
rate blocks a chargeable quote rather than falling back to free shipping.
Carrier GST treatment is deliberately recorded as unknown; business approval
and the applicable tax treatment must be settled before activation.

Chargeable prepaid quotes currently support exactly one planned package. A
multi-package request is rejected until the carrier rate contract and package
pricing behavior are verified. Test providers are injected only in isolated
tests; production uses the configured provider adapter. Delhivery rate request
and response mapping remains disabled pending its verified request fields,
response schema, success/error conditions, currency/tax treatment, rounding,
and reconciliation requirements.

The server validates quote ownership, expiry, request and item fingerprints,
calculates the order total, and snapshots the quote before creating the
pending order. Razorpay uses that saved total in paise and checks the provider
amount/currency against it. No payment, inventory settlement, or live carrier
request was performed in this phase. Keep server-side
`SHIPPING_CHECKOUT_ENABLED=false`; the frontend obtains this
status from `/api/v1/shipping/checkout-status` and fails closed if it cannot be
loaded. The Razorpay refund and return inventory-restoration flags also remain
disabled.

Automatic shipment booking still rejects non-zero shipping-charge orders.
Manual Delhivery One dispatch is not represented by persistent shipment
records yet. A separately approved workflow should require captured payment
and consumed inventory, record the externally generated courier/AWB/tracking
reference and dispatch/delivery evidence, keep an audit history, and prevent
duplicate automated booking. No such records or status transitions are added
here.

## Validation and operational restrictions

No values are supplied for unknown physical limits, overhead, volumetric
divisor, or shipment package cap. Populate those only after operations confirms
the applicable carrier/account rules and measures the actual packaging.
Production checkout remains disabled. Consolidation is preview-only: no live
Delhivery request, shipment creation, AWB allocation, automatic product
correction, or packaging stock tracking is part of this setup. No live
Delhivery or Razorpay calls, shipment creation, AWB allocation, pickup
scheduling, or refunds were performed as part of this readiness work.
