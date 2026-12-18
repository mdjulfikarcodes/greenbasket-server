import { Router } from "express";

import {
  addCartItem,
  getCart,
  removeCartItem,
  updateCartItem,
} from "../controllers/cart.controller.js";
import {
  requireAuth,
  requireRoles,
} from "../middlewares/auth.middleware.js";

export const cartRouter: Router = Router();

cartRouter.get("/cart", requireAuth, requireRoles("NORMAL_USER"), getCart);
cartRouter.post(
  "/cart/items",
  requireAuth,
  requireRoles("NORMAL_USER"),
  addCartItem,
);
cartRouter.patch(
  "/cart/items/:productId",
  requireAuth,
  requireRoles("NORMAL_USER"),
  updateCartItem,
);
cartRouter.delete(
  "/cart/items/:productId",
  requireAuth,
  requireRoles("NORMAL_USER"),
  removeCartItem,
);
