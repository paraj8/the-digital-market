const cron = require("node-cron");
const { createTrackingEventService } = require("./tracking_event_service");
const {
  createTrackingWebhookService,
} = require("./tracking_webhook_service");
const { createDelhiveryAdapter } = require("./providers/delhivery/delhivery_adapter");

let task = null;
let running = false;

const startTrackingWorkerScheduler = () => {
  if (task) return task;

  const trackingEventProcessor = createTrackingEventService();
  const webhookService = createTrackingWebhookService({
    providers: [createDelhiveryAdapter()],
    trackingEventProcessor,
  });

  task = cron.schedule("* * * * *", async () => {
    if (running) return;
    running = true;
    try {
      for (let index = 0; index < 25; index += 1) {
        const delivery = await webhookService.processNextDelivery();
        if (!delivery) break;
      }
      for (let index = 0; index < 100; index += 1) {
        const event = await trackingEventProcessor.processNextPendingEvent();
        if (!event) break;
      }
    } catch (error) {
      console.error(
        "Tracking worker batch failed:",
        error?.code || error?.name || "TRACKING_WORKER_FAILED"
      );
    } finally {
      running = false;
    }
  });
  return task;
};

module.exports = { startTrackingWorkerScheduler };
