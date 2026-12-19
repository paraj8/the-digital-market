# Administrator Refund Management

## Admin workflow

1. In the admin sidebar, open **Orders** (`/admin/orders`).
2. Open the order to review. Its order-details modal contains **Refund management**.
3. Wait for the captured payment and Razorpay refund history to verify. If provider history is unavailable or inconsistent, the balance is blocked; do not estimate it manually.
4. Review the captured amount, processed refunds, pending/uncertain reservations, remaining balance, payment/shipment state, available shipment expense evidence, and any verified return receipt and inspection information.
5. Enter any permitted deductions in rupees. Forward delivery, RTO, and other deductions are not populated automatically. Use only actual verified expense evidence; do not infer or invent courier costs.
6. Explain any deductions, enter the refund reason, and choose the final amount. The suggestion is the verified remaining balance minus entered deductions. An amount that differs from the suggestion requires a separate explanation.
7. Review the confirmation totals and explicitly select **Approve and submit refund**. The server independently validates the integer-paise amount and balance.
8. For a pending or uncertain refund, use **Reconcile**. An uncertain request is never automatically resubmitted; do not create another refund while reconciliation is blocked.

The admin order details remain the only refund interface. A partial refund leaves payment status paid. The order is marked refunded only after verified processed refunds equal the captured amount. Refunds do not change order/shipment status, restore inventory, or alter the original order total, invoice, or shipping snapshot.

Opening Refund Management performs read-only Razorpay payment and refund-history requests so the displayed balance can include refunds not created by this application. The refund POST is made only after the explicit admin confirmation.

## Provider events

The existing authenticated Razorpay webhook endpoint is `/api/v1/razorpay/webhook`. Refund events are signature-checked against the raw request body and deduplicated by `x-razorpay-event-id`. Supported event names are `refund.created`, `refund.processed`, `refund.failed`, and `refund.speed_changed`. The webhook stores only the event identifiers and processing outcome, not raw customer/payment payloads. Registering production webhook events is an external activation step and was not performed.

Refund requests use the official payment refund endpoint and always send an explicit integer `amount` plus a persisted `X-Refund-Idempotency` key and receipt. The installed Razorpay Node SDK does not pass this request-specific header through its resource method, so the refund provider uses the existing Razorpay credentials/service with a narrowly scoped direct REST client. It has no automatic retry behavior.

## Refund execution feature flag

Refund initiation is disabled unless the backend process has `RAZORPAY_REFUND_ENABLED=true`. Unset, `false`, or any other value leaves submission disabled at both the service and provider request boundaries; admin confirmation cannot bypass the flag. The admin interface explains this state. Read-only refund reconciliation and authenticated webhooks are not gated by this initiation flag, and ordinary Razorpay payment collection is unaffected. Set the flag only through the approved deployment configuration process after reviewing all activation blockers; this documentation does not change `.env` or deployment settings.

## Razorpay Dashboard webhook setup

In the Razorpay Dashboard, configure the production webhook URL as `https://<production-host>/api/v1/razorpay/webhook` and subscribe to `refund.created`, `refund.processed`, `refund.failed`, and `refund.speed_changed`. Set the webhook secret in the backend deployment secret store and use the exact same secret in the Dashboard. Keep the existing raw-body signature verification enabled. Do not send customer or payment secrets in the URL or event metadata. This is configuration guidance only; no Dashboard webhook was registered or modified.

## Database provisioning

From the server directory, inspect the current configured database and declared indexes:

```powershell
npm run db:provision-refunds
```

This is dry-run by default. It requires `listCollections` and `listIndexes` permissions and reports the database name, target collections, declared indexes, conflicts, proposed changes, and required create permissions. A full initial plan consists of the `paymentrefunds` and `refundwebhookevents` collections and five declared indexes (four refund indexes and one webhook-event index). Index conflicts stop provisioning; the script never drops or replaces collections or indexes and does not write documents.

Only after reviewing the exact dry-run plan and receiving separate approval, the explicit execution form is:

```powershell
npm run db:provision-refunds -- --execute
```

Do not run the execution form as part of this phase. Refund balance locking and webhook processing use MongoDB transactions, so the deployment database must support transactions (replica set or mongos).

## Activation blockers and safeguards

- No refund or production database operation was executed during implementation.
- Production collection/index provisioning requires a separate approval after reviewing the dry-run output.
- Configure and verify the existing Razorpay key, webhook secret, and production refund event subscription through the normal secret/dashboard process; no environment values were changed.
- A production admin request uses a read-only Razorpay verification before a refund can be approved. Provider/network failures block submission.
- Refund records with unknown outcomes reserve their amount until manual reconciliation; no new idempotency key is generated for a retry.
- Forward courier expense evidence is shown only when stored with a valid INR amount. RTO cost, return receipt, and inspection records are not available in the current data model.
