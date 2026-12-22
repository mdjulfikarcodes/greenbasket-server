import express, { Router } from "express";

import {
  handlePaymentCancellation,
  handlePaymentFailure,
  handlePaymentIpn,
  handlePaymentSuccess,
} from "../controllers/payment-callback.controller.js";
import { initializePayment } from "../controllers/payment.controller.js";
import { requireAuth, requireRoles } from "../middlewares/auth.middleware.js";

export const paymentRouter: Router = Router();

const paymentCallbackParser = express.urlencoded({
  extended: false,
  limit: "100kb",
});

paymentRouter.post(
  "/payments/init",
  requireAuth,
  requireRoles("NORMAL_USER"),
  initializePayment,
);
paymentRouter.post(
  "/payments/success",
  paymentCallbackParser,
  handlePaymentSuccess,
);
paymentRouter.post(
  "/payments/fail",
  paymentCallbackParser,
  handlePaymentFailure,
);
paymentRouter.post(
  "/payments/cancel",
  paymentCallbackParser,
  handlePaymentCancellation,
);
paymentRouter.post("/payments/ipn", paymentCallbackParser, handlePaymentIpn);
