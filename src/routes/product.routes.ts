import { Router } from "express";

import {
  createProduct,
  deleteProduct,
  getProductById,
  getProducts,
  updateProduct,
} from "../controllers/product.controller.js";
import {
  requireAuth,
  requireRoles,
} from "../middlewares/auth.middleware.js";

const PRODUCT_MANAGER_ROLES = ["ADMIN", "STORE_MANAGER"] as const;

export const productRouter: Router = Router();

productRouter.get("/products", getProducts);
productRouter.get("/products/:id", getProductById);
productRouter.post(
  "/products",
  requireAuth,
  requireRoles(...PRODUCT_MANAGER_ROLES),
  createProduct,
);
productRouter.patch(
  "/products/:id",
  requireAuth,
  requireRoles(...PRODUCT_MANAGER_ROLES),
  updateProduct,
);
productRouter.delete(
  "/products/:id",
  requireAuth,
  requireRoles(...PRODUCT_MANAGER_ROLES),
  deleteProduct,
);
