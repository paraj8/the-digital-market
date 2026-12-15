const cron = require("node-cron");
const { expireInventoryReservations } = require(
  "./inventory_reservation_service"
);

let task = null;
let running = false;

const startInventoryReservationScheduler = () => {
  if (task) {
    return task;
  }

  task = cron.schedule("* * * * *", async () => {
    if (running) {
      return;
    }
    running = true;
    try {
      const result = await expireInventoryReservations();
      if (result.expired > 0) {
        console.info("Inventory reservations expired:", result);
      }
    } catch (error) {
      console.error("Inventory reservation expiry failed:", error);
    } finally {
      running = false;
    }
  });
  return task;
};

module.exports = { startInventoryReservationScheduler };
