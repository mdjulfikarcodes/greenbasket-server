import { Router } from "express";

import {
  createOrder,
  getStoreManagerOrderById,
  getStoreManagerOrders,
  updateStoreManagerOrderStatus,
} from "../controllers/order.controller.js";
import {
  requireAuth,
  requireRoles,
} from "../middlewares/auth.middleware.js";

export const orderRouter: Router = Router();

orderRouter.post(
  "/orders",
  requireAuth,
  requireRoles("NORMAL_USER"),
  createOrder,
);
orderRouter.get(
  "/store-manager/orders",
  requireAuth,
  requireRoles("STORE_MANAGER"),
  getStoreManagerOrders,
);
orderRouter.get(
  "/store-manager/orders/:id",
  requireAuth,
  requireRoles("STORE_MANAGER"),
  getStoreManagerOrderById,
);
orderRouter.patch(
  "/store-manager/orders/:id/status",
  requireAuth,
  requireRoles("STORE_MANAGER"),
  updateStoreManagerOrderStatus,
);
