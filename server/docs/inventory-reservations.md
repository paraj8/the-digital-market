# Warehouse inventory reservations

Warehouse-managed checkout items are reserved in the same MongoDB transaction
that creates the pending order. The allocation planner continues to prefer one
warehouse and splits across warehouses only when necessary. Available stock is
on-hand quantity minus reserved quantity; reservations are not deducted from
on-hand until payment settlement.

`INVENTORY_RESERVATION_TTL_MINUTES` sets the reservation lifetime in whole
minutes (1–1440; default 15). The server processes expiries once a minute after
connecting to MongoDB. MongoDB must support transactions (a replica set or
mongos). There is deliberately no TTL deletion index: reservation history and
ambiguous payment outcomes must remain available for reconciliation.

An expiry releases stock only when no payment attempt or provider order is
recorded. If payment may be in flight, the reservation is retained and the
order is marked `reconciliation_required`. A provider-confirmed failure releases
the reservation. A successful settlement consumes it once by reducing both
on-hand and reserved quantities. If settlement cannot consume or reacquire the
required stock, the order is marked paid with fulfilment state
`reconciliation_required`; it must not be fulfilled automatically.

Cancellation while payment may still be in flight retains the reservation and
keeps its in-progress marker until provider confirmation. If capture is later
reported for a cancelled order, payment is recorded but the order remains
cancelled and requires manual reconciliation; stock is not consumed or
fulfilled automatically.

The Razorpay checkout failure callback is not authoritative. Once a Razorpay
order exists, a client-reported dismissal/failure does not release inventory;
the system waits for provider confirmation. If no provider event arrives, an
operator must reconcile the payment with Razorpay before releasing or consuming
the held stock. There is not yet an admin reconciliation workflow.

Payment settlement intentionally preserves the existing Razorpay verification
policy: verification accepts both `authorized` and `captured` payments and
settles either as paid. Settlement consumes inventory and marks the order paid;
whether an authorization is captured is governed by the existing Razorpay
account/provider behavior. This phase does not change capture configuration or
policy.

Shipping charge remains zero. COD and courier API calls are not part of this
phase.
