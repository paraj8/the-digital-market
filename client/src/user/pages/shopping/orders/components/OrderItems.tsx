import type { OrderItem } from "../../../../features/orders/types/order";

interface OrderItemsProps {
  items: OrderItem[];
}

const formatCurrency = (value: number) =>
  `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function OrderItems({ items }: OrderItemsProps) {
  return (
    <div className="divide-y divide-white/10">
      {items.map((item, index) => (
        <div
          key={`${item.product}-${index}`}
          className="flex min-w-0 gap-3 py-3 first:pt-0 last:pb-0 sm:gap-4"
        >
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0B0F19] sm:h-[72px] sm:w-[72px]">
            {item.image ? (
              <img
                src={item.image}
                alt={item.title}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center px-1 text-center text-[10px] text-slate-500">
                No image
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="break-words text-sm font-medium leading-5 text-white">
              {item.title}
            </h3>
            {item.attributes &&
              Object.entries(item.attributes).map(([name, value]) => (
                <p key={name} className="mt-1 break-words text-xs text-slate-400">
                  {name}: {value}
                </p>
              ))}
            {item.sku && (
              <p className="mt-1 break-all text-xs text-slate-500">
                SKU: {item.sku}
              </p>
            )}
            <p className="mt-2 text-xs text-slate-400">
              Qty {item.quantity} · {formatCurrency(item.price)} each
            </p>
          </div>

          <div className="max-w-[88px] shrink-0 pt-0.5 text-right sm:max-w-none">
            <p className="text-sm font-semibold tabular-nums text-white">
              {formatCurrency(item.subtotal)}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

export default OrderItems;
