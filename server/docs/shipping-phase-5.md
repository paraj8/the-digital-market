# Shipping Phase 5: Tracking and Webhook Processing

## Tracking event handling

Provider responses are normalized by the provider adapter and stored as
immutable `TrackingEvent` records. Existing embedded shipment history is
preserved for compatibility; polling no longer replaces it. Duplicate events
are recorded as receipts and do not create a second canonical event.

Provider occurrence timestamps are authoritative. Missing or invalid timestamps
remain visible to admins with a timestamp issue and are not applied to shipment
state. Out-of-order events remain in history but do not regress the current
state. For conflicting events with the same stored timestamp, the first
nonterminal event committed wins; `delivered` may win a tie because it is
terminal. `delivered` and `lost` cannot regress through ordinary tracking
updates. `exception` and `lost` are operational states and never automatically
cancel an order, shipment, or payment.

Event workers claim work with an atomic database update and a lease. A lease
allows recovery after a worker exits unexpectedly; a periodic scheduler alone
is not treated as distributed coordination. Failed events can be retried by
an admin, and the retry is recorded as a manual receipt.

## Webhook receipt and processing

`POST /api/v1/shipping/webhooks/:providerId` is public but rate-limited.
Provider adapters must verify the raw request body and return only normalized
tracking data plus their verified acknowledgement contract. The backend
persists a delivery receipt and normalized events before returning that
acknowledgement. Processing runs separately through database-claimed worker
leases. Unique provider/account/delivery indexes deduplicate deliveries;
canonical event indexes deduplicate individual events. Failed delivery
processing is retried and can be re-queued by an admin.

Delhivery tracking webhooks remain fail-closed. No Delhivery signature format,
payload, or acknowledgement behavior is assumed or implemented. The staging
tracking request path exists, but response mapping remains unsupported until
an actual account response schema is verified; the adapter cannot produce
events from it. Webhook verification remains disabled until the current
merchant contract and account-specific requirements have been verified.

## APIs and interfaces

- `GET /api/v1/orders/:id/tracking` returns only the authenticated customer's
  tracking timeline. Legacy orders without shipments return an empty timeline.
- `GET /api/v1/admin/orders/:id/shipments/:shipmentId/tracking-events` returns
  normalized events and safe processing outcomes.
- `POST /api/v1/admin/orders/:id/shipments/:shipmentId/tracking-events/:eventId/retry`
  retries a failed canonical event and records the admin actor.
- `GET /api/v1/admin/shipping/tracking-webhooks?status=failed` lists safe
  delivery-receipt summaries.
- `POST /api/v1/admin/shipping/tracking-webhooks/:deliveryId/retry` re-queues
  a failed delivery receipt and records the admin actor.

The customer and admin views distinguish timestamps from courier event
descriptions, show multiple shipments independently, and surface exception/lost
states without changing payment or order cancellation.

## Index readiness

Shipment, canonical tracking event, tracking receipt, and webhook delivery
indexes are explicitly created and awaited before the server starts listening.
Index creation errors fail startup. In particular, delivery and event
idempotency depends on their unique database indexes; do not serve tracking
webhooks if index creation has not completed.

## Tests

Run the backend unit and regression suite from `server`:

```powershell
npm test
```

The MongoDB integration test is opt-in and drops only its explicitly named
database. Run it only on a dedicated disposable replica set or mongos:

```powershell
$env:MONGO_TEST_URI = "mongodb://127.0.0.1:27017/the_digital_market_tracking_test?replicaSet=rs0"
$env:RUN_DISPOSABLE_MONGO_TESTS = "1"
node --test test/tracking_events.integration.test.js
```

The database name must match `the_digital_market_tracking_test` (optionally
with a lowercase alphanumeric suffix), and the instance must report a replica
set or mongos. The test verifies indexes using `listIndexes()`, concurrent
event claiming, unique event keys, and transaction rollback. Never set these
variables for production or shared databases.

## Staging checks

1. Keep both shipping checkout rollout flags disabled.
2. Verify startup logs index readiness before accepting requests.
3. Use mock providers to verify duplicate, delayed, invalid-time, exception,
   lost, and delivered events; confirm existing embedded history remains.
4. Verify webhook receipts are durable before acknowledgement and that
   duplicate deliveries do not enqueue a second delivery.
5. Simulate a worker failure and lease expiry; verify the receipt/event can be
   retried without duplicate canonical history.
6. Confirm customer tracking requires ownership and never exposes ignored
   events, account references, raw webhook bodies, or provider credentials.
7. Do not apply Delhivery tracking events until an actual account response
   schema is verified. Keep webhook verification disabled until its
   account-specific contract is verified. No courier or payment requests
   were made as part of this phase.
