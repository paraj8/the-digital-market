
const adminOrderService = require(
  "./admin_order_service"
);
const { createShipmentService } = require("../../shipping/shipment_service");
const { ShippingError } = require("../../shipping/shipping_errors");
const {
  TrackingEventError,
} = require("../../shipping/tracking_event_service");
const shipmentService = createShipmentService();

const handleShipmentError = (res, error) => {
  const knownShippingError =
    error instanceof ShippingError || error instanceof TrackingEventError;
  const transactionUnavailable =
    error?.code === "TRANSACTIONS_UNAVAILABLE";
  return res
    .status(
      knownShippingError
        ? error.statusCode
        : transactionUnavailable
          ? 503
          : 500
    )
    .json({
      success: false,
      code:
        knownShippingError || transactionUnavailable
          ? error.code
          : "SHIPMENT_OPERATION_FAILED",
      message:
        knownShippingError || transactionUnavailable
          ? error.message
          : "The shipment operation could not be completed.",
    });
};

/*
====================================
GET ALL ORDERS
====================================
*/

const getAllOrders = async (
  req,
  res
) => {
  try {
    const {
      page,
      limit,
      status,
      paymentStatus,
      search,
    } = req.query;

    const result =
      await adminOrderService.getAllOrders({
        page,
        limit,
        status,
        paymentStatus,
        search,
      });

    res.status(200).json({
      success: true,

      data: result.orders,

      pagination:
        result.pagination,
    });
  } catch (error) {
    res.status(400).json({
      success: false,

      message:
        error.message,
    });
  }
};

/*
====================================
GET ORDER BY ID - ADMIN
====================================
*/

const getOrderById = async (
  req,
  res
) => {
  try {
    const order =
      await adminOrderService.getOrderById(
        req.params.id
      );

    res.status(200).json({
      success: true,

      message:
        "Order fetched successfully",

      data: order,
    });
  } catch (error) {
    res.status(400).json({
      success: false,

      message:
        error.message,
    });
  }
};

/*
====================================
UPDATE ORDER STATUS
====================================
*/

const updateOrderStatus =
  async (
    req,
    res
  ) => {
    try {
      const {
        orderStatus,
      } = req.body;

      if (!orderStatus) {
        return res.status(400).json({
          success: false,
          message:
            "Order status is required",
        });
      }

      const updatedOrder =
        await adminOrderService.updateOrderStatus(
          req.params.id,
          orderStatus
        );
      const order = await adminOrderService.getOrderById(updatedOrder._id);

      res.status(200).json({
        success: true,

        message:
          "Order status updated",

        data: order,
      });
    } catch (error) {
      res.status(error.statusCode || 400).json({
        success: false,

        message:
          error.message,
      });
    }
  };

const listShipments = async (req, res) => {
  try {
    const shipments = await shipmentService.listShipments(req.params.id);
    return res.status(200).json({ success: true, data: shipments });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const getShipmentReadinessPreview = async (req, res) => {
  try {
    const data = await shipmentService.getShipmentReadinessPreview(
      req.params.id
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const getCourierCapabilities = (_req, res) =>
  res.status(200).json({
    success: true,
    data: shipmentService.getProviderCapabilities(),
  });

const generateShipments = async (req, res) => {
  try {
    const shipments = await shipmentService.generateShipments(
      req.params.id,
      req.user._id,
      req.body?.override ?? null
    );
    return res.status(200).json({ success: true, data: shipments });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const retryShipment = async (req, res) => {
  try {
    const shipment = await shipmentService.retryShipment(
      req.params.id,
      req.params.shipmentId
    );
    return res.status(200).json({ success: true, data: shipment });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const reconcileShipment = async (req, res) => {
  try {
    const shipment = await shipmentService.reconcileShipment(
      req.params.id,
      req.params.shipmentId
    );
    return res.status(200).json({ success: true, data: shipment });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const confirmShipmentProviderRejection = async (req, res) => {
  try {
    const shipment = await shipmentService.confirmProviderRejection(
      req.params.id,
      req.params.shipmentId,
      req.body,
      req.user._id
    );
    return res.status(200).json({ success: true, data: shipment });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const refreshShipmentTracking = async (req, res) => {
  try {
    const shipment = await shipmentService.refreshTracking(
      req.params.id,
      req.params.shipmentId
    );
    return res.status(200).json({ success: true, data: shipment });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const getShipmentTrackingHistory = async (req, res) => {
  try {
    const data = await shipmentService.listTrackingHistory(
      req.params.id,
      req.params.shipmentId
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const retryShipmentTrackingEvent = async (req, res) => {
  try {
    const data = await shipmentService.retryTrackingEvent(
      req.params.id,
      req.params.shipmentId,
      req.params.eventId,
      req.user._id
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const retrieveShipmentLabel = async (req, res) => {
  try {
    const shipment = await shipmentService.retrieveLabel(
      req.params.id,
      req.params.shipmentId,
      { pdfSize: req.body?.pdfSize }
    );
    return res.status(200).json({ success: true, data: shipment });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const downloadShipmentLabel = async (req, res) => {
  try {
    const document = await shipmentService.downloadLabelDocument(
      req.params.id,
      req.params.shipmentId
    );
    res.set({
      "Content-Type": document.contentType,
      "Content-Disposition": `attachment; filename="${document.fileName}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return res.status(200).send(document.data);
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

const cancelShipment = async (req, res) => {
  try {
    const shipment = await shipmentService.cancelShipment(
      req.params.id,
      req.params.shipmentId
    );
    return res.status(200).json({ success: true, data: shipment });
  } catch (error) {
    return handleShipmentError(res, error);
  }
};

module.exports = {
  getAllOrders,
  updateOrderStatus,
  getOrderById,
  listShipments,
  getShipmentReadinessPreview,
  getCourierCapabilities,
  generateShipments,
  retryShipment,
  reconcileShipment,
  confirmShipmentProviderRejection,
  refreshShipmentTracking,
  getShipmentTrackingHistory,
  retryShipmentTrackingEvent,
  retrieveShipmentLabel,
  downloadShipmentLabel,
  cancelShipment,
};

