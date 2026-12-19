const test = require("node:test");
const assert = require("node:assert/strict");
const authMiddleware = require("../src/middleware/auth_middleware");
const shippingController = require(
  "../src/modules/shipping/shipping_controller"
);
const shippingRoutes = require(
  "../src/modules/shipping/shipping_routes"
);

const originalFlag = process.env.SHIPPING_CHECKOUT_ENABLED;

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test.after(() => {
  if (originalFlag === undefined) {
    delete process.env.SHIPPING_CHECKOUT_ENABLED;
  } else {
    process.env.SHIPPING_CHECKOUT_ENABLED = originalFlag;
  }
});

test("public checkout status reports only the backend activation flag", () => {
  process.env.SHIPPING_CHECKOUT_ENABLED = "true";
  const enabledResponse = createResponse();
  shippingController.getCheckoutStatus({}, enabledResponse);
  assert.deepEqual(enabledResponse.body, {
    success: true,
    data: { enabled: true },
  });

  process.env.SHIPPING_CHECKOUT_ENABLED = "false";
  const disabledResponse = createResponse();
  shippingController.getCheckoutStatus({}, disabledResponse);
  assert.deepEqual(disabledResponse.body, {
    success: true,
    data: { enabled: false },
  });

  delete process.env.SHIPPING_CHECKOUT_ENABLED;
  const defaultResponse = createResponse();
  shippingController.getCheckoutStatus({}, defaultResponse);
  assert.deepEqual(defaultResponse.body, {
    success: true,
    data: { enabled: false },
  });
});

test("invalid checkout activation configuration fails closed", () => {
  process.env.SHIPPING_CHECKOUT_ENABLED = "yes";
  const response = createResponse();
  shippingController.getCheckoutStatus({}, response);
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.success, false);
  assert.equal(
    response.body.code,
    "SHIPPING_CONFIGURATION_INVALID"
  );
});

test("checkout status route is registered before shipping authentication", () => {
  const statusRouteIndex = shippingRoutes.stack.findIndex(
    (layer) => layer.route?.path === "/checkout-status"
  );
  const authLayerIndex = shippingRoutes.stack.findIndex(
    (layer) => layer.handle === authMiddleware
  );
  assert.notEqual(statusRouteIndex, -1);
  assert.notEqual(authLayerIndex, -1);
  assert.ok(statusRouteIndex < authLayerIndex);
  assert.equal(
    shippingRoutes.stack[statusRouteIndex].route.methods.get,
    true
  );
});
