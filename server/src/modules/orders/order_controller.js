const orderService = require("./order_service");
const {
  createTrackingQueryService,
  TrackingQueryError,
} = require("../shipping/tracking_query_service");

const trackingQueryService = createTrackingQueryService();

/*
====================================
CREATE ORDER
====================================
*/

const createOrder = async (
  req,
  res
) => {
  try {
    const order =
      await orderService.createOrder(
        req.user.id,
        req.body
      );

    return res.status(201).json({
      success: true,

      message:
        "Order created successfully",

      data: order,
    });
  } catch (error) {
    console.error(
      "Create order error:",
      error
    );

    return res.status(error.statusCode || 400).json({
      success: false,

      message:
        error.message,
      code: error.code,
    });
  }
};

/*
====================================
GET USER ORDERS
====================================
*/

const getOrders = async (
  req,
  res
) => {
  try {
    const orders =
      await orderService.getOrders(
        req.user.id
      );

    return res.status(200).json({
      success: true,

      data: orders,
    });
  } catch (error) {
    console.error(
      "Get orders error:",
      error
    );

    return res.status(400).json({
      success: false,

      message:
        error.message,
    });
  }
};

/*
====================================
GET ORDER BY ID
====================================
*/

const getOrderById = async (
  req,
  res
) => {
  try {
    const order =
      await orderService.getOrderById(
        req.user.id,
        req.params.id
      );

    return res.status(200).json({
      success: true,

      data: order,
    });
  } catch (error) {
    console.error(
      "Get order by ID error:",
      error
    );

    return res.status(400).json({
      success: false,

      message:
        error.message,
    });
  }
};

const getOrderTracking = async (req, res) => {
  try {
    const data = await trackingQueryService.getCustomerOrderTracking(
      req.user.id,
      req.params.id
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    const known = error instanceof TrackingQueryError;
    return res.status(known ? error.statusCode : 500).json({
      success: false,
      code: known ? error.code : "TRACKING_QUERY_FAILED",
      message: known
        ? error.message
        : "Order tracking could not be loaded.",
    });
  }
};

module.exports = {
  createOrder,
  getOrders,
  getOrderById,
  getOrderTracking,
};