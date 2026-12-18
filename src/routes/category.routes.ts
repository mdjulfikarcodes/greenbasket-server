import { Router } from "express";

import {
  createCategory,
  deleteCategory,
  getCategories,
  getCategoryById,
  updateCategory,
} from "../controllers/category.controller.js";
import {
  requireAdmin,
  requireAuth,
} from "../middlewares/auth.middleware.js";

export const categoryRouter: Router = Router();

categoryRouter.get("/categories", getCategories);
categoryRouter.get("/categories/:id", getCategoryById);
categoryRouter.post("/categories", requireAuth, requireAdmin, createCategory);
categoryRouter.patch(
  "/categories/:id",
  requireAuth,
  requireAdmin,
  updateCategory,
);
categoryRouter.delete(
  "/categories/:id",
  requireAuth,
  requireAdmin,
  deleteCategory,
);
