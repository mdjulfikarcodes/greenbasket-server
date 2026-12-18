import { Router } from "express";

import {
  activateStoreManager,
  deactivateStoreManager,
  getStoreManagers,
} from "../controllers/admin-store-manager.controller.js";
import {
  requireAdmin,
  requireAuth,
} from "../middlewares/auth.middleware.js";

export const adminStoreManagerRouter: Router = Router();

adminStoreManagerRouter.get(
  "/admin/store-managers",
  requireAuth,
  requireAdmin,
  getStoreManagers,
);
adminStoreManagerRouter.patch(
  "/admin/store-managers/:id/activate",
  requireAuth,
  requireAdmin,
  activateStoreManager,
);
adminStoreManagerRouter.patch(
  "/admin/store-managers/:id/deactivate",
  requireAuth,
  requireAdmin,
  deactivateStoreManager,
);
