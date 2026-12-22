
import {
  FiCheckCircle,
  FiCreditCard,
  FiMapPin,
  FiLoader,
} from "react-icons/fi";
import { Link } from "react-router-dom";

import type {
  CheckoutAddress,
  CheckoutItem,
  CheckoutSummary,
  PaymentMethod,
} from "../../../features/checkout/types/checkout";

interface CheckoutReviewProps {
  items: CheckoutItem[];
  address: CheckoutAddress | null;
  summary: CheckoutSummary;
  additionalDiscount: number;
  additionalDiscountName?: string;
  couponCode: string | null;
  couponDiscount: number;
  discountQueryError: string | null;
  paymentMethod: PaymentMethod;
  deliveryEstimate?: string | null;
  shippingLabel?: string;
  payableAmountLabel?: string;
  confirmLabel?: string;
  showShipping?: boolean;
  onConfirm: () => void | Promise<void>;
  confirming?: boolean;
  verificationPending?: boolean;
  disabled?: boolean;
}

const formatPrice = (amount: number) =>
  `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function CheckoutReview({
  items,
  address,
  summary,
  additionalDiscount,
  additionalDiscountName,
  couponCode,
  couponDiscount,
  discountQueryError,
  paymentMethod,
  deliveryEstimate = null,
  shippingLabel,
  payableAmountLabel,
  confirmLabel = "Confirm & Pay",
  showShipping = true,
  onConfirm,
  confirming = false,
  verificationPending = false,
  disabled = false,
}: CheckoutReviewProps) {
  const isDisabled =
    !address ||
    items.length === 0 ||
    disabled ||
    confirming ||
    verificationPending;

  return (
    <div
      className="
        rounded-2xl
        border border-white/10
        bg-[#121826]
        p-6
      "
    >
      {/* Header */}

      <div className="flex items-center gap-3">
        <div
          className="
            flex
            h-10
            w-10
            items-center
            justify-center
            rounded-xl
            bg-violet-500/10
            text-violet-400
          "
        >
          <FiCheckCircle size={20} />
        </div>

        <div>
          <h2 className="text-lg font-semibold">
            Review Your Order
          </h2>

          <p className="mt-1 text-sm text-slate-400">
            Check your order details before payment.
          </p>
        </div>
      </div>

      {/* Items */}

      <div className="mt-6">
        <h3 className="text-sm font-semibold text-slate-200">
          Items
        </h3>

        <div className="mt-3 space-y-3">
          {items.map((item) => {
            const itemTotal =
              item.salePrice * item.quantity;

            return (
              <div
                key={item.productId}
                className="
                  flex
                  gap-4
                  rounded-xl
                  border border-white/10
                  bg-white/[0.02]
                  p-3
                "
              >
                <img
                  src={item.image}
                  alt={item.title}
                  className="
                    h-16
                    w-16
                    shrink-0
                    rounded-lg
                    object-cover
                  "
                />

                <div className="min-w-0 flex-1">
                  <h4 className="truncate font-medium">
                    {item.title}
                  </h4>

                  {item.brand && (
                    <p className="mt-1 text-xs text-slate-500">
                      {item.brand}
                    </p>
                  )}

                  <p className="mt-1 text-sm text-slate-400">
                    Qty: {item.quantity}
                  </p>
                </div>

                <div className="text-right">
                  <p className="font-semibold">
                    {formatPrice(itemTotal)}
                  </p>

                  {item.price >
                    item.salePrice && (
                    <p className="mt-1 text-xs text-slate-500 line-through">
                      {formatPrice(item.price * item.quantity)}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Delivery Address */}

      <div
        className="
          mt-6
          border-t
          border-white/10
          pt-6
        "
      >
        <div className="flex items-center gap-2">
          <FiMapPin className="text-violet-400" />

          <h3 className="text-sm font-semibold">
            Delivery Address
          </h3>
        </div>

        {address ? (
          <div
            className="
              mt-3
              rounded-xl
              border border-white/10
              bg-white/[0.02]
              p-4
              text-sm
              leading-6
              text-slate-300
            "
          >
            <p className="font-medium text-white">
              {address.fullName}
            </p>

            <p>{address.phone}</p>

            <p className="mt-2">
              {address.addressLine1}
            </p>

            {address.addressLine2 && (
              <p>{address.addressLine2}</p>
            )}

            <p>
              {address.city},{" "}
              {address.state}
            </p>

            <p>
              {address.postalCode},{" "}
              {address.country}
            </p>
          </div>
        ) : (
          <p className="mt-3 text-sm text-red-400">
            Please select a delivery address.
          </p>
        )}
      </div>

      {/* Payment */}

      <div
        className="
          mt-6
          border-t
          border-white/10
          pt-6
        "
      >
        <div className="flex items-center gap-2">
          <FiCreditCard className="text-violet-400" />

          <h3 className="text-sm font-semibold">
            Payment Method
          </h3>
        </div>

        <div
          className="
            mt-3
            rounded-xl
            border border-violet-500/30
            bg-violet-500/10
            p-4
          "
        >
          <p className="font-medium">
            {paymentMethod === "Razorpay" ? "Razorpay" : "Cashfree"}
          </p>

          <p className="mt-1 text-sm text-slate-400">
            Secure payment using UPI, Cards,
            Net Banking and other supported
            payment methods.
          </p>
        </div>
      </div>

      {/* Price */}

      <div
        className="
          mt-6
          border-t
          border-white/10
          pt-6
        "
      >
        <h3 className="text-sm font-semibold">
          Price Details
        </h3>

        <div className="mt-4 space-y-3 text-sm">
          {/* Item Total */}

          <div className="flex justify-between">
            <span className="text-slate-400">
              Item Total
            </span>

            <span>
              {formatPrice(summary.subtotal)}
            </span>
          </div>

          {/* Discount */}

          {summary.discount > 0 && (
            <div className="flex justify-between">
              <span className="text-slate-400">Product Savings (included)</span>

              <span className="text-slate-300">
                {formatPrice(summary.discount)}
              </span>
            </div>
          )}

          {additionalDiscount > 0 && (
            <div className="flex justify-between">
              <span className="text-slate-400">
                Additional Discount{additionalDiscountName ? ` · ${additionalDiscountName}` : ""}
              </span>
              <span className="text-green-400">
                - {formatPrice(additionalDiscount)}
              </span>
            </div>
          )}

          {couponCode && couponDiscount > 0 && (
            <div className="flex justify-between">
              <span className="text-slate-400">Coupon Discount · {couponCode}</span>
              <span className="text-green-400">
                - {formatPrice(couponDiscount)}
              </span>
            </div>
          )}

          {/* GST */}

          {discountQueryError && (
            <p role="status" className="text-xs text-amber-300">
              {discountQueryError} The payable amount will be recalculated when your order is placed.
            </p>
          )}

          <div className="flex justify-between">
            <span className="text-slate-400">
              GST
            </span>

            <span className="text-slate-300">
              Included
            </span>
          </div>

          {/* Shipping */}

          {showShipping && (
            <div className="flex justify-between">
              <span className="text-slate-400">
                Shipping
              </span>

              <span>
                {shippingLabel ??
                  formatPrice(summary.shipping)}
              </span>
            </div>
          )}

          {deliveryEstimate && (
            <div className="flex justify-between">
              <span className="text-slate-400">
                Estimated Delivery
              </span>
              <span>{deliveryEstimate}</span>
            </div>
          )}

          {/* Total */}

          <div
            className="
              border-t
              border-white/10
              pt-4
            "
          >
            <div className="flex justify-between">
              <span className="text-base font-semibold">
                Total Payable
              </span>

              <span className="text-xl font-bold">
                {payableAmountLabel ??
                  formatPrice(
                    Math.max(
                      0,
                      summary.total - additionalDiscount - couponDiscount
                    )
                  )}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Confirm */}

      <button
        type="button"
        onClick={onConfirm}
        disabled={isDisabled}
        className="
          mt-6
          flex
          w-full
          items-center
          justify-center
          gap-2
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
        {verificationPending ? (
          <>
            <FiLoader
              size={18}
              className="animate-spin"
            />

            Checking delivery...
          </>
        ) : confirming ? (
          <>
            <FiLoader
              size={18}
              className="animate-spin"
            />

            Processing Payment...
          </>
        ) : (
          confirmLabel
        )}
      </button>
      <p className="mt-3 text-center text-xs leading-5 text-slate-400">
        Before payment, please review our{" "}
        <Link
          className="text-violet-300 underline underline-offset-2 hover:text-violet-200"
          to="/terms"
        >
          Terms &amp; Conditions
        </Link>
        ,{" "}
        <Link
          className="text-violet-300 underline underline-offset-2 hover:text-violet-200"
          to="/privacy-policy"
        >
          Privacy Policy
        </Link>
        ,{" "}
        <Link
          className="text-violet-300 underline underline-offset-2 hover:text-violet-200"
          to="/shipping-policy"
        >
          Shipping Policy
        </Link>
        , and{" "}
        <Link
          className="text-violet-300 underline underline-offset-2 hover:text-violet-200"
          to="/refund-policy"
        >
          Refund &amp; Cancellation Policy
        </Link>
        .
      </p>
    </div>
  );
}

export default CheckoutReview;
