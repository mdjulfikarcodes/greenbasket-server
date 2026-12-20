import { Router } from "express";

import {
  cancelCustomerOrder,
  createOrder,
  getCustomerOrderById,
  getCustomerOrders,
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
  "/orders",
  requireAuth,
  requireRoles("NORMAL_USER"),
  getCustomerOrders,
);
orderRouter.get(
  "/orders/:id",
  requireAuth,
  requireRoles("NORMAL_USER"),
  getCustomerOrderById,
);
orderRouter.patch(
  "/orders/:id/cancel",
  requireAuth,
  requireRoles("NORMAL_USER"),
  cancelCustomerOrder,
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
