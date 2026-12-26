import cors from "cors";
import express, {
  type ErrorRequestHandler,
  type RequestHandler,
} from "express";

import { env } from "./config/env.js";
import { adminStoreManagerRouter } from "./routes/admin-store-manager.routes.js";
import { adminTransactionRouter } from "./routes/admin-transaction.routes.js";
import { aiGroceryAssistantRouter } from "./routes/ai-grocery-assistant.routes.js";
import { cartRouter } from "./routes/cart.routes.js";
import { categoryRouter } from "./routes/category.routes.js";
import { dashboardRouter } from "./routes/dashboard.routes.js";
import { healthRouter } from "./routes/health.routes.js";
import { orderRouter } from "./routes/order.routes.js";
import { paymentRouter } from "./routes/payment.routes.js";
import { productRouter } from "./routes/product.routes.js";
import { storeRouter } from "./routes/store.routes.js";

export const app = express();

app.disable("x-powered-by");

const corsOptions: cors.CorsOptions = {
  origin(origin, callback) {
    // Allow the configured frontend origin and non-browser requests without an Origin header.
    if (!origin || origin === env.clientUrl) {
      callback(null, true);
      return;
    }

    callback(null, false);
  },
  credentials: true,
};

app.use(cors(corsOptions));

app.use(express.json());

app.use("/api", healthRouter);
app.use("/api", categoryRouter);
app.use("/api", productRouter);
app.use("/api", adminStoreManagerRouter);
app.use("/api", adminTransactionRouter);
app.use("/api", storeRouter);
app.use("/api", cartRouter);
app.use("/api", orderRouter);
app.use("/api", paymentRouter);
app.use("/api", dashboardRouter);
app.use("/api", aiGroceryAssistantRouter);

const notFoundHandler: RequestHandler = (request, response) => {
  response.status(404).json({
    status: "error",
    message: `Route not found: ${request.method} ${request.originalUrl}`,
  });
};

app.use(notFoundHandler);

const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  console.error("[server] Unhandled request error:", error);

  const statusCode =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 600
      ? error.status
      : 500;

  response.status(statusCode).json({
    status: "error",
    message:
      statusCode === 500
        ? "Internal server error."
        : error instanceof Error
          ? error.message
          : "Request failed.",
  });
};

app.use(errorHandler);

export default app ;