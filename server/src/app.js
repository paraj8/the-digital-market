const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  })
);

app.use(helmet());

app.use(
  "/api/v1/shipping/webhooks",
  express.raw({ type: "*/*", limit: "100kb" }),
  (req, _res, next) => {
    req.rawBody = req.body;
    next();
  }
);
app.use(express.json({
  verify: (req, _res, buffer) => {
    if (req.originalUrl.includes("/razorpay/webhook")) {
      req.rawBody = buffer;
    }
  },
}));
app.use(express.urlencoded({ extended: true }));

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "The Digital Market API Running 🚀",
  });
});

module.exports = app;