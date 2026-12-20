import { Router } from "express";

import {
  getAdminOverview,
  getCustomerOverview,
  getStoreManagerOverview,
} from "../controllers/dashboard.controller.js";
import {
  requireAdmin,
  requireAuth,
  requireRoles,
} from "../middlewares/auth.middleware.js";

export const dashboardRouter: Router = Router();

dashboardRouter.get(
  "/dashboard/admin/overview",
  requireAuth,
  requireAdmin,
  getAdminOverview,
);

dashboardRouter.get(
  "/dashboard/store-manager/overview",
  requireAuth,
  requireRoles("STORE_MANAGER"),
  getStoreManagerOverview,
);

dashboardRouter.get(
  "/dashboard/customer/overview",
  requireAuth,
  requireRoles("NORMAL_USER"),
  getCustomerOverview,
);
