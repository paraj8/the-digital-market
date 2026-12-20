export const BUSINESS_INFO = {
  name: "The Digital Market",
  website: "https://thedigitalmarket.online",
  description:
    "Packaging supplies, jewellery, toys, electronics, and useful everyday products.",
  email: "thedigitalmarket.in@gmail.com",
  phone: "+91 82713 24860",
  phoneHref: "tel:+918271324860",
  whatsappUrl: "https://wa.me/918271324860",
  city: "Kolkata, West Bengal, India",
  address:
    "2/69A Tanwar Colony, Dum Dum Road, Kolkata, West Bengal 700074, India",
  grievanceOfficer: "Bhaskar Mandal",
  supportHours: "Monday-Saturday, 10 AM-6 PM IST",
  paymentProvider: "Razorpay",
  supportedPaymentMethods: ["UPI", "Cards", "Net Banking", "EMI", "Wallets"],
  primaryCourier: "Delhivery",
  currency: "INR",
  gstinForPublication: null,
  policyLastUpdated: "20 December 2026",
} as const;

export function supportEmailLink(subject: string) {
  return `mailto:${BUSINESS_INFO.email}?subject=${encodeURIComponent(subject)}`;
}
