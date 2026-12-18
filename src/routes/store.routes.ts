import { Router } from "express";

import {
  createStore,
  deleteStore,
  getStoreById,
  getStores,
  updateStore,
} from "../controllers/store.controller.js";
import {
  requireAdmin,
  requireAuth,
} from "../middlewares/auth.middleware.js";

export const storeRouter: Router = Router();

storeRouter.get("/stores", requireAuth, requireAdmin, getStores);
storeRouter.get("/stores/:id", requireAuth, requireAdmin, getStoreById);
storeRouter.post("/stores", requireAuth, requireAdmin, createStore);
storeRouter.patch("/stores/:id", requireAuth, requireAdmin, updateStore);
storeRouter.delete("/stores/:id", requireAuth, requireAdmin, deleteStore);
