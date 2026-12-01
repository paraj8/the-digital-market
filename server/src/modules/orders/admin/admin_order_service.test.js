const test = require("node:test");
const assert = require("node:assert/strict");
const { buildAdminOrderFilter } = require("./admin_order_service");

test("admin order filters compose fulfilment and payment statuses", () => {
  assert.deepEqual(
    buildAdminOrderFilter({
      status: "processing",
      paymentStatus: "paid",
    }),
    {
      orderStatus: "processing",
      paymentStatus: "paid",
    }
  );
  assert.deepEqual(buildAdminOrderFilter({ paymentStatus: "failed" }), {
    paymentStatus: "failed",
  });
  assert.throws(
    () => buildAdminOrderFilter({ status: "failed" }),
    /Invalid order status/
  );
  assert.throws(
    () => buildAdminOrderFilter({ paymentStatus: "processing" }),
    /Invalid payment status/
  );
});
