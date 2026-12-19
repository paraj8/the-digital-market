# Shipping Phase 3: Checkout Integration

Phase 3 binds a valid shipping quote to a pending order and its inventory
reservation. The backend remains authoritative for product prices, coupon and
automatic discounts, tax, shipping, and final order totals. Client-submitted
subtotal, discounts, tax, shipping charges, and totals are rejected. The
customer shipping charge remains zero; the courier estimate is stored
separately. COD remains unavailable, and this phase does not book shipments.

## Controlled rollout

The backend flag is the single activation source:

- Server: `SHIPPING_CHECKOUT_ENABLED=true`

The frontend reads the public `/api/v1/shipping/checkout-status` endpoint at
runtime and fails closed if the status cannot be loaded. Leave the server flag
unset or `false` until the account-specific contracts required for the complete
quote flow, including rate estimation, are verified and all staging tests
pass. The staging PIN serviceability operation is configured, but rate
estimation remains unsupported; this alone is not sufficient to enable
checkout. Invalid server flag values fail with
`SHIPPING_CONFIGURATION_INVALID`.

The existing quote TTL is 10 minutes by default and is configurable through
`SHIPPING_QUOTE_TTL_MINUTES`. A quote must be unexpired and match the current
owner, delivery address, checkout mode, cart/product/variant quantities,
shipping measurements, allocation preview, and package plan when the pending
order is created. The quote is atomically bound to that order in the same
MongoDB transaction as order creation and stock reservation. Once bound, quote
expiry does not change the order destination or payment amount.

## Mandatory PIN serviceability

Physical-product orders require verified Delhivery PIN serviceability whether
or not either quote-checkout rollout flag is enabled. The serviceability check
is PIN-only; it does not request carrier rates and does not change the
customer's zero shipping charge. It requires a valid six-digit Indian PIN,
prepaid support, pickup support, and a non-ODA result. Digital-only orders do
not require delivery evidence.

When `SHIPPING_CHECKOUT_ENABLED=false`, order creation preserves the legacy
pricing path: totals are calculated from server-validated product prices and
discounts, with no separate customer shipping charge. Physical goods use the
order shipping method `included` to distinguish that legacy pricing from a
product explicitly configured for free shipping. This path does not require a
shipping quote, verified measurements, packaging profiles, packing rules, or
carrier rate availability. PIN serviceability evidence, inventory reservation,
server-side totals, and payment verification remain required.

When `SHIPPING_CHECKOUT_ENABLED=true`, physical checkout uses the strict quote
path. It requires currently verified measurements, valid package planning, and
a valid server-side quote; missing or unavailable rates must block checkout.
Do not enable this mode until its provider contract and operational tests are
complete.

The backend returns an opaque evidence ID to the authenticated customer. It is
bound server-side to the customer, saved address contents and PIN, current
cart/product quantities, shipping configuration, allocation, and package plan.
The default evidence lifetime is five minutes; configure
`SHIPPING_SERVICEABILITY_EVIDENCE_TTL_MINUTES` from 1 to 60 minutes. Order
creation rechecks the fingerprint and atomically claims the evidence in the
same transaction as the order and inventory reservation. The order retains a
serviceability snapshot so payment and fulfilment checks do not depend on the
short-lived evidence record.

At the time of this phase's original validation, the default Delhivery PIN
contract permitted staging only. Current production manual-testing eligibility,
checkout activation, and shipment-operation status are documented in
[Shipping Operational Setup](./shipping-operational-setup.md). Never send a
staging token to production.

## Payment behavior

Razorpay order amounts continue to use the saved backend order total and the
existing `Math.round(totalAmount * 100)` paise rounding. Successful Razorpay
order creation stores the paise amount, INR currency, and lock time; the order
total cannot subsequently be changed through document saves. Verification
checks the provider order and payment amount/currency against this snapshot.
Razorpay order creation for physical orders also requires persisted
serviceability evidence. Legacy pending physical orders without evidence are
reverified against Delhivery before a Razorpay payment order is created. If a
captured legacy payment arrives without valid evidence, payment capture is
preserved and the order remains in `reconciliation_required`; it is not made
ready for fulfilment. Already-paid historical orders remain compatible.

Before Phase 3, Razorpay verification accepted both `authorized` and `captured`
payments for order settlement. It now settles only a `captured` payment.
Authorized payments remain pending and retain their reservation while the
outcome is unresolved. This does not change Razorpay's account-level capture
policy or request manual capture; confirm that the configured Razorpay account
continues to capture payments as expected.

If a captured payment has mismatched amount/currency, or the reservation has
expired and stock cannot be safely reacquired, the order is marked
`reconciliation_required`. It is not marked ready for fulfilment. The payment
status endpoint exposes this state to the customer-facing payment result.

## Manual verification

1. Keep both quote rollout flags disabled. Confirm digital-only checkout keeps
   its existing behavior and physical checkout requires PIN serviceability.
2. In a disposable replica-set staging database, configure verified provider
   credentials/contracts and enable both flags only after the full quote
   contract is available.
3. Confirm changing address/cart invalidates the serviceability evidence. The
   UI must show the verification state and must not expose raw provider errors.
4. Attempt order creation with an expired, foreign, used, address-mismatched,
   or stale-cart quote; confirm no order or reservation is committed.
5. Submit forged subtotal/discount/tax/shipping/total values; confirm the
   backend rejects them and does not create an order.
6. Confirm a valid quote is bound once and the reservation/order/quote binding
   rolls back together on reservation or quote-claim failure.
7. Verify the Razorpay order amount matches the saved order total in paise.
   Confirm an `authorized` payment remains pending, while a captured payment
   consumes its reservation exactly once.
8. Simulate a late capture after reservation release, both with available and
   unavailable stock. The unavailable-stock case must remain in reconciliation
   and must not become fulfilment-ready.

Do not run database integration tests against production or a non-disposable
database. Courier booking and webhooks are not part of this phase.
