import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiTrash2 } from "react-icons/fi";

import { useCart } from "../../../features/cart/hooks/useCart";

import {
  useRemoveCartItem,
  useUpdateCartItem,
} from "../../../features/cart/hooks/useCartMutations";
import DeliveryPinCheck, {
  type DeliveryAvailabilityState,
} from "../../../components/common/DeliveryPinCheck";
import { useAuthSession } from "../../../../auth/authSessionContext";
import { useAddresses } from "../../../features/addresses/hooks/useAddresses";

function CartPage() {
  const { customerToken, customerUser, customerValidating } = useAuthSession();
  const isAuthenticated = Boolean(
    customerToken && customerUser && !customerValidating
  );
  const accountKey =
    customerUser?.id ?? customerUser?._id ?? customerUser?.email ?? "anonymous";
  const { data: addresses = [] } = useAddresses({
    enabled: isAuthenticated,
    accountKey: String(accountKey),
  });
  const [deliveryState, setDeliveryState] =
    useState<DeliveryAvailabilityState>({
      status: "none",
      pinCode: null,
      selectedAddressId: null,
    });
  const [deliverySelection, setDeliverySelection] = useState<{
    selectedAddressId: string | null;
    pinCode: string;
  }>({ selectedAddressId: null, pinCode: "" });
  const {
    data,
    isLoading,
    error,
  } = useCart();

  const removeMutation =
    useRemoveCartItem();

  const updateMutation =
    useUpdateCartItem();

  const navigate = useNavigate();

  if (isLoading) {
    return (
      <div className="p-6">
        Loading cart...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6">
        Failed to load cart
      </div>
    );
  }

  if (
    !data ||
    data.items.length === 0
  ) {
    return (
      <section className="mx-auto max-w-7xl px-4 py-8">
        <div
          className="
            rounded-2xl
            border border-white/10
            bg-[#121826]
            p-10
            text-center
          "
        >
          <h2 className="text-2xl font-semibold">
            Your cart is empty
          </h2>

          <p className="mt-3 text-slate-400">
            Start adding products to
            your cart.
          </p>
        </div>
      </section>
    );
  }

  const deliveryPinContextKey = JSON.stringify(
    data.items.map((item) => ({
      productId: item.product._id,
      variantId: item.variantId ?? item.variant?._id ?? null,
      quantity: item.quantity,
      warehouses: item.product.warehouseInventory?.map((assignment) => [
        assignment.warehouseId,
        assignment.variantId ?? null,
        assignment.quantity,
        assignment.reservedQuantity ?? 0,
      ]),
    }))
  );

  return (
    <section className="mx-auto max-w-7xl px-4 py-8">
      {/* Header */}

      <div className="mb-8">
        <h1 className="text-3xl font-bold">
          Shopping Cart
        </h1>

        <p className="mt-2 text-slate-400">
          Review your items before checkout
        </p>
      </div>

      <div
        className="
          grid
          gap-6
          lg:grid-cols-[1fr_350px]
        "
      >
        {/* Cart Items */}

        <div className="space-y-4">
          {data.items.map((item) => {
            const imageUrl =
              item.product.images?.[0]?.url ||
              "https://placehold.co/300x300";

            return (
              <div
                key={item._id}
                className="
                  flex
                  gap-4
                  rounded-2xl
                  border border-white/10
                  bg-[#121826]
                  p-4
                "
              >
                {/* Product Image */}

                <img
                  src={imageUrl}
                  alt={item.product.title}
                  className="
                    h-24
                    w-24
                    rounded-xl
                    object-cover
                  "
                />

                <div className="flex flex-1 flex-col">
                  {/* Product Info */}

                  <h3 className="font-semibold">
                    {item.product.title}
                  </h3>

                  <p className="mt-1 text-sm text-slate-400">
                    {item.product.brand}
                  </p>
                  {Object.entries(
                    item.variantAttributes ??
                      item.variant?.attributes ??
                      {}
                  ).map(([name, value]) => (
                    <p
                      key={name}
                      className="mt-1 text-sm text-slate-300"
                    >
                      {name}: {value}
                    </p>
                  ))}
                  {item.variant?.sku && (
                    <p className="mt-1 text-xs text-slate-500">
                      SKU: {item.variant.sku}
                    </p>
                  )}
                  {item.variantUnavailable && (
                    <p className="mt-2 text-sm text-red-400">
                      This item is no longer available. Remove it to continue.
                    </p>
                  )}

                  {/* Bottom Row */}

                  <div className="mt-auto flex items-center justify-between">
                    <span className="font-bold">
                      ₹
                      {Number(
                        item.subtotal
                      ).toLocaleString("en-IN")}
                    </span>

                    {/* Quantity Controls */}

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          updateMutation.mutate({
                            itemId: item._id,
                            quantity:
                              Math.max(
                                1,
                                item.quantity - 1
                              ),
                          })
                        }
                        disabled={
                          updateMutation.isPending ||
                          Boolean(item.variantUnavailable)
                        }
                        className="
                          rounded-lg
                          border border-white/10
                          px-3 py-1
                          transition
                          hover:bg-white/5
                          disabled:opacity-50
                        "
                      >
                        -
                      </button>

                      <span>
                        {item.quantity}
                      </span>

                      <button
                        type="button"
                        onClick={() =>
                          updateMutation.mutate({
                            itemId: item._id,
                            quantity:
                              item.quantity + 1,
                          })
                        }
                        disabled={
                          updateMutation.isPending ||
                          Boolean(item.variantUnavailable) ||
                          (item.product.trackInventory &&
                            !item.product.allowBackorder &&
                            item.quantity >=
                              (item.variant?.stock ?? item.product.stock))
                        }
                        className="
                          rounded-lg
                          border border-white/10
                          px-3 py-1
                          transition
                          hover:bg-white/5
                          disabled:opacity-50
                        "
                      >
                        +
                      </button>

                      {/* Remove */}

                      <button
                        type="button"
                        onClick={() =>
                          removeMutation.mutate(
                            item._id
                          )
                        }
                        disabled={
                          removeMutation.isPending
                        }
                        className="
                          rounded-lg
                          p-2
                          text-red-400
                          transition
                          hover:bg-red-500/10
                          disabled:opacity-50
                        "
                      >
                        <FiTrash2 />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Summary */}

        <div
          className="
            h-fit
            rounded-2xl
            border border-white/10
            bg-[#121826]
            p-6
          "
        >
          <div className="mb-6">
            <DeliveryPinCheck
              context={{ mode: "cart" }}
              contextKey={deliveryPinContextKey}
              addresses={isAuthenticated ? addresses : []}
              accountKey={String(accountKey)}
              onStateChange={setDeliveryState}
              onSelectionChange={setDeliverySelection}
            />
          </div>
          <h2
            className="
              mb-6
              text-xl
              font-semibold
            "
          >
            Order Summary
          </h2>

          <div className="space-y-4">
            <div className="flex justify-between">
              <span className="text-slate-400">
                Items
              </span>

              <span>
                {data.totalItems}
              </span>
            </div>

            <div className="flex justify-between">
              <span className="text-slate-400">
                Shipping
              </span>
              <span className={
                deliveryState.status === "serviceable"
                  ? "text-emerald-300"
                  : deliveryState.status === "unserviceable"
                    ? "text-amber-200"
                    : "text-slate-300"
              }>
                {deliveryState.status === "checking"
                  ? "Checking delivery availability"
                  : deliveryState.status === "serviceable"
                    ? "Delivery available"
                    : deliveryState.status === "unserviceable"
                      ? "Delivery unavailable"
                      : deliveryState.status === "error"
                        ? "Unable to check delivery"
                        : "Enter delivery PIN code"}
              </span>
            </div>

            <div className="border-t border-white/10 pt-4">
              <div className="flex justify-between text-lg font-bold">
                <span>Items subtotal</span>
                <span>
                  ₹{Number(data.totalAmount).toLocaleString("en-IN")}
                </span>
              </div>
              {deliveryState.status === "serviceable" ? (
                <div className="mt-3 space-y-1 text-xs text-slate-400">
                  <p>Delivery: Available</p>
                  <p>Shipping charges: Calculated at checkout</p>
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-400">
                  Shipping charges: Calculated at checkout
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={data.items.some(
              (item) => item.variantUnavailable
            )}
            onClick={() =>
              navigate("/checkout", {
                state: {
                  mode: "cart",
                  selectedAddressId:
                    deliverySelection.selectedAddressId ?? undefined,
                  deliveryPinCode:
                    deliverySelection.pinCode || undefined,
                },
              })
            }
            className="
              mt-6
              w-full
              rounded-xl
              bg-gradient-to-r
              from-violet-600
              to-blue-600
              py-3
              font-semibold
              transition
              hover:opacity-90
              disabled:cursor-not-allowed
              disabled:opacity-50
            "
          >
            {data.items.some((item) => item.variantUnavailable)
              ? "Remove Unavailable Items"
              : "Proceed To Checkout"}
          </button>
        </div>
      </div>
    </section>
  );
}

export default CartPage;