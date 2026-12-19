const express = require("express");

const authMiddleware = require("../../middleware/auth_middleware");
const adminMiddleware = require("../../middleware/admin_middleware");
const controller = require("./return_case_controller");

const router = express.Router();

router.use(authMiddleware, adminMiddleware);
router.get("/", controller.listCases);
router.post("/", controller.createCase);
router.get("/orders/:orderId", controller.listCasesForOrder);
router.get("/:id", controller.getCase);
router.post("/:id/transition", controller.transitionCase);
router.post("/:id/authorizations", controller.authorizeAdditionalQuantities);
router.post("/:id/receipts", controller.recordReceipt);
router.post("/:id/inspections", controller.recordInspection);
router.post("/:id/expenses", controller.recordExpense);
router.post("/:id/non-sellable-disposition", controller.recordNonSellableDisposition);
router.post("/:id/inventory-restoration", controller.restoreSellableInventory);
router.post("/:id/refund-review", controller.resolveRefundReview);
router.post("/:id/complete", controller.completeCase);

module.exports = router;
