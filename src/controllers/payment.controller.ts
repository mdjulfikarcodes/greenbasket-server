import { randomBytes } from "node:crypto";

import type { RequestHandler, Response } from "express";
import { MongoServerError, ObjectId } from "mongodb";

import { getDb } from "../config/db.js";
import { env } from "../config/env.js";
import {
  getTransactionsCollection,
  getOrdersCollection,
} from "../models/index.js";
import {
  initiateSslCommerzSession,
  isValidSslCommerzAmount,
  SSLCOMMERZ_CURRENCY,
} from "../lib/sslcommerz-client.js";
import type { OrderDocument } from "../types/order.types.js";
import type { TransactionDocument } from "../types/transaction.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import { assertNoQueryParameters } from "../validations/cart.validation.js";
import { parsePaymentInitInput } from "../validations/payment.validation.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const TRANSACTION_ID_MAX_LENGTH = 30;
const TRANSACTION_ID_ATTEMPTS = 5;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface TrustedAuthUser {
  _id: ObjectId;
  email?: unknown;
}

interface PaymentInitResponse {
  transactionId: string;
  orderId: string;
  orderNumber: string | null;
  amount: number;
  currency: typeof SSLCOMMERZ_CURRENCY;
  paymentStatus: "PENDING";
  gatewayPageURL: string;
}

export function generateTransactionId(now: Date): string {
  const datePart = [
    now.getUTCFullYear(),
    String(now.getUTCMonth() + 1).padStart(2, "0"),
    String(now.getUTCDate()).padStart(2, "0"),
  ].join("");

  const transactionId = `GB-TXN-${datePart}-${randomBytes(6)
    .toString("hex")
    .toUpperCase()}`;

  if (transactionId.length > TRANSACTION_ID_MAX_LENGTH) {
    throw new Error("Generated transaction ID exceeds SSLCommerz limit.");
  }

  return transactionId;
}

function getAuthenticatedCustomerId(response: Response): ObjectId {
  const user = response.locals.user as
    | { id?: unknown; role?: unknown }
    | undefined;

  if (!user) {
    throw new HttpError(401, "Authentication is required.");
  }

  if (user.role !== "NORMAL_USER") {
    throw new HttpError(403, "Insufficient permissions for this operation.");
  }

  if (user.id instanceof ObjectId) {
    return user.id;
  }

  if (
    typeof user.id === "string" &&
    OBJECT_ID_PATTERN.test(user.id) &&
    ObjectId.isValid(user.id)
  ) {
    return new ObjectId(user.id);
  }

  throw new HttpError(401, "Authentication is required.");
}

async function resolveTrustedCustomerEmail(
  customerId: ObjectId,
): Promise<string> {
  const user = await getDb()
    .collection<TrustedAuthUser>("user")
    .findOne({ _id: customerId }, { projection: { email: 1 } });

  const rawEmail = typeof user?.email === "string" ? user.email.trim() : "";

  if (
    rawEmail.length === 0 ||
    rawEmail.length > 254 ||
    !EMAIL_PATTERN.test(rawEmail)
  ) {
    throw new HttpError(
      409,
      "A verified customer email is required for online payment.",
    );
  }

  return rawEmail;
}

function toPaymentInitResponse(
  transaction: TransactionDocument,
  orderNumber: string | null,
): PaymentInitResponse {
  if (
    typeof transaction.gatewayPageUrl !== "string" ||
    transaction.gatewayPageUrl.length === 0
  ) {
    throw new HttpError(
      409,
      "Payment initialization is not complete for this transaction.",
    );
  }

  return {
    transactionId: transaction.transactionId,
    orderId: transaction.orderId.toHexString(),
    orderNumber,
    amount: transaction.amount,
    currency: SSLCOMMERZ_CURRENCY,
    paymentStatus: "PENDING",
    gatewayPageURL: transaction.gatewayPageUrl,
  };
}

function getEligibleOrderDetails(order: OrderDocument): {
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  productName: string;
  itemCount: number;
} {
  if (order.paymentMethod !== "ONLINE_PAYMENT") {
    throw new HttpError(
      409,
      "This order is not eligible for online payment initialization.",
    );
  }

  if (order.paymentStatus !== "PENDING") {
    throw new HttpError(409, "Order payment is not in a payable state.");
  }

  if (order.orderStatus !== "PENDING") {
    throw new HttpError(
      409,
      "Order status is not eligible for payment initialization.",
    );
  }

  if (!isValidSslCommerzAmount(order.totalPayable)) {
    throw new HttpError(
      409,
      "Order amount is outside the supported SSLCommerz limits.",
    );
  }

  if (!Array.isArray(order.items) || order.items.length === 0) {
    throw new HttpError(409, "Order items are missing.");
  }

  const delivery = order.deliveryInfo;
  const customerName =
    typeof delivery?.customerName === "string"
      ? delivery.customerName.trim()
      : "";
  const customerAddress =
    typeof delivery?.address === "string" ? delivery.address.trim() : "";
  const customerPhone =
    typeof delivery?.contactNumber === "string"
      ? delivery.contactNumber.trim()
      : "";

  if (
    customerName.length === 0 ||
    customerAddress.length === 0 ||
    customerPhone.length === 0
  ) {
    throw new HttpError(409, "Order delivery information is incomplete.");
  }

  const names: string[] = [];
  let itemCount = 0;

  for (const item of order.items) {
    if (
      typeof item?.name !== "string" ||
      item.name.trim().length === 0 ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1
    ) {
      throw new HttpError(409, "Order items are invalid.");
    }

    itemCount += item.quantity;
    names.push(`${item.name.trim()} x${item.quantity}`);
  }

  if (itemCount <= 0 || !Number.isSafeInteger(itemCount)) {
    throw new HttpError(409, "Order items are invalid.");
  }

  const productName = names.join(", ").trim();

  if (productName.length === 0) {
    throw new HttpError(409, "Order items are invalid.");
  }

  return {
    customerName,
    customerAddress,
    customerPhone,
    productName,
    itemCount,
  };
}

type PendingTransactionResult =
  | { kind: "created"; transaction: TransactionDocument }
  | { kind: "existing"; transaction: TransactionDocument };

async function findPendingTransaction(
  orderId: ObjectId,
): Promise<TransactionDocument | null> {
  return getTransactionsCollection().findOne({
    orderId,
    paymentStatus: "PENDING",
  });
}

async function insertPendingTransactionAttempt(
  order: OrderDocument,
  customerId: ObjectId,
): Promise<PendingTransactionResult> {
  const transactions = getTransactionsCollection();

  for (let attempt = 0; attempt < TRANSACTION_ID_ATTEMPTS; attempt += 1) {
    const now = new Date();
    const transactionId = generateTransactionId(now);
    const transaction: TransactionDocument = {
      _id: new ObjectId(),
      transactionId,
      orderId: order._id,
      customerId,
      amount: order.totalPayable,
      paymentMethod: "ONLINE_PAYMENT",
      paymentStatus: "PENDING",
      transactionTime: now,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await transactions.insertOne(transaction);
      return { kind: "created", transaction };
    } catch (error) {
      if (!(error instanceof MongoServerError) || error.code !== 11000) {
        throw error;
      }

      const keyPattern = error.keyPattern as
        | Record<string, unknown>
        | undefined;
      const isTransactionIdCollision =
        keyPattern !== undefined && "transactionId" in keyPattern;
      const isOrderPendingCollision =
        keyPattern !== undefined &&
        "orderId" in keyPattern &&
        !("transactionId" in keyPattern);

      if (isTransactionIdCollision) {
        continue;
      }

      if (isOrderPendingCollision) {
        const existing = await findPendingTransaction(order._id);

        if (
          existing &&
          typeof existing.gatewayPageUrl === "string" &&
          existing.gatewayPageUrl.length > 0
        ) {
          return { kind: "existing", transaction: existing };
        }

        throw new HttpError(
          409,
          "Payment initialization is already in progress for this order.",
        );
      }

      const existing = await findPendingTransaction(order._id);

      if (existing) {
        if (
          typeof existing.gatewayPageUrl === "string" &&
          existing.gatewayPageUrl.length > 0
        ) {
          return { kind: "existing", transaction: existing };
        }

        throw new HttpError(
          409,
          "Payment initialization is already in progress for this order.",
        );
      }
    }
  }

  throw new HttpError(
    409,
    "Unable to generate a unique transaction ID. Please try again.",
  );
}

export const initializePayment: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const customerId = getAuthenticatedCustomerId(response);
    const input = parsePaymentInitInput(request.body);
    const order = await getOrdersCollection().findOne({
      _id: input.orderId,
      customerId,
    });

    if (!order) {
      throw new HttpError(404, "Order not found.");
    }

    const orderDetails = getEligibleOrderDetails(order);
    const customerEmail = await resolveTrustedCustomerEmail(customerId);

    const existingPending = await findPendingTransaction(order._id);

    if (existingPending) {
      if (
        typeof existingPending.gatewayPageUrl === "string" &&
        existingPending.gatewayPageUrl.length > 0
      ) {
        response.status(200).json({
          status: "success",
          message:
            "Payment initialization already completed for the pending attempt.",
          data: toPaymentInitResponse(
            existingPending,
            order.orderNumber ?? null,
          ),
        });
        return;
      }

      throw new HttpError(
        409,
        "Payment initialization is already in progress for this order.",
      );
    }

    const pending = await insertPendingTransactionAttempt(order, customerId);

    if (pending.kind === "existing") {
      response.status(200).json({
        status: "success",
        message:
          "Payment initialization already completed for the pending attempt.",
        data: toPaymentInitResponse(pending.transaction, order.orderNumber ?? null),
      });
      return;
    }

    const pendingTransaction = pending.transaction;
    const transactionId = pendingTransaction.transactionId;
    const initResult = await initiateSslCommerzSession({
      transactionId,
      amount: order.totalPayable,
      successUrl: `${env.serverUrl}/api/payments/success`,
      failUrl: `${env.serverUrl}/api/payments/fail`,
      cancelUrl: `${env.serverUrl}/api/payments/cancel`,
      ipnUrl: `${env.serverUrl}/api/payments/ipn`,
      orderId: order._id.toHexString(),
      orderNumber: order.orderNumber,
      customerId: customerId.toHexString(),
      customerName: orderDetails.customerName,
      customerEmail,
      customerAddress: orderDetails.customerAddress,
      customerPhone: orderDetails.customerPhone,
      productName: orderDetails.productName,
      itemCount: orderDetails.itemCount,
    });

    if (!initResult.ok) {
      await getTransactionsCollection().updateOne(
        {
          _id: pendingTransaction._id,
          transactionId,
          paymentStatus: "PENDING",
        },
        {
          $set: {
            paymentStatus: "FAILED",
            failureReason: initResult.failureReason,
            updatedAt: new Date(),
          },
        },
      );

      console.warn(
        `[payments] SSLCommerz initialization failed (${initResult.failureReason}).`,
      );
      throw new HttpError(
        502,
        "Payment initialization failed. Please try again.",
      );
    }

    const updatedAt = new Date();
    const update = await getTransactionsCollection().updateOne(
      {
        _id: pendingTransaction._id,
        transactionId,
        paymentStatus: "PENDING",
      },
      {
        $set: {
          gatewayPageUrl: initResult.gatewayPageUrl,
          ...(initResult.gatewaySessionKey !== undefined
            ? { gatewaySessionKey: initResult.gatewaySessionKey }
            : {}),
          updatedAt,
        },
      },
    );

    if (update.matchedCount !== 1) {
      throw new HttpError(
        409,
        "Payment transaction state changed during initialization. Please try again.",
      );
    }

    response.status(201).json({
      status: "success",
      message: "Payment initialized successfully.",
      data: toPaymentInitResponse(
        {
          ...pendingTransaction,
          gatewayPageUrl: initResult.gatewayPageUrl,
          updatedAt,
        },
        order.orderNumber ?? null,
      ),
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};
