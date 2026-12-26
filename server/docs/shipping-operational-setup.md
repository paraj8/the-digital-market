# Shipping Operational Setup

## Delhivery environment selection

The server selects Delhivery credentials by `DELHIVERY_EXPRESS_API_ENV`.
For production, set `DELHIVERY_EXPRESS_API_ENV=production`,
`DELHIVERY_EXPRESS_PRODUCTION_BASE_URL=https://track.delhivery.com`, and
provide `DELHIVERY_EXPRESS_PRODUCTION_TOKEN` only in the server environment.
Staging requests require `DELHIVERY_EXPRESS_STAGING_TOKEN`; credentials are
never shared between environments or written to logs or browser responses.
`DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED=true` makes implemented manual
Delhivery operations available to authenticated administrators in production.
It does not bypass validation, response interpretation, duplicate protection,
or explicit confirmation for carrier mutations. Changing these settings does
not perform a carrier request.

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

1. Select **Packaging Profiles**, then **Add package**. Choose **Carton** or
   **Envelope**; legacy `other` records remain editable but are not offered for
   new profiles.
2. For an Envelope, choose a standard nominal size or **Custom size**. Standard
   sizes populate nominal flat dimensions in cm. A verified profile saved for
   the same size can provide measured opening, bag-length, fill, girth,
   allowance, tare, and payload values as a starting point. Without such a
   profile, those unknown safety-critical measurements stay blank. Nominal
   width does not imply opening orientation, and nominal dimensions are not
   used as rigid capacity.
3. For a Carton, measure internal and external length, width, and height in
   cm. For an Envelope, enter the measured flexible-bag limits and allowances
   in **Advanced Configuration**; the system derives the maximum external
   parcel bounds from those measurements. Empty envelopes do not have a rigid
   box height.
4. Enter empty packaging tare and maximum payload in **g**. The interface
   stores these weights in kg.
5. Select every applicable active warehouse. Enter compatible packing classes
   as comma-separated values; leave the list empty for single-item-only use.
   Set allowed rotation, stacking, and single-item packing in advanced
   configuration. Save the profile.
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
8. Use **Set as default** only to provide a legacy fallback. Products with an
   explicit Envelope or Carton type are planned against all eligible profiles
   of that type; the default does not pin them to one package size.
9. **View assigned products** distinguishes direct assignments, variant
   overrides, and products inheriting the default. Reassignment and deletion
   are checked on the server and preserve historical order/shipment snapshots.

This is configuration only; it does not track packaging inventory.

### Product measurements and packaging type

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

In **Products**, add or edit a product and expand **Shipping and dimensions**.
Enter product weight in **g**, dimensions in **cm**, select **Envelope** or
**Carton**, and enable **Pack each product unit separately** only when separate
protection is required. Variants inherit this product packaging type and use
their own verified measurements where available. Profile size, profile
assignment, stacking, rotation, and packing-rule controls are not part of the
normal listing form. Existing legacy overrides are retained; use
**Packaging Profiles → View assigned products** for profile reassignment.

Saving measurements or choosing a packaging type does not verify physical
measurements. Use **Admin > Products > Shipping Measurements** to confirm the
sellable-unit basis. An unverified measurement or absent compatible profile
blocks a shipping quote. Do not select or verify a profile based on nominal
dimensions alone; its physical constraints and tare must have been measured.

### Package planning and checkout

The bounded consolidation planner groups products by warehouse, shipping
policy, packaging type, and verified compatibility constraints. It tests safe
placements, permitted rotations, profile payload limits, stack-load limits,
and carrier limits. It can split items across multiple packages. For Envelope
products it checks flexible-bag opening, sealing allowance, fill thickness,
girth, measured external allowances, and tare; it does not treat the bag's
nominal flat size as a rigid box. Cartons use verified internal fit and
external profile dimensions. Only active, verified, compatible profiles can
be selected; an Envelope plan does not fall back to a Carton.

Checkout compares the available safe package-plan candidates using configured
Delhivery rate estimation and selects the lowest-cost candidate among those
evaluated. This bounded heuristic does not guarantee a globally optimal
packing or courier rate. Package weight includes product weight plus selected
profile tare once. Dimensions, volumetric divisor, chargeable weight, and
provider-bound measurements come from the same package plan. Shipment booking
is not automatic: an administrator must review and explicitly confirm shipment
creation.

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
kg/cm internally, and converts shipment weight to grams at the Delhivery
request boundary. When production manual testing is enabled, **Create
Shipment** is available to authenticated administrators after server-side
eligibility checks. The action shows the saved address, dispatch warehouse and
pickup location, products and quantities, package measurements, prepaid mode,
package count, and saved courier estimate, then requires explicit confirmation.
Payment capture never initiates shipment creation. An uncertain booking must be
reconciled before any retry.

### Labels and pickup preparation

The [Delhivery Generate Shipping Label documentation](https://one.delhivery.com/developer-portal/document/b2c/detail/generate-shipping-label)
documents `GET /api/p/packing_slip`, with
`pdf=true` returning an S3 PDF link and `pdf_size=A4` or `4R`. Its parameter
table calls the waybill parameter `waybill`, while the generated production
example uses `wbns`. The current request builder uses `wbns`; production manual
testing can retrieve A4/4R labels. The response mapper accepts only a secure
HTTPS PDF link; unknown responses remain unrecognized. The temporary URL is
redacted from shipment JSON. Authenticated download/print actions proxy a
bounded PDF only from an allow-listed S3 hostname. Delhivery has not documented
the response property, URL lifetime, or content-type behavior, so an expired
link may require another administrator label retrieval.
The portal samples authenticate with an `Authorization: Token ...` header.
Carrier requests use the existing server-side adapter; credentials are never
part of request builders or browser controls.

The [Delhivery Pickup Request Creation documentation](https://one.delhivery.com/developer-portal/document/b2c/detail/pickup-scheduling)
specifies JSON fields
`pickup_location`, `pickup_date` (`YYYY-MM-DD`), `pickup_time` (`HH:mm:ss`),
and `expected_package_count`. The portal says counts are physical packages,
requests are per warehouse, and another request for that warehouse/day is
allowed only after the prior request is closed. Pickup is optional, can be
created in One Panel, and account auto-pickup may be enabled. The portal gives
no date window, local-time interpretation, or cutoff. The read-only order UI
shows package counts scoped to that order, not a warehouse-wide total, and
does not schedule pickups. Scheduling remains unavailable because the
application has no persisted cross-order warehouse/date attempt guard or
uncertain-request reconciliation record.

The portal lists production rate limits of 3,000 requests per five minutes per
IP for label generation and 4,000 per five minutes per IP for pickup
requests. No automatic retry is performed for uncertain carrier operations.

### Tracking and Scan Push readiness

The [Delhivery Shipment Tracking documentation](https://one.delhivery.com/developer-portal/document/b2c/detail/order-tracking)
documents `GET /api/v1/packages/json/`, `waybill`, optional `ref_ids`, up to
50 comma-separated waybills per request, and a production limit of 750
requests per five minutes per IP. Its sample uses the server-side
`Authorization: Token ...` header.

The portal does not publish the tracking response envelope, scan fields,
NSL codes, attempt/exception details, or timestamp format/timezone. Tracking
request preparation supports the documented one-to-50 waybill form. An
authenticated administrator can manually refresh tracking in production manual
testing mode; the mapper only accepts known fields/status pairs and unknown
responses do not update shipment status. Automatic polling and webhooks remain
disabled.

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
automatically retried. When an administrator cancels a shipment directly in
Delhivery, **Reconcile external cancellation** performs a read-only tracking
check. Only the documented cancellation status pair can mark the shipment
cancelled; unknown results remain unresolved rather than being treated as
active. Tracking refresh and reconciliation never refund customers or restore
inventory.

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

The cancellation page does not publish an HTTP response schema. The request
builder sends only the documented JSON fields, and the mapper recognizes only
an explicit boolean cancellation result. Any other response is recorded as
uncertain. Reconciliation uses read-only tracking data and conservative status
mapping; unrecognized responses do not change the shipment state. Cancellation
requires explicit administrator confirmation. No live request or cancellation
was made while implementing this workflow.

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

Refund execution is controlled by `RAZORPAY_REFUND_ENABLED`. The local server's
flag is enabled for administrator-controlled manual testing; every refund
requires explicit approval and a manually entered final amount. The backend
service and provider boundary enforce the flag. Actual refunds and production
refund webhook registration have not been performed. See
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
| `SHIPPING_CHECKOUT_ENABLED` | Exact `true`/`false` switch for shipping checkout. The approved local server setting is `true`; do not change production hosting variables automatically. |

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
and the applicable tax treatment must be settled before activation. Four
approved, read-only production rate requests returned a one-record JSON array
with `gross_amount`, `total_amount`, `tax_data`, `charged_weight`, `divisor`,
and `wt_sop_type`. The mapper validates these observed fields and maps
`total_amount` as the candidate courier estimate. The samples do not include
currency or define whether `total_amount` is the final payable carrier amount.

Chargeable prepaid quotes estimate each physical package independently using
one verified single-piece Delhivery rate request per package. The requests use
the package's actual warehouse origin, destination, and calculated chargeable
weight. The implementation does not use an unverified multi-piece request or
assume that combining weights produces an equivalent carrier price. Package
requests are bounded and limited to five concurrent provider calls. Estimates
are aggregated in integer paise; customer shipping charges pass through only
chargeable package rates. Free-shipping package expense remains absorbed by
the business in mixed carts. Verified packaging profiles may consolidate
compatible products only within the same warehouse and shipping policy;
otherwise the conservative individual-package planner remains the fallback.
Each parcel is prepared as an independent shipment for explicit administrator
booking. Test providers are injected only in isolated tests; production uses
the configured provider adapter. Rate estimation requires confirmed currency,
amount/tax meaning, charged-weight/divisor semantics, and carrier rounding.
The business owner has confirmed the INR, tax-inclusive pass-through contract for the configured local server; its
`DELHIVERY_RATE_CURRENCY=INR` and
`DELHIVERY_RATE_CONTRACT_VERIFIED=true` settings enable the captured-fixture
validated rate mapper. This changes no production hosting environment and no
live rate request was made during this implementation. The provider's
documented 50-requests-per-five-minutes limit is IP-wide, while the
application's current rate budget is process-local; multi-instance
deployments need an aggregate limit that stays within the account's IP budget.

The local server's `SHIPPING_CHECKOUT_ENABLED=true` switches physical checkout
to strict quote validation, including verified measurements, a valid package
plan, and a carrier rate where required. Keep this enabled only in the approved
local environment; production hosting variables were not changed.

The server validates quote ownership, expiry, request and item fingerprints,
calculates the order total, and snapshots the quote before creating the
pending order. Razorpay uses that saved total in paise and checks the provider
amount/currency against it. No payment, inventory settlement, or live carrier
request was performed while preparing this integration. The frontend obtains checkout status from
`/api/v1/shipping/checkout-status` and fails closed if it cannot be loaded.
`RAZORPAY_REFUND_ENABLED=true` enables the existing safeguarded manual refund
workflow in the local environment. `RETURN_INVENTORY_RESTORATION_ENABLED`
remains false.

Booking eligibility does not reject an order merely because its customer
shipping charge is non-zero. Shipment creation is available to administrators
when production manual-testing mode is enabled, after explicit confirmation.
Payment capture only confirms the order and settles inventory; it does not
allocate an AWB, create a shipment, or schedule a pickup. Manual cancellation
reconciliation is available through read-only tracking. Carrier updates never
automatically refund a customer or restore inventory.

## Delhivery operation contract status

The official [Delhivery B2C Developer Portal](https://one.delhivery.com/developer-portal/documents/b2c/)
documents the following production endpoints. The server adapter supports
environment-scoped credentials and will not fall back between staging and
production. Admin capability diagnostics distinguish `live_verified`,
`manual_testing`, and `incomplete`. Manual-testing operations remain subject
to authentication, validation, explicit confirmation for mutations, and
conservative response interpretation.

| Operation | Status | Implementation and exact remaining blocker |
| --- | --- | --- |
| PIN serviceability | Live verified | `GET /c/api/pin-codes/json/`; provider response is validated before serviceability is used. |
| Expected delivery time | Live verified | `GET /api/dc/expected_tat`; exposes only the documented configured Surface mode and a normalized duration. |
| Package calculation and rate estimation | Live verified | Internal package planner uses saved verified measurements; the configured INR rate mapper is enabled only with the approved rate contract and validated response fixture. |
| Shipping checkout | Enabled locally | Quote ownership, expiry, server totals, amount/currency, payment and inventory safeguards remain enforced. No production hosting setting was changed. |
| Shipment creation | Manual testing | `POST /api/cmu/create.json`; request uses URL-encoded `format=json&data=...`. Delhivery documentation conflicts on content type and provides no success/error sample. Only an explicit success signal plus an AWB is accepted; other responses become `booking_unknown` and require reconciliation. |
| Booking reconciliation | Manual testing | Uses read-only tracking by known waybill. No documented response envelope/sample exists; supported fields/status pairs are parsed conservatively, and unknown responses cannot authorize retry. |
| Tracking refresh | Manual testing | `GET /api/v1/packages/json/`; recognizes only supported `StatusType`, `Status`, and timestamp fields/status pairs. Response envelope and timestamp format remain undocumented; unrecognized results do not change status. |
| A4 / 4R label retrieval | Manual testing | `GET /api/p/packing_slip`; uses the example's `wbns` parameter, while the parameter table says `waybill`. Accepts a secure HTTPS PDF link, but no response field, URL lifetime, or content-type sample is
published. The URL is redacted from shipment JSON; authenticated A4/4R download
and print actions proxy only bounded PDFs from an allow-listed S3 hostname. |
| Shipment cancellation | Manual testing | `POST /api/p/edit` with documented `waybill` and `cancellation: "true"`. No acknowledgement schema is published; only an explicit boolean result confirms cancellation. Unknown results require reconciliation. |
| External cancellation reconciliation | Manual testing | Read-only tracking recognizes only the documented cancellation status pair; other responses remain unknown. Reconciliation is guarded after courier handover or terminal tracking states. |
| AWB allocation | Incomplete | `GET /waybill/api/bulk/json/` documents count and query-token authentication but no success/error response sample. No safe AWB-pool persistence or duplicate guard exists. Shipment creation can only use an AWB returned with an explicitly recognized create response. |
| Pickup scheduling | Incomplete | `POST /fm/request/new/` request fields are documented, but response/request identifier and reconciliation are not. No persistent cross-order warehouse/date guard exists, so there is no schedule button. |
| Warehouse creation / update | Incomplete | Create/update responses are undocumented; update also conflicts on whether `pin` is required. No operational buttons are exposed. |
| Manual external-AWB recording | Incomplete | No authenticated recording/reconciliation action or unique provider-AWB constraint is implemented. Dashboard-created shipments must not be recorded as verified by assumption. |
| Automatic tracking webhooks | Incomplete | Scan Push authentication, request method, payload, acknowledgement, replay protection, and retry contracts remain unavailable. |

The admin order screen currently exposes **Create Shipment** (explicit
confirmation), **Reconcile booking**, **Reconcile external cancellation**,
**Refresh tracking**, **Retrieve A4/4R label**, and **Cancel shipment**
(explicit confirmation) when the order and provider capability permit them.
Retry is shown only after reconciliation confirms no booking exists. Pickup,
AWB-pool allocation, warehouse create/update, and external-AWB recording remain
unavailable because their persistence or response contracts are incomplete.
Manual refunds remain available through the existing refund-management screen
when the local refund flag is enabled and all eligibility checks pass.

## Validation and operational restrictions

No values are supplied for unknown physical limits, overhead, volumetric
divisor, or shipment package cap. Populate those only after operations confirms
the applicable carrier/account rules and measures the actual packaging.
The local server's previously approved checkout setting remains enabled;
production hosting variables were not changed. Consolidation remains
preview-only. No live Delhivery or Razorpay calls, shipment creation, AWB
allocation, pickup scheduling, cancellation, or refunds were performed as
part of this operation-contract work.
