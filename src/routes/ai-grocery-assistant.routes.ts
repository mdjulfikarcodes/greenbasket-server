import { Router } from "express";

import { groceryAssistantHandler } from "../controllers/ai-grocery-assistant.controller.js";
import {
  requireAuth,
  requireRoles,
} from "../middlewares/auth.middleware.js";

export const aiGroceryAssistantRouter: Router = Router();

aiGroceryAssistantRouter.post(
  "/ai/grocery-assistant",
  requireAuth,
  requireRoles("NORMAL_USER"),
  groceryAssistantHandler,
);
