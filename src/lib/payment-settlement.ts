import type { ClientSession, Document } from "mongodb";

import type { OrderStatus, PaymentStatus } from "../constants/domain.js";
import type {
  SslCommerzTransactionStatusDetails,
  VerifiedSslCommerzPayment,
} from "../lib/sslcommerz-client.js";
import {
  getCartsCollection,
  getOrdersCollection,
  getProductsCollection,
  getTransactionsCollection,
} from "../models/index.js";
import type { OrderDocument } from "../types/order.types.js";
import type {
  TransactionDocument,
  TransactionGatewayStatus,
  TransactionVerificationStatus,
} from "../types/transaction.types.js";
import { runWithTransaction } from "../utils/mongo-transaction.js";
import {
  collectRestorationAdjustments,
  type StockAdjustment,
} from "../utils/order-stock.js";

const VERIFICATION_METADATA_FIELDS = [
  "valId",
  "bankTranId",
  "gatewayPaymentTime",
  "riskLevel",
  "gatewayStatus",
  "verificationStatus",
  "verifiedAmount",
  "verifiedCurrency",
  "verifiedAt",
] as const;

export type PaymentCallbackPrecheckState =
  | "pending"
  | "held"
  | "already_paid"
  | "already_finalized";

export type PaymentSuccessSettlementResult =
  | {
      kind: "settled";
      transaction: TransactionDocument;
      order: OrderDocument;
    }
  | { kind: "held"; transaction: TransactionDocument }
  | { kind: "already_paid"; transaction: TransactionDocument }
  | { kind: "already_finalized"; transaction: TransactionDocument }
  | { kind: "conflict" };

export type PaymentFailureSettlementResult =
  | {
      kind: "settled";
      transaction: TransactionDocument;
      order: OrderDocument;
    }
  | { kind: "held"; transaction: TransactionDocument }
  | { kind: "already_paid"; transaction: TransactionDocument }
  | { kind: "already_finalized"; transaction: TransactionDocument }
  | { kind: "conflict" };

class SettlementConflictError extends Error {
  constructor() {
    super("Payment settlement state changed concurrently.");
    this.name = "SettlementConflictError";
  }
}

export function getPaymentCallbackPrecheckState(
  transaction: TransactionDocument,
): PaymentCallbackPrecheckState {
  if (transaction.paymentStatus === "PAID") {
    return "already_paid";
  }

  if (
    transaction.paymentStatus === "FAILED" ||
    transaction.paymentStatus === "REFUNDED"
  ) {
    return "already_finalized";
  }

  if (transaction.verificationStatus === "HELD_FOR_REVIEW") {
    return "held";
  }

  if (
    transaction.paymentStatus !== "PENDING" ||
    transaction.verificationStatus !== undefined
  ) {
    return "already_finalized";
  }

  return "pending";
}

function classifyExistingTransaction(
  transaction: TransactionDocument,
):
  | { kind: "held"; transaction: TransactionDocument }
  | { kind: "already_paid"; transaction: TransactionDocument }
  | { kind: "already_finalized"; transaction: TransactionDocument }
  | { kind: "conflict" } {
  const state = getPaymentCallbackPrecheckState(transaction);

  if (state === "held") {
    return { kind: "held", transaction };
  }

  if (state === "already_paid") {
    return { kind: "already_paid", transaction };
  }

  if (state === "already_finalized") {
    return { kind: "already_finalized", transaction };
  }

  return { kind: "conflict" };
}

function amountsMatch(left: number, right: number): boolean {
  return Math.abs(left - right) <= 1e-6;
}

function buildVerificationMetadata(input: {
  now: Date;
  verificationStatus: TransactionVerificationStatus;
  gatewayStatus: TransactionGatewayStatus;
  riskLevel: 0 | 1;
  amount: number;
  valId?: string;
  bankTranId?: string;
  gatewayPaymentTime?: Date;
}): Record<string, unknown> {
  return {
    riskLevel: input.riskLevel,
    gatewayStatus: input.gatewayStatus,
    verificationStatus: input.verificationStatus,
    verifiedAmount: input.amount,
    verifiedCurrency: "BDT",
    verifiedAt: input.now,
    updatedAt: input.now,
    ...(input.valId !== undefined ? { valId: input.valId } : {}),
    ...(input.bankTranId !== undefined
      ? { bankTranId: input.bankTranId }
      : {}),
    ...(input.gatewayPaymentTime !== undefined
      ? { gatewayPaymentTime: input.gatewayPaymentTime }
      : {}),
  };
}

function buildVerificationMetadataUnset(): Record<string, ""> {
  const unset: Record<string, ""> = {};

  for (const field of VERIFICATION_METADATA_FIELDS) {
    unset[field] = "";
  }

  return unset;
}

async function rollbackTransactionClaim(
  original: TransactionDocument,
  claimedPaymentStatus: PaymentStatus,
  verificationStatus: TransactionVerificationStatus,
  claimUpdatedAt: Date,
): Promise<void> {
  try {
    await getTransactionsCollection().updateOne(
      {
        _id: original._id,
        transactionId: original.transactionId,
        paymentStatus: claimedPaymentStatus,
        verificationStatus,
        updatedAt: claimUpdatedAt,
      },
      {
        $set: {
          paymentStatus: original.paymentStatus,
          updatedAt: original.updatedAt,
        },
        $unset: buildVerificationMetadataUnset(),
      },
    );
  } catch {
    console.error(
      "[payments] Failed to roll back a standalone payment settlement claim.",
    );
  }
}

async function rollbackOrderUpdate(
  originalOrder: OrderDocument,
  targetPaymentStatus: PaymentStatus,
  targetOrderStatus: OrderStatus,
  updatedAt: Date,
): Promise<void> {
  try {
    await getOrdersCollection().updateOne(
      {
        _id: originalOrder._id,
        customerId: originalOrder.customerId,
        paymentMethod: "ONLINE_PAYMENT",
        paymentStatus: targetPaymentStatus,
        orderStatus: targetOrderStatus,
        updatedAt,
      },
      {
        $set: {
          paymentStatus: originalOrder.paymentStatus,
          orderStatus: originalOrder.orderStatus,
          updatedAt: originalOrder.updatedAt,
        },
      },
    );
  } catch {
    console.error(
      "[payments] Failed to roll back a standalone order payment update.",
    );
  }
}

function buildCartClearPipeline(
  adjustments: readonly StockAdjustment[],
  now: Date,
): Document[] {
  const orderedQuantityExpression =
    adjustments.length === 0
      ? 0
      : {
          $switch: {
            branches: adjustments.map((adjustment) => ({
              case: { $eq: ["$$item.productId", adjustment.productId] },
              then: adjustment.quantity,
            })),
            default: 0,
          },
        };

  return [
    {
      $set: {
        items: {
          $map: {
            input: { $ifNull: ["$items", []] },
            as: "item",
            in: {
              $let: {
                vars: { orderedQuantity: orderedQuantityExpression },
                in: {
                  $mergeObjects: [
                    "$$item",
                    {
                      quantity: {
                        $subtract: [
                          { $ifNull: ["$$item.quantity", 0] },
                          { $ifNull: ["$$orderedQuantity", 0] },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        },
      },
    },
    {
      $set: {
        items: {
          $filter: {
            input: "$items",
            as: "item",
            cond: { $gt: ["$$item.quantity", 0] },
          },
        },
        updatedAt: now,
      },
    },
  ];
}

async function clearCartItemsBelongingToPaidOrder(
  order: OrderDocument,
  adjustments: readonly StockAdjustment[],
  now: Date,
  session: ClientSession | undefined,
): Promise<void> {
  const sessionOptions = session ? { session } : {};

  await getCartsCollection().updateOne(
    { customerId: order.customerId },
    buildCartClearPipeline(adjustments, now),
    sessionOptions,
  );
}

async function restoreReservedStockExactlyOnce(
  order: OrderDocument,
  adjustments: readonly StockAdjustment[],
  now: Date,
  session: ClientSession | undefined,
): Promise<void> {
  if (adjustments.length === 0) {
    return;
  }

  const products = getProductsCollection();
  const sessionOptions = session ? { session } : {};
  const restored: StockAdjustment[] = [];

  try {
    for (const adjustment of adjustments) {
      const update = await products.updateOne(
        { _id: adjustment.productId },
        {
          $inc: { stockQuantity: adjustment.quantity },
          $set: { updatedAt: now },
        },
        sessionOptions,
      );

      if (update.matchedCount === 1) {
        restored.push(adjustment);
      } else {
        console.warn(
          `[payments] Skipped stock restoration because product ${adjustment.productId.toHexString()} no longer exists.`,
        );
      }
    }
  } catch (error) {
    if (!session) {
      for (const adjustment of [...restored].reverse()) {
        try {
          await products.updateOne(
            { _id: adjustment.productId },
            {
              $inc: { stockQuantity: -adjustment.quantity },
              $set: { updatedAt: new Date() },
            },
          );
        } catch {
          console.error(
            "[payments] Failed to roll back a partial standalone stock restoration.",
          );
        }
      }
    }

    throw error;
  }
}

async function holdSslCommerzPaymentForReview(
  transaction: TransactionDocument,
  details: VerifiedSslCommerzPayment,
): Promise<PaymentSuccessSettlementResult> {
  const now = new Date();
  const transactions = getTransactionsCollection();
  const metadata = buildVerificationMetadata({
    now,
    verificationStatus: "HELD_FOR_REVIEW",
    gatewayStatus: details.gatewayStatus,
    riskLevel: 1,
    amount: details.amount,
    valId: details.valId,
    bankTranId: details.bankTranId,
    gatewayPaymentTime: details.gatewayPaymentTime,
  });

  const updated = await transactions.findOneAndUpdate(
    {
      _id: transaction._id,
      transactionId: transaction.transactionId,
      paymentStatus: "PENDING",
      verificationStatus: { $exists: false },
    },
    { $set: metadata },
    { returnDocument: "after" },
  );

  if (updated) {
    return { kind: "held", transaction: updated };
  }

  const latest = await transactions.findOne({
    _id: transaction._id,
    transactionId: transaction.transactionId,
  });

  if (!latest) {
    return { kind: "conflict" };
  }

  return classifyExistingTransaction(latest);
}

/**
 * Applies a provider-verified successful online payment. Risk-level 1
 * verifications are held for manual review and never mark the order paid,
 * clear the cart, or change reserved stock.
 */
export async function settleVerifiedSslCommerzPaymentSuccess(input: {
  transaction: TransactionDocument;
  details: VerifiedSslCommerzPayment;
}): Promise<PaymentSuccessSettlementResult> {
  if (input.details.riskLevel === 1) {
    return holdSslCommerzPaymentForReview(input.transaction, input.details);
  }

  try {
    return await runWithTransaction(async (session) => {
      const sessionOptions = session ? { session } : {};
      const now = new Date();
      const transactions = getTransactionsCollection();
      const orders = getOrdersCollection();

      const currentTransaction = await transactions.findOne(
        {
          _id: input.transaction._id,
          transactionId: input.transaction.transactionId,
        },
        sessionOptions,
      );

      if (!currentTransaction) {
        return { kind: "conflict" };
      }

      const precheck = getPaymentCallbackPrecheckState(currentTransaction);

      if (precheck !== "pending") {
        return classifyExistingTransaction(currentTransaction);
      }

      if (
        currentTransaction.paymentMethod !== "ONLINE_PAYMENT" ||
        input.details.transactionId !== currentTransaction.transactionId
      ) {
        return { kind: "conflict" };
      }

      const order = await orders.findOne(
        {
          _id: currentTransaction.orderId,
          customerId: currentTransaction.customerId,
        },
        sessionOptions,
      );

      if (
        !order ||
        order.paymentMethod !== "ONLINE_PAYMENT" ||
        order.paymentStatus !== "PENDING" ||
        order.orderStatus === "CANCELLED" ||
        !amountsMatch(order.totalPayable, currentTransaction.amount) ||
        !amountsMatch(order.totalPayable, input.details.amount)
      ) {
        return { kind: "conflict" };
      }

      const adjustments = collectRestorationAdjustments(order);
      const metadata = buildVerificationMetadata({
        now,
        verificationStatus: "VERIFIED_SUCCESS",
        gatewayStatus: input.details.gatewayStatus,
        riskLevel: 0,
        amount: input.details.amount,
        valId: input.details.valId,
        bankTranId: input.details.bankTranId,
        gatewayPaymentTime: input.details.gatewayPaymentTime,
      });

      const claimed = await transactions.findOneAndUpdate(
        {
          _id: currentTransaction._id,
          transactionId: currentTransaction.transactionId,
          paymentStatus: "PENDING",
          verificationStatus: { $exists: false },
        },
        {
          $set: {
            paymentStatus: "PAID",
            ...metadata,
          },
        },
        { ...sessionOptions, returnDocument: "after" },
      );

      if (!claimed) {
        const latest = await transactions.findOne(
          {
            _id: currentTransaction._id,
            transactionId: currentTransaction.transactionId,
          },
          sessionOptions,
        );

        return latest ? classifyExistingTransaction(latest) : { kind: "conflict" };
      }

      const nextOrderStatus: OrderStatus =
        order.orderStatus === "PENDING" ? "CONFIRMED" : order.orderStatus;
      const updatedOrder = await orders.findOneAndUpdate(
        {
          _id: order._id,
          customerId: currentTransaction.customerId,
          paymentMethod: "ONLINE_PAYMENT",
          paymentStatus: "PENDING",
          orderStatus: order.orderStatus,
        },
        {
          $set: {
            paymentStatus: "PAID",
            orderStatus: nextOrderStatus,
            updatedAt: now,
          },
        },
        { ...sessionOptions, returnDocument: "after" },
      );

      if (!updatedOrder) {
        if (session) {
          throw new SettlementConflictError();
        }

        await rollbackTransactionClaim(
          currentTransaction,
          "PAID",
          "VERIFIED_SUCCESS",
          now,
        );
        return { kind: "conflict" };
      }

      try {
        await clearCartItemsBelongingToPaidOrder(
          updatedOrder,
          adjustments,
          now,
          session,
        );
      } catch (error) {
        if (session) {
          throw error;
        }

        await rollbackOrderUpdate(order, "PAID", nextOrderStatus, now);
        await rollbackTransactionClaim(
          currentTransaction,
          "PAID",
          "VERIFIED_SUCCESS",
          now,
        );
        throw error;
      }

      return { kind: "settled", transaction: claimed, order: updatedOrder };
    });
  } catch (error) {
    if (error instanceof SettlementConflictError) {
      return { kind: "conflict" };
    }

    throw error;
  }
}

/**
 * Applies a provider-verified failed or cancelled online payment. The
 * transaction transition is the single conditional claim that guarantees
 * stock restoration and state updates happen at most once.
 */
export async function settleVerifiedSslCommerzPaymentFailure(input: {
  transaction: TransactionDocument;
  details: SslCommerzTransactionStatusDetails;
}): Promise<PaymentFailureSettlementResult> {
  if (
    input.details.status !== "FAILED" &&
    input.details.status !== "CANCELLED"
  ) {
    return { kind: "conflict" };
  }

  const verificationStatus: TransactionVerificationStatus =
    input.details.status === "CANCELLED"
      ? "VERIFIED_CANCELLATION"
      : "VERIFIED_FAILURE";
  const gatewayStatus: TransactionGatewayStatus = input.details.status;

  try {
    return await runWithTransaction(async (session) => {
      const sessionOptions = session ? { session } : {};
      const now = new Date();
      const transactions = getTransactionsCollection();
      const orders = getOrdersCollection();

      const currentTransaction = await transactions.findOne(
        {
          _id: input.transaction._id,
          transactionId: input.transaction.transactionId,
        },
        sessionOptions,
      );

      if (!currentTransaction) {
        return { kind: "conflict" };
      }

      const precheck = getPaymentCallbackPrecheckState(currentTransaction);

      if (precheck !== "pending") {
        return classifyExistingTransaction(currentTransaction);
      }

      if (
        currentTransaction.paymentMethod !== "ONLINE_PAYMENT" ||
        input.details.transactionId !== currentTransaction.transactionId
      ) {
        return { kind: "conflict" };
      }

      const order = await orders.findOne(
        {
          _id: currentTransaction.orderId,
          customerId: currentTransaction.customerId,
        },
        sessionOptions,
      );

      if (
        !order ||
        order.paymentMethod !== "ONLINE_PAYMENT" ||
        !amountsMatch(order.totalPayable, currentTransaction.amount) ||
        !amountsMatch(order.totalPayable, input.details.amount)
      ) {
        return { kind: "conflict" };
      }

      if (order.paymentStatus === "PAID") {
        return { kind: "already_paid", transaction: currentTransaction };
      }

      if (order.paymentStatus !== "PENDING") {
        return { kind: "conflict" };
      }

      const canCancelOrder =
        order.orderStatus === "PENDING" ||
        order.orderStatus === "CONFIRMED" ||
        order.orderStatus === "PROCESSING";
      const orderAlreadyCancelled = order.orderStatus === "CANCELLED";

      if (!canCancelOrder && !orderAlreadyCancelled) {
        return { kind: "conflict" };
      }

      const adjustments = canCancelOrder
        ? collectRestorationAdjustments(order)
        : [];
      const metadata = buildVerificationMetadata({
        now,
        verificationStatus,
        gatewayStatus,
        riskLevel: input.details.riskLevel,
        amount: input.details.amount,
        valId: input.details.valId,
        bankTranId: input.details.bankTranId,
        gatewayPaymentTime: input.details.gatewayPaymentTime,
      });

      const claimed = await transactions.findOneAndUpdate(
        {
          _id: currentTransaction._id,
          transactionId: currentTransaction.transactionId,
          paymentStatus: "PENDING",
          verificationStatus: { $exists: false },
        },
        {
          $set: {
            paymentStatus: "FAILED",
            ...metadata,
          },
        },
        { ...sessionOptions, returnDocument: "after" },
      );

      if (!claimed) {
        const latest = await transactions.findOne(
          {
            _id: currentTransaction._id,
            transactionId: currentTransaction.transactionId,
          },
          sessionOptions,
        );

        return latest ? classifyExistingTransaction(latest) : { kind: "conflict" };
      }

      const updatedOrder = await orders.findOneAndUpdate(
        {
          _id: order._id,
          customerId: currentTransaction.customerId,
          paymentMethod: "ONLINE_PAYMENT",
          paymentStatus: "PENDING",
          orderStatus: order.orderStatus,
        },
        {
          $set: {
            paymentStatus: "FAILED",
            orderStatus: "CANCELLED",
            updatedAt: now,
          },
        },
        { ...sessionOptions, returnDocument: "after" },
      );

      if (!updatedOrder) {
        if (session) {
          throw new SettlementConflictError();
        }

        await rollbackTransactionClaim(
          currentTransaction,
          "FAILED",
          verificationStatus,
          now,
        );
        return { kind: "conflict" };
      }

      if (canCancelOrder) {
        try {
          await restoreReservedStockExactlyOnce(
            updatedOrder,
            adjustments,
            now,
            session,
          );
        } catch (error) {
          if (session) {
            throw error;
          }

          await rollbackOrderUpdate(
            order,
            "FAILED",
            "CANCELLED",
            now,
          );
          await rollbackTransactionClaim(
            currentTransaction,
            "FAILED",
            verificationStatus,
            now,
          );
          throw error;
        }
      }

      return { kind: "settled", transaction: claimed, order: updatedOrder };
    });
  } catch (error) {
    if (error instanceof SettlementConflictError) {
      return { kind: "conflict" };
    }

    throw error;
  }
}
