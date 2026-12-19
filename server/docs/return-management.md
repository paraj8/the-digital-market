# Warehouse Return and RTO Management

## Scope and safeguards

The admin return workflow uses one persistent `WarehouseReturnCase` per original shipment. Cases and their item lines reference immutable order/shipment/package/product/variant snapshots; return activity does not rewrite order totals, payment status, shipment status, or historical snapshots.

Delhivery tracking does not create or advance return records. An administrator records externally verified RTO/return information with an explanation and evidence. Physical package receipt and product inspection each require explicit administrator confirmation.

Razorpay refunds remain a separate administrator-reviewed workflow. A return case never submits a refund. `RAZORPAY_REFUND_ENABLED` remains default-disabled and must not be enabled without separate approval.

Return inventory restoration is implemented behind the default-disabled `RETURN_INVENTORY_RESTORATION_ENABLED` backend flag. Keep it unset or set to `false` until production provisioning, transaction support, permissions, and separate activation approval are confirmed. The flag is enforced in both return orchestration and the inventory mutation boundary.

## Admin workflow

1. Open **Admin → Orders**, select the order, then review **Return and RTO readiness** against the original shipment package snapshots.
2. Record a case only after independently verifying physical handover or return eligibility. Select the authorized quantity in the original sellable unit, enter the external verification note, cite evidence, and confirm the handover check. One case is permitted per source shipment.
3. Use **Admin → Returns and RTO** for the warehouse queue. Search by order ID/AWB; filter by receiving warehouse, lifecycle status, date, and page. The same case can also be opened from order details.
4. Record the physical returned package at the actual receiving warehouse. Enter received quantities by package/item, confirm physical receipt, and close receipt only when all expected deliveries have been resolved. Closing records the remaining authorized quantity as missing.
5. Inspect received products in their original sellable units. Each inspected unit must be classified as sellable, damaged, or mismatched. Missing is calculated from authorized minus received and is never added to stock.
6. Resolve damaged/mismatched units by explicit quarantine or disposal. Only verified sellable quantities can be restored, and only to the selected active receiving warehouse and matching product variant. The inventory flag and explicit administrator approval are both required.
7. Record forward/RTO expenses only when actual evidence is available. Forward expense must match the shipment's saved actual courier cost; RTO expenses require evidence. Unavailable expenses remain unavailable and are never estimated.
8. Use **Refund Management** on the order to review captured balance, previous refunds, return receipt/inspection, and verified expenses. Enter any policy-permitted deductions and final amount manually; no refund is automatic. Resolve the return refund review with processed refund IDs or an explicitly reasoned no-refund outcome.
9. Complete the case only after receipt is closed, inspection is explicitly recorded, inventory/non-sellable disposition is resolved, and refund review is resolved. A partial return never marks the whole order returned.

Lifecycle:

`rto_initiated → return_in_transit → received → inspection_pending → inspection_completed → inventory_adjustment_pending → refund_review → completed`

The lifecycle is independent from order, payment, shipment, and refund states. Verified internal transitions and actions append actor/time/reason/evidence to audit history. Provider events do not confirm receipt, inspection, stock restoration, or refunds.

## Persistence and indexes

The additive `WarehouseReturnCase` model stores source shipment/AWB and warehouse snapshots, immutable item references and original shipped quantities, authorized/received/sellable/damaged/missing/mismatched quantities, receipt and inspection records, verified expense evidence, inventory adjustment references, refund review references, and audit history. It supports multiple packages, partial quantities, and multiple receipts/inspections within the one source-shipment case. Before physical receipt begins, an administrator can authorize additional quantities against an already-authorized source package item; the reason, evidence, actor, quantities, and timestamp are recorded. Shipment and order-wide sellable-unit limits are checked again transactionally.

The existing `InventoryAdjustment` ledger adds return-case/line references and `warehouse_return_restoration`. Its unique idempotency index is scoped to return adjustments:

- `unique_inventory_adjustment_per_return_line`: `{ sourceReturnCase: 1, sourceReturnLineKey: 1 }`, unique, partial filter requiring an ObjectId case reference and string line key.

Declared `WarehouseReturnCase` indexes:

- `unique_return_case_per_source_shipment`: `{ sourceShipment: 1 }`, unique.
- `return_cases_by_order`: `{ order: 1, createdAt: -1 }`.
- `warehouse_return_queue`: `{ receivingWarehouse: 1, status: 1, updatedAt: -1 }`.
- `return_cases_by_awb`: `{ sourceAwb: 1 }`.
- `return_cases_by_status`: `{ status: 1, updatedAt: -1 }`.

Both return collections/models disable automatic collection creation/indexing. The InventoryAdjustment model disables automatic index creation so the new unique idempotency index is provisioned explicitly.

## Provisioning

From `server`:

```powershell
npm run db:provision-returns
```

This is a read-only dry run by default. It reports the configured database host/name and `NODE_ENV` without credentials, relevant order/product/warehouse/inventory/return document counts, collection/index presence or conflicts, duplicate groups that could block unique indexes, transaction topology/session support, inspectable privileges, required permissions, and proposed changes. It creates no collection/indexes and inserts no documents. The target must be independently confirmed as the intended production database before any execution approval.

Only after separate approval of the exact target and plan:

```powershell
npm run db:provision-returns -- --execute
```

The execution path creates the new `warehousereturncases` collection if absent and missing declared indexes. The existing `inventoryadjustments` collection is required and is never created, dropped, or replaced. Conflicting same-key indexes cause the script to stop without modifying them.

Required inspection permissions: `listCollections`, `listIndexes`, and `find` (including read-only aggregation for duplicate detection), plus `hello`/`connectionStatus` where supported. Required execution permissions: `createCollection` on `warehousereturncases` if missing and `createIndex` on each collection with missing indexes. Transactional application work requires a replica set or mongos topology with logical sessions. Provisioning has not been executed against any database.

## Activation blockers

- Confirm the intended production target; the currently configured development target is not production. Run and review a fresh dry run against the approved target before seeking separate provisioning approval.
- Confirm production transaction topology, `createCollection`/`createIndex` permissions, backups, and monitoring.
- Keep `RETURN_INVENTORY_RESTORATION_ENABLED` unset/false until database readiness and separate mutation approval.
- Keep `RAZORPAY_REFUND_ENABLED` unset/false until separate financial activation approval.
- No live Delhivery RTO contract/mapping is configured. Do not infer one from forward tracking events.
- Shipping checkout remains disabled; consolidation remains preview-only.
