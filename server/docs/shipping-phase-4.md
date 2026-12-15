# Shipping Phase 4: Shipment Booking

## Booking prerequisites

The admin shipment workflow accepts an order only when:

- The order is paid and has persisted Razorpay capture evidence.
- The order's warehouse reservation is consumed and inventory deduction is
  recorded.
- The saved quote is bound to the order and its allocation, package, and
  destination snapshots match the order and reservation.
- Every shipment package has positive saved measurements.
- The chosen provider currently reports the route serviceable.

Legacy paid orders without persisted capture evidence are intentionally
ineligible. Reconcile those payments against Razorpay before enabling shipment
booking for them.

## State semantics

Order `orderStatus` values remain unchanged:

| Transition | Meaning |
| --- | --- |
| `pending` → `confirmed` | Payment settled and inventory is ready. |
| `confirmed` → `processing` | An explicit admin shipment operation has started. |
| `processing` → `shipped` | Every required shipment has provider tracking evidence of handover (`in_transit`, `out_for_delivery`, or `delivered`). |
| `processing`/`shipped` → `delivered` | Every required shipment is confirmed delivered. |
| Any eligible pre-booking order → `cancelled` | Admin cancellation before any courier booking attempt. |

Admins cannot directly set `processing`, `shipped`, or `delivered`. A shipment
with an ambiguous create/cancel outcome remains blocked for retry until
reconciliation resolves it. An order cannot be cancelled after any courier
booking attempt has been persisted, including an attempt with an unknown
outcome.

An ambiguous cancellation uses the existing reconciliation endpoint with a
provider-neutral cancellation target. The provider must confirm either
`cancelled` or `active`; any other result remains `cancellation_unknown`.
Cancellation is not repeated automatically. A delivered tracking state blocks
cancellation, and an in-progress tracking refresh must finish before
cancellation can start. The cancellation transaction rechecks delivery before
committing the final state. A cancellation-confirmation/delivery conflict
remains `cancellation_unknown` for manual resolution.

`fulfilmentStatus` remains separate from payment and order status. `ready`
means consumed inventory is available to fulfil; `booking`/`booking_unknown`
means shipment booking is incomplete or ambiguous; `booked` means every
required AWB is confirmed but carrier handover is not; `partially_shipped`
means at least one, but not every, required shipment has carrier movement;
`shipped` means every required shipment has carrier movement; and `delivered`
means all required shipments are delivered. `shipment_cancelled` identifies a
carrier-cancelled shipment that requires an explicit operational decision;
it does not cancel the order or automatically release inventory. Existing
reservation and reconciliation values remain valid for historical orders.

After carrier cancellation, automatic rebooking and order cancellation are
intentionally blocked: an operator must reconcile the carrier outcome and
choose an order-level resolution before a replacement shipment is created.

## Idempotency and external calls

Shipment attempts are written in a MongoDB transaction before any provider
request. Provider HTTP calls are made only after that transaction commits.
Each warehouse shipment has a stable client reference derived from the order,
quote, warehouse, and package identifiers. A timeout or an unrecognized
response is saved as `booking_unknown`; retries are available only after
reconciliation positively confirms that no shipment exists. Provider,
warehouse, destination, and package snapshots remain distinct per shipment.

Customer shipping remains zero and payment totals are not changed during
shipment booking. COD is not supported.

Shipment routes reuse the existing admin-only middleware: staff accounts
remain excluded, matching the current admin-order API authorization behavior.
Every courier operation is protected server-side; hiding actions in the UI is
not an authorization control.

## Provider contract blocker

The default Delhivery contract enables only staging PIN serviceability and
constructs the documented staging tracking request. Tracking response mapping
remains unsupported, so no provider tracking events can be applied. Shipment
creation, reconciliation, cancellation, rate estimation, and label retrieval
remain fail-closed until their current merchant API documentation and
account-specific requirements are supplied and verified. Cancellation
reconciliation has its own capability flag and remains disabled unless an
account-verified mapping explicitly supports it. Do not add endpoint paths,
headers, or payload fields from assumptions.

## Shipment indexes and database tests

Shipment schema auto-indexing is disabled. Server startup explicitly awaits
`Shipment.createIndexes()` after connecting to MongoDB and before starting
shipment-capable services or listening. Startup fails closed if index creation
fails, including when existing duplicate data prevents creation of a unique
index. Deployment must resolve such index errors before serving requests.

The database-backed concurrency test is skipped unless `MONGO_TEST_URI` has a
database path containing `test` and connects to a replica set or mongos. It
uses a generated `tdm_shipment_test_<pid>_<timestamp>` database, verifies the
live unique indexes with `listIndexes()`, and drops only that generated
database. Run it only against a dedicated disposable replica set, for example
from the `server` directory in PowerShell:

```powershell
$env:MONGO_TEST_URI = "mongodb://127.0.0.1:27017/tdm_test?replicaSet=rs0"
node --test test/shipping_booking.integration.test.js
```

The local MongoDB instance must already have the `rs0` replica set initiated.
Never point this test at production or shared data.

## Delhivery sandbox verification checklist

Once the remaining verified account contracts are available:

1. Configure the sandbox base URL, environment, server-only token, and
   operation-specific request/response mappings; confirm capabilities are
   enabled only for mapped operations.
2. Verify the staging PIN serviceability response against the normalized
   contract for every warehouse origin in a split order; add a separate
   verified rate contract before requesting rates.
3. Generate one shipment with multiple packages and verify the provider gets
   only the saved package measurements, prepaid mode, destination snapshot,
   and stable client reference.
4. Repeat the same admin request and confirm no duplicate shipment is booked.
5. Simulate a timeout after provider acceptance; verify the attempt remains
   unknown and a retry is rejected until reconciliation finds the provider
   shipment or confirms it is absent.
6. Confirm a reconciled `not_found` permits retry using the same stable
   idempotency reference; verify AWB and provider reference are persisted.
7. Verify label and cancellation mappings separately, including ambiguous
   cancellation handling. Verify an actual tracking response schema before
   mapping or applying tracking events.
8. For multi-warehouse orders, verify partial booking/tracking does not mark
   the order shipped or delivered until every required shipment reaches the
   corresponding state.
9. Verify provider errors displayed to admins contain no credentials or raw
   customer payloads.

No live or sandbox courier request was made while the account contract was
unavailable.
