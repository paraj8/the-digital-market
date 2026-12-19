import { useOrderTracking } from "../../../../features/orders/hooks/useOrderTracking";

const formatStatus = (status: string) =>
  status.replace(/_/g, " ");

function OrderTrackingTimeline({ orderId }: { orderId: string }) {
  const { data, isLoading, isError } = useOrderTracking(orderId);

  if (isLoading) {
    return (
      <div className="rounded-2xl border border-white/10 bg-[#111827] p-5">
        <p className="text-sm text-slate-400">Loading delivery updates...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rounded-2xl border border-red-500/20 bg-red-500/10 p-5">
        <p className="text-sm text-red-200">
          Delivery updates could not be loaded.
        </p>
      </div>
    );
  }

  if (!data?.shipments.length) return null;

  return (
    <section className="space-y-4 rounded-2xl border border-white/10 bg-[#111827] p-5">
      <div>
        <h2 className="text-lg font-semibold text-white">Delivery tracking</h2>
        <p className="mt-1 text-sm capitalize text-slate-400">
          {formatStatus(data.fulfilmentStatus)}
        </p>
      </div>

      {data.fulfilmentStatus === "partially_shipped" && (
        <p className="rounded-lg border border-sky-500/20 bg-sky-500/10 p-3 text-sm text-sky-100">
          This order is being delivered in multiple shipments. Updates may
          arrive at different times.
        </p>
      )}
      {data.fulfilmentStatus === "tracking_exception" && (
        <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-sm text-amber-100">
          A delivery exception was reported. The order has not been
          automatically cancelled.
        </p>
      )}

      <div className="space-y-4">
        {data.shipments.map((shipment, index) => (
          <article
            key={shipment.shipmentId}
            className="rounded-xl border border-white/10 bg-slate-950/40 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-medium capitalize text-white">
                  Shipment {index + 1} · {formatStatus(shipment.status)}
                </h3>
                <p className="mt-1 text-xs capitalize text-slate-500">
                  {shipment.providerId.replace(/_/g, " ")}
                  {shipment.trackingIdentifier
                    ? ` · Tracking ID ${shipment.trackingIdentifier}`
                    : ""}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Last successful tracking refresh:{" "}
                  {shipment.lastFetchedAt
                    ? new Date(shipment.lastFetchedAt).toLocaleString("en-IN")
                    : "Unavailable"}
                </p>
              </div>
              {shipment.status === "exception" ||
              shipment.status === "lost" ? (
                <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs capitalize text-amber-200">
                  {formatStatus(shipment.status)} reported
                </span>
              ) : null}
            </div>

            {shipment.status === "unknown" && (
              <p className="mt-3 text-sm text-slate-400">
                Current courier status is not available yet.
              </p>
            )}

            {shipment.events.length ? (
              <ol className="mt-4 space-y-3 border-l border-white/10 pl-4">
                {shipment.events.map((event, eventIndex) => (
                  <li
                    key={`${event.eventCode}-${event.occurredAt ?? "unknown"}-${eventIndex}`}
                    className="relative"
                  >
                    <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-violet-300" />
                    <p className="text-sm capitalize text-slate-200">
                      {formatStatus(event.status)}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {event.occurredAt
                        ? new Date(event.occurredAt).toLocaleString("en-IN")
                        : "Time unavailable from courier"}
                      {event.location &&
                        ` · ${[event.location.city, event.location.state, event.location.country]
                          .filter(Boolean)
                          .join(", ")}`}
                    </p>
                    {event.description && (
                      <p className="mt-1 text-sm text-slate-400">
                        {event.description}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-4 text-sm text-slate-500">
                No courier updates are available yet.
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export default OrderTrackingTimeline;
