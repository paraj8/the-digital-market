import {
  BUSINESS_INFO,
  supportEmailLink,
} from "../../config/businessInfo";

export type PolicySlug =
  | "privacy-policy"
  | "terms"
  | "shipping-policy"
  | "return-policy"
  | "refund-policy";

export interface PolicySection {
  id: string;
  title: string;
  paragraphs?: string[];
  bullets?: string[];
  links?: Array<{ label: string; href: string }>;
}

export interface PolicyPageContent {
  title: string;
  description: string;
  intro: string;
  numberSections?: boolean;
  sections: PolicySection[];
}

export const POLICY_LAST_UPDATED = BUSINESS_INFO.policyLastUpdated;

export const policyPages: Record<PolicySlug, PolicyPageContent> = {
  "privacy-policy": {
    title: "Privacy Policy",
    description:
      "Learn how The Digital Market handles account, order, payment-reference, device, and support information.",
    intro:
      `${BUSINESS_INFO.name} operates thedigitalmarket.online and offers packaging supplies, jewellery, toys, electronics, and general products. This policy applies to visitors, account holders, customers, and people who contact our support team. We do not sell, rent, or trade personal data.`,
    sections: [
      {
        id: "information-we-collect",
        title: "Information we collect",
        paragraphs: [
          "Depending on how you use the website and what you choose to provide, information may include:",
        ],
        bullets: [
          "Your full name, mobile number, email address, shipping and billing addresses, and account details.",
          "Company name, GSTIN, order notes, order history, items purchased, and delivery or support requests, when you provide them.",
          "Payment references and transaction status used to verify and reconcile an order. Razorpay processes checkout payments.",
          "IP address, browser, device, and request information processed by website and infrastructure services when you visit.",
          "Authentication/session and preference data held in browser storage, including sign-in state and your theme preference.",
          "Messages you send to support and photographs, videos, or other evidence you choose to submit about an order.",
        ],
      },
      {
        id: "how-information-is-used",
        title: "How we use information",
        paragraphs: [
          "We use personal information only for appropriate business and legal purposes, including:",
        ],
        bullets: [
          "Creating and managing accounts and providing customer support.",
          "Processing orders, arranging delivery, confirming payment, and handling cancellation, return, replacement, or refund requests.",
          "Billing, applicable GST and other statutory obligations, fraud prevention, website security, and dispute resolution.",
          "Maintaining and improving the website and understanding requests made to our support team.",
          "Sending marketing communications only where you have separately consented.",
        ],
      },
      {
        id: "payment-information",
        title: "Payments and financial information",
        paragraphs: [
          "Payments are processed through Razorpay checkout. The Digital Market does not collect or store your card credentials, UPI PIN, or online-banking password. We may retain payment references and transaction status for order reconciliation, accounting, legal obligations, and support.",
          "Razorpay handles payment information under its own privacy policy. Review it at the official Razorpay website.",
        ],
        links: [
          {
            label: "Razorpay Privacy Policy",
            href: "https://razorpay.com/privacy-policy/",
          },
        ],
      },
      {
        id: "cookies-and-browser-storage",
        title: "Cookies and similar technologies",
        paragraphs: [
          "The customer website uses browser local storage to support sign-in state and remember your display-theme preference. Cart contents are processed by our cart service so you can manage selected items and proceed to checkout. The storefront does not use app-managed cookies, analytics cookies, or advertising cookies.",
          "You can clear site storage using your browser settings. Clearing sign-in storage may sign you out, and clearing preferences may reset your theme. Razorpay checkout may use its own technologies under Razorpay's privacy policy.",
        ],
      },
      {
        id: "sharing-information",
        title: "When information is shared",
        paragraphs: [
          "We do not share personal information for third-party marketing. Information is shared only when reasonably needed to provide a service or meet a legal obligation, including with:",
        ],
        bullets: [
          "Razorpay, to process and verify payments.",
          "Delhivery and authorised courier partners, with delivery details such as recipient name, telephone number, address, and PIN code.",
          "Hosting, infrastructure, and communication services used to operate the website or respond to a contact request.",
          "Professional advisers and public authorities where disclosure is required by law or needed to address a legal claim.",
        ],
      },
      {
        id: "marketing-and-consent",
        title: "Marketing and consent",
        paragraphs: [
          "Marketing is separate from essential order and service communications. We do not make marketing consent a condition of purchase. You can withdraw marketing consent by contacting us; we will stop future marketing communications where required, while retaining information needed for order fulfilment or legal obligations.",
        ],
        links: [
          {
            label: "Email support about marketing preferences",
            href: supportEmailLink("Marketing preferences"),
          },
        ],
      },
      {
        id: "retention",
        title: "Data retention",
        paragraphs: [
          "We retain personal information only while it is needed for the purposes described here, to administer an active account, resolve disputes, prevent fraud, or meet legal obligations. GST records are retained for the applicable statutory period, generally 72 months from the due date of the relevant annual return, or longer where required by law.",
          "Account and support information may be retained after an account is closed where needed for statutory record-keeping, fraud prevention, or dispute resolution. We do not promise a fixed support-message or cookie deletion period or an automated deletion schedule.",
        ],
      },
      {
        id: "data-security",
        title: "Data security",
        paragraphs: [
          "The website uses password hashing for account credentials and authentication checks for protected services. The live website is available over HTTPS. We take reasonable steps to protect information, but no online service can guarantee absolute security.",
          "If a personal data breach occurs, it will be handled and notified in accordance with applicable legal requirements. Do not send card details, UPI PINs, banking passwords, or account passwords to support.",
        ],
      },
      {
        id: "your-privacy-rights",
        title: "Your privacy rights and requests",
        paragraphs: [
          "Subject to applicable Indian law, including the Digital Personal Data Protection Act, 2023 and provisions or rules in force, you may request access to information about your personal data, correction or updating, erasure where permitted, withdrawal of consent, grievance redressal, and nomination where applicable.",
          "Some records, including statutory tax and transaction records, may need to be retained for the legally required period even after an erasure request. To make a privacy request, email us with the account or order details needed to identify your request. Do not include payment credentials or passwords.",
        ],
      },
      {
        id: "children",
        title: "Children's privacy",
        paragraphs: [
          "Customers must be legally competent to enter into a contract. A purchase by a minor should be made through a parent or legal guardian.",
        ],
      },
      {
        id: "policy-updates",
        title: "Updates to this policy",
        paragraphs: [
          "We may update this policy to reflect changes in our services or applicable requirements. Updates will be published on this page with a revised last-updated date.",
        ],
      },
      {
        id: "grievance",
        title: "Grievance redressal",
        paragraphs: [
          `Contact Grievance Officer ${BUSINESS_INFO.grievanceOfficer} at ${BUSINESS_INFO.email} or ${BUSINESS_INFO.phone}. Grievances should be acknowledged within 48 hours and addressed within 30 days, subject to applicable legal requirements.`,
          `Business contact address: ${BUSINESS_INFO.address}. Support hours: ${BUSINESS_INFO.supportHours}.`,
        ],
      },
    ],
  },
  terms: {
    title: "Terms & Conditions",
    description:
      "Read the terms for browsing The Digital Market, placing prepaid orders, delivery, returns, and refunds.",
    intro:
      "These terms apply to your use of thedigitalmarket.online and orders placed through it. Nothing in these terms limits a right or remedy that cannot lawfully be limited.",
    numberSections: true,
    sections: [
      {
        id: "introduction",
        title: "Introduction and acceptance",
        paragraphs: [
          `The Digital Market operates this online storefront for products including packaging supplies, jewellery, toys, electronics, and general goods. By using the website or placing an order, you agree to these terms and the policies linked below.`,
        ],
      },
      {
        id: "eligibility-and-accounts",
        title: "Eligibility and customer accounts",
        paragraphs: [
          "You must be legally competent to enter into a contract. A purchase by a minor should be made through a parent or legal guardian. Keep account information accurate and protect your sign-in credentials. Contact support if you believe your account has been used without permission.",
        ],
      },
      {
        id: "product-information",
        title: "Product information and descriptions",
        paragraphs: [
          "We aim to describe products accurately. Images are representative and appearance may vary slightly with lighting, display settings, or production batches. Packaging dimensions may be nominal; this does not excuse a material discrepancy from the product description.",
        ],
      },
      {
        id: "availability",
        title: "Product availability",
        paragraphs: [
          "Products are offered subject to availability. A product shown on the website may become unavailable before an order is accepted. If this happens, we will contact you and arrange an appropriate resolution, including a refund where applicable.",
        ],
      },
      {
        id: "pricing-and-gst",
        title: "Pricing and GST",
        paragraphs: [
          `All displayed product prices are in ${BUSINESS_INFO.currency} and include applicable GST. Applicable delivery charges are displayed separately before payment. The final amount shown at checkout is the amount payable for the order.`,
        ],
      },
      {
        id: "discounts-and-coupons",
        title: "Discounts, coupons, and promotional offers",
        paragraphs: [
          "Discounts and promotional offers are subject to their stated eligibility, validity period, product exclusions, and other terms shown with the offer. Offers cannot be combined unless the offer states otherwise. If an offer is applied incorrectly because of a clear system or pricing error, we may contact you to resolve the order before dispatch.",
        ],
      },
      {
        id: "order-placement",
        title: "Order placement and acceptance",
        paragraphs: [
          "Submitting an order is an offer to purchase. Orders are subject to product availability, payment verification, and acceptance by The Digital Market. An order confirmation or payment receipt alone does not require us to fulfil an order affected by a clear listing, availability, or pricing error.",
          "If we cancel an order, including for stock unavailability or an obvious pricing error, we will arrange a full refund of the amount paid through the original payment method.",
        ],
      },
      {
        id: "payment-methods",
        title: "Payment methods",
        paragraphs: [
          `Orders are prepaid through ${BUSINESS_INFO.paymentProvider} using the payment options made available at checkout. Cash on Delivery is not available. Never share card credentials, UPI PINs, or banking passwords with anyone claiming to represent us.`,
        ],
      },
      {
        id: "invoices-and-business-purchases",
        title: "GST invoices and business purchases",
        paragraphs: [
          "For a business purchase or GST invoice enquiry, contact support before placing the order with your business name and invoicing requirements. We will confirm what documentation is available for that purchase. Any invoice or tax documentation remains subject to applicable law.",
        ],
      },
      {
        id: "shipping-and-delivery",
        title: "Shipping and delivery",
        paragraphs: [
          "Delivery is available to serviceable PIN codes. Dispatch and transit estimates, tracking availability, and delivery conditions are described in the Shipping Policy. Delivery estimates are not guaranteed dates.",
        ],
      },
      {
        id: "order-cancellation",
        title: "Order cancellation",
        paragraphs: [
          "You may request cancellation before dispatch by contacting support with your order number. A request after dispatch may not be accepted immediately and may be handled as a return or refused delivery. See the Refund & Cancellation Policy for applicable courier costs and refund timing.",
        ],
      },
      {
        id: "returns-and-replacements",
        title: "Returns and replacements",
        paragraphs: [
          "We do not accept general change-of-mind returns. Defective, damaged, incorrect, or materially misdescribed products are reviewed under the Return Policy and applicable consumer rights.",
        ],
      },
      {
        id: "refunds",
        title: "Refunds",
        paragraphs: [
          "Refund eligibility, any documented courier cost deductions, and processing times are set out in the Refund & Cancellation Policy. Approved refunds are returned through the original payment method.",
        ],
      },
      {
        id: "product-warranties",
        title: "Product warranties, where applicable",
        paragraphs: [
          "A product warranty applies only where it is stated on the product listing or provided by the manufacturer. Any stated warranty is subject to its applicable terms. This section does not limit statutory consumer rights.",
        ],
      },
      {
        id: "customer-responsibilities",
        title: "Customer responsibilities",
        paragraphs: [
          "Provide an accurate recipient name, phone number, delivery address, and destination PIN code. Review product specifications, size, compatibility, and quantity before purchase. Include an order number when contacting us about an order.",
        ],
      },
      {
        id: "prohibited-activities",
        title: "Prohibited activities",
        paragraphs: [
          "Do not use the website for unlawful activity, impersonation, payment abuse, fraudulent orders or claims, interference with the website, or attempts to access accounts or systems without authorisation.",
        ],
      },
      {
        id: "intellectual-property",
        title: "Intellectual property",
        paragraphs: [
          "Website text, design, graphics, and branding are owned by The Digital Market or used with permission. You may not reproduce or commercially use website content without the rights holder's permission, except where applicable law permits.",
        ],
      },
      {
        id: "third-party-trademarks",
        title: "Third-party trademarks",
        paragraphs: [
          "Third-party product names, logos, and trademarks belong to their respective owners. They are used to identify products or services and do not imply an endorsement unless expressly stated.",
        ],
      },
      {
        id: "limitation-of-liability",
        title: "Limitation of liability",
        paragraphs: [
          "To the extent permitted by law, we are not responsible for indirect losses that could not reasonably be anticipated from the relevant transaction. Nothing in these terms excludes or limits liability that cannot be excluded or limited by law, or restricts a consumer right or remedy.",
        ],
      },
      {
        id: "events-outside-control",
        title: "Events outside reasonable business control",
        paragraphs: [
          "Events beyond reasonable control, including severe weather, public emergencies, transport disruption, or service outages, may delay fulfilment or delivery. We will take reasonable steps to address the impact, and this section does not remove any remedy required by law.",
        ],
      },
      {
        id: "governing-law",
        title: "Governing law and dispute resolution",
        paragraphs: [
          "These terms are governed by the laws of India. Courts of competent jurisdiction in Kolkata may have jurisdiction where legally appropriate. This does not restrict access to a competent consumer forum or any other statutory right or remedy.",
        ],
      },
      {
        id: "changes-to-terms",
        title: "Changes to these terms",
        paragraphs: [
          "We may update these terms by publishing a revised version on this page. The updated terms apply from publication, subject to applicable law and any terms that applied to an order already placed.",
        ],
      },
      {
        id: "business-contact",
        title: "Business contact information",
        paragraphs: [
          `${BUSINESS_INFO.name}, ${BUSINESS_INFO.address}. Email: ${BUSINESS_INFO.email}. Phone: ${BUSINESS_INFO.phone}. Support hours: ${BUSINESS_INFO.supportHours}.`,
        ],
      },
    ],
  },
  "shipping-policy": {
    title: "Shipping Policy",
    description:
      "Learn about delivery coverage, dispatch and transit estimates, shipping charges, tracking, and undeliverable orders.",
    intro:
      "This policy explains how prepaid orders are packed, dispatched, charged, and tracked. Delivery is available to serviceable PIN codes in India.",
    sections: [
      {
        id: "coverage",
        title: "Shipping coverage",
        paragraphs: [
          "We deliver across India to PIN codes serviceable by our courier partner. Availability depends on destination and courier service conditions at the time of dispatch.",
        ],
      },
      {
        id: "prepaid-orders",
        title: "Prepaid orders and processing",
        paragraphs: [
          "Orders are prepaid through Razorpay. Cash on Delivery is not available. Order processing normally takes 1-2 business days after successful payment confirmation.",
          "Dispatch normally takes place from Kolkata. Weekends, public holidays, stock availability, or exceptional circumstances may affect processing time.",
        ],
      },
      {
        id: "estimated-delivery",
        title: "Estimated delivery",
        paragraphs: [
          "Courier transit is normally estimated at 2-7 business days after dispatch, depending on destination and courier conditions. This transit estimate is separate from the order processing and dispatch period.",
          "Delivery estimates are not guaranteed dates. Weather, remote locations, service disruptions, public holidays, and address issues may cause delays.",
        ],
      },
      {
        id: "shipping-charges",
        title: "Shipping charges",
        paragraphs: [
          "Shipping charges may depend on package weight and dimensions, volumetric or chargeable weight, dispatch location, destination PIN code, and courier service. Applicable delivery charges are shown before payment. Free shipping applies only when explicitly offered.",
        ],
      },
      {
        id: "courier-and-packages",
        title: "Courier partner and multiple packages",
        paragraphs: [
          `${BUSINESS_INFO.primaryCourier} is our primary courier partner. Orders with multiple products may be packed or shipped separately when needed for safe or practical fulfilment. Separate packages may have separate tracking information where available.`,
        ],
      },
      {
        id: "tracking",
        title: "Order tracking",
        paragraphs: [
          "Sign in and open My Orders, then select an order to view tracking information when available. Tracking updates depend on the courier's data. We do not promise automatic SMS, email, or WhatsApp tracking notifications.",
        ],
      },
      {
        id: "delays-and-lost-shipments",
        title: "Delivery delays and missing shipments",
        paragraphs: [
          "If an order is delayed, marked delivered but not received, or appears lost, contact support with your order number. We will review the available courier information and investigate the shipment. Any resolution will be handled under applicable consumer rights.",
        ],
      },
      {
        id: "address-and-failed-delivery",
        title: "Incorrect addresses and failed delivery",
        paragraphs: [
          "You are responsible for providing an accurate delivery address, recipient name, phone number, and PIN code. If a shipment is refused or cannot be delivered because of customer-caused circumstances, actual documented forward and return courier costs may be deducted from an eligible refund where legally permitted.",
          "If re-shipping is possible, any additional charge will be disclosed before another shipment is arranged. No fixed or arbitrary courier deduction is applied.",
        ],
      },
    ],
  },
  "return-policy": {
    title: "Return Policy",
    description:
      "Learn how to report defective, damaged, incorrect, missing, or materially misdescribed products.",
    intro:
      "We do not accept general change-of-mind returns. This policy describes how to request a review for a product issue and does not limit statutory consumer rights.",
    sections: [
      {
        id: "before-ordering",
        title: "Before placing an order",
        paragraphs: [
          "Please review product specifications, sizes, compatibility, and quantities before purchase. Contact support if you need help understanding a listing.",
        ],
      },
      {
        id: "eligible-issues",
        title: "Product issues eligible for review",
        paragraphs: [
          "A return or another appropriate remedy may be available for a defective, damaged, incorrect, missing, or materially misdescribed product, or in another case required by applicable consumer law.",
        ],
      },
      {
        id: "reporting-timeframe",
        title: "When to report an issue",
        paragraphs: [
          "Please report visible delivery-related damage, missing items, or an incorrect product within 24 hours of delivery so we can investigate promptly. This request is not an absolute waiver of statutory rights or claims about a defect that could not reasonably be discovered immediately.",
        ],
      },
      {
        id: "supporting-evidence",
        title: "Unboxing video and supporting evidence",
        paragraphs: [
          "A continuous unboxing video is strongly recommended. Where possible, show all sides of the sealed parcel, the courier AWB label, opening the parcel, the products received, and the reported issue.",
          "If a video is unavailable, contact us with photographs, packaging, delivery records, or other reasonable evidence. A genuine claim will not be automatically rejected solely because an unboxing video is unavailable.",
        ],
      },
      {
        id: "return-request-steps",
        title: "How to request a return or replacement",
        bullets: [
          "Contact customer support before sending a product back.",
          "Provide your order number, delivery date, and reason for the request.",
          "Share available photographs, video, packaging, or other supporting evidence.",
          "Wait for the review and return instructions. Do not independently send an item back.",
          "Where a return is required, follow the provided instructions. A verified eligible issue may be resolved with a replacement or refund, as applicable.",
        ],
      },
      {
        id: "return-shipping",
        title: "Return shipping and resolution",
        paragraphs: [
          "For a verified seller-caused or delivery-related product issue, we arrange free return pickup or another appropriate resolution. The available remedy depends on the issue and applicable consumer rights.",
        ],
      },
      {
        id: "generally-non-returnable",
        title: "Products generally not eligible for discretionary returns",
        paragraphs: [
          "Customised, printed, made-to-order, used, and hygiene-sensitive products are generally not eligible for discretionary returns. This does not override genuine defect claims or statutory consumer rights.",
        ],
      },
      {
        id: "contact-for-return",
        title: "Contact support",
        paragraphs: [
          `Email ${BUSINESS_INFO.email}, call ${BUSINESS_INFO.phone}, or message us on WhatsApp. Include your order number and supporting details, and wait for return instructions before sending an item.`,
        ],
      },
    ],
  },
  "refund-policy": {
    title: "Refund & Cancellation Policy",
    description:
      "Understand cancellations before and after dispatch, return-to-origin cases, courier costs, and refund timing.",
    intro:
      "This policy distinguishes order cancellation, return, refund, and courier costs. Refund requests are reviewed individually and remain subject to applicable consumer rights.",
    sections: [
      {
        id: "cancel-before-dispatch",
        title: "Cancellation before dispatch",
        paragraphs: [
          "You may request cancellation before dispatch by contacting support with your order number. If the cancellation is accepted before dispatch, the full amount paid, including applicable original shipping charges, is refunded through the original payment method.",
        ],
      },
      {
        id: "seller-cancellation",
        title: "Cancellation by The Digital Market",
        paragraphs: [
          "If we cancel an order for stock unavailability, fulfilment issues, an obvious pricing error, or another seller-side reason, we issue a full refund of the amount paid through the original payment method.",
        ],
      },
      {
        id: "after-dispatch",
        title: "Cancellation after dispatch",
        paragraphs: [
          "An order that has already been dispatched may not be immediately cancellable. If an eligible customer-requested cancellation results in a return shipment, actual documented forward and reverse courier costs may be deducted where the customer is responsible and applicable law permits.",
        ],
      },
      {
        id: "return-to-origin",
        title: "Refused delivery and return to origin",
        paragraphs: [
          "Where a parcel is returned because of a customer-caused refusal, incorrect address, or other customer-caused failed delivery, actual documented forward and return courier expenses may be deducted from an eligible refund after the parcel returns and the case is reviewed.",
          "No fixed or arbitrary amount is charged. Customer-caused deductions do not apply to a seller-caused issue. If re-shipping is agreed, any additional charge is disclosed before booking.",
        ],
      },
      {
        id: "defective-or-incorrect",
        title: "Defective, damaged, or incorrect products",
        paragraphs: [
          "For a verified eligible product issue, we provide an appropriate replacement accepted by the customer or a full refund, as applicable, without courier deductions.",
        ],
      },
      {
        id: "refund-method-and-timing",
        title: "Refund method and timing",
        paragraphs: [
          "Refunds are issued through the original payment method. After approval, we normally initiate the refund within 5-7 working days. Refund approval means the request is accepted; initiation means the payment provider has been asked to return the funds. Banks and payment providers may take additional time to credit the account.",
          `For a refund enquiry, contact ${BUSINESS_INFO.email} with your order number and relevant payment reference. Never send card details, a UPI PIN, or a banking password.`,
        ],
      },
      {
        id: "refund-review",
        title: "Review and consumer rights",
        paragraphs: [
          "Refunds and cancellations are reviewed against the order details, payment status, delivery information, and available evidence. This review does not limit any right or remedy available under applicable consumer law.",
        ],
      },
    ],
  },
};

export const relatedPolicyLinks = [
  { to: "/privacy-policy", label: "Privacy Policy" },
  { to: "/terms", label: "Terms & Conditions" },
  { to: "/shipping-policy", label: "Shipping Policy" },
  { to: "/return-policy", label: "Return Policy" },
  { to: "/refund-policy", label: "Refund & Cancellation Policy" },
  { to: "/contact", label: "Contact Us" },
];
