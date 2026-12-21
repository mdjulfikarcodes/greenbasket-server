import { Router } from "express";

import {
  getAdminTransactionById,
  getAdminTransactions,
} from "../controllers/admin-transaction.controller.js";
import {
  requireAdmin,
  requireAuth,
} from "../middlewares/auth.middleware.js";

export const adminTransactionRouter: Router = Router();

adminTransactionRouter.get(
  "/admin/transactions",
  requireAuth,
  requireAdmin,
  getAdminTransactions,
);
adminTransactionRouter.get(
  "/admin/transactions/:transactionId",
  requireAuth,
  requireAdmin,
  getAdminTransactionById,
);
