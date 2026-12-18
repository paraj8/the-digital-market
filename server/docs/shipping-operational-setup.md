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

## Validation and operational restrictions

No values are supplied for unknown physical limits, overhead, volumetric
divisor, or shipment package cap. Populate those only after operations confirms
the applicable carrier/account rules and measures the actual packaging.
Production checkout remains disabled. Consolidation is preview-only: no live
Delhivery request, shipment creation, AWB allocation, automatic product
correction, or packaging stock tracking is part of this setup.
