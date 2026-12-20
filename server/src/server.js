require("dotenv").config();

if (!process.env.JWT_SECRET?.trim()) {
  throw new Error("JWT_SECRET must be configured before the server can start");
}

const app = require("./app");
const connectDB = require("./config/db");
const routes = require("./routes");
const cloudinary = require("./config/cloudinary");
const http = require("http");
const initializeSocket = require("./modules/communication/socket/socket");
const {
  startInventoryReservationScheduler,
} = require("./modules/inventory/inventory_reservation_scheduler");
const Shipment = require("./modules/shipping/shipment_model");
const TrackingEvent = require("./modules/shipping/tracking_event_model");
const TrackingEventReceipt = require(
  "./modules/shipping/tracking_event_receipt_model"
);
const TrackingWebhookDelivery = require(
  "./modules/shipping/tracking_webhook_delivery_model"
);
const ShippingServiceabilityEvidence = require(
  "./modules/shipping/serviceability_evidence_model"
);
const {
  startTrackingWorkerScheduler,
} = require("./modules/shipping/tracking_worker_scheduler");

// API Routes
app.use("/api/v1", routes);

const PORT = process.env.PORT || 5000;
const server = http.createServer(app);
const io = initializeSocket(server);
app.set("io", io);

// Database
const startServer = async () => {
  await connectDB();
  await Promise.all([
    Shipment.createIndexes(),
    TrackingEvent.createIndexes(),
    TrackingEventReceipt.createIndexes(),
    TrackingWebhookDelivery.createIndexes(),
    ShippingServiceabilityEvidence.createIndexes(),
  ]);
  console.log("✅ Required shipping indexes are ready");
  startInventoryReservationScheduler();
  startTrackingWorkerScheduler();
  server.listen(PORT, () => {
    console.log(
      `🚀 Server running on http://localhost:${PORT}`
    );
  });
};

cloudinary.api
  .ping()
  .then(() => {
    console.log("☁️ Cloudinary connected");
  })
  .catch((error) => {
    console.error("❌ Cloudinary connection failed:", error.message);
  });

startServer().catch((error) => {
  console.error("❌ Server startup failed:", error);
  process.exitCode = 1;
});