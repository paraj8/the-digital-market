const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validateRequestedReturnLines,
  validateReturnInspectionQuantities,
} = require("../src/modules/shipping/return_validation");

const sourcePackageLines = [
  {
    packageNumber: 1,
    orderItemIndex: 0,
    productId: "product-polybags",
    variantId: "variant-clear",
    quantity: 5,
  },
  {
    packageNumber: 1,
    orderItemIndex: 1,
    productId: "product-tape",
    variantId: null,
    quantity: 2,
  },
];

test("return requests retain original sellable-unit quantities and allow partial quantities", () => {
  const result = validateRequestedReturnLines({
    sourceShipmentHandedOver: true,
    sourcePackageLines,
    requestedReturnLines: [
      {
        packageNumber: 1,
        orderItemIndex: 0,
        productId: "product-polybags",
        variantId: "variant-clear",
        quantity: 2,
      },
    ],
  });

  assert.deepEqual(result, [
    {
      packageNumber: 1,
      orderItemIndex: 0,
      productId: "product-polybags",
      variantId: "variant-clear",
      quantity: 2,
      remainingAfterRequest: 3,
    },
  ]);
});

test("prior returns reserve package-item quantities and prevent exceeding shipped units", () => {
  assert.throws(
    () =>
      validateRequestedReturnLines({
        sourceShipmentHandedOver: true,
        sourcePackageLines,
        previousReturnLines: [
          {
            ...sourcePackageLines[0],
            quantity: 4,
          },
        ],
        requestedReturnLines: [
          {
            ...sourcePackageLines[0],
            quantity: 2,
          },
        ],
      }),
    (error) => error.code === "RETURN_QUANTITY_EXCEEDED"
  );
});

test("duplicate and non-original package-item references are rejected", () => {
  const validLine = { ...sourcePackageLines[0], quantity: 1 };
  assert.throws(
    () =>
      validateRequestedReturnLines({
        sourceShipmentHandedOver: true,
        sourcePackageLines,
        requestedReturnLines: [validLine, validLine],
      }),
    (error) => error.code === "RETURN_LINE_DUPLICATE"
  );
  assert.throws(
    () =>
      validateRequestedReturnLines({
        sourceShipmentHandedOver: true,
        sourcePackageLines,
        requestedReturnLines: [
          { ...validLine, variantId: "different-variant" },
        ],
      }),
    (error) => error.code === "RETURN_SOURCE_LINE_NOT_FOUND"
  );
});

test("return quantities cannot be authorized without verified physical handover", () => {
  assert.throws(
    () =>
      validateRequestedReturnLines({
        sourceShipmentHandedOver: false,
        sourcePackageLines,
        requestedReturnLines: [
          {
            ...sourcePackageLines[0],
            quantity: 1,
          },
        ],
      }),
    (error) => error.code === "RETURN_SOURCE_HANDOVER_UNCONFIRMED"
  );
});

test("inspection accounts for received units and derives missing units", () => {
  assert.deepEqual(
    validateReturnInspectionQuantities({
      physicalReceiptConfirmed: true,
      authorizedQuantity: 5,
      receivedQuantity: 3,
      sellableQuantity: 2,
      damagedQuantity: 1,
      mismatchedQuantity: 0,
    }),
    { missingQuantity: 2 }
  );
  assert.throws(
    () =>
      validateReturnInspectionQuantities({
        physicalReceiptConfirmed: true,
        authorizedQuantity: 5,
        receivedQuantity: 3,
        sellableQuantity: 3,
        damagedQuantity: 1,
        mismatchedQuantity: 0,
      }),
    (error) => error.code === "RETURN_INSPECTION_QUANTITY_MISMATCH"
  );
  assert.throws(
    () =>
      validateReturnInspectionQuantities({
        physicalReceiptConfirmed: true,
        authorizedQuantity: 5,
        receivedQuantity: 6,
        sellableQuantity: 6,
        damagedQuantity: 0,
        mismatchedQuantity: 0,
      }),
    (error) => error.code === "RETURN_INSPECTION_QUANTITY_MISMATCH"
  );
  assert.throws(
    () =>
      validateReturnInspectionQuantities({
        physicalReceiptConfirmed: false,
        authorizedQuantity: 5,
        receivedQuantity: 3,
        sellableQuantity: 3,
        damagedQuantity: 0,
        mismatchedQuantity: 0,
      }),
    (error) => error.code === "RETURN_RECEIPT_NOT_CONFIRMED"
  );
});
