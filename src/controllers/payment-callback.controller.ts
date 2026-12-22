import type { RequestHandler, Response } from "express";

import { env } from "../config/env.js";
import {
  getPaymentCallbackPrecheckState,
  settleVerifiedSslCommerzPaymentFailure,
  settleVerifiedSslCommerzPaymentSuccess,
  type PaymentFailureSettlementResult,
  type PaymentSuccessSettlementResult,
} from "../lib/payment-settlement.js";
import {
  isValidSslCommerzAmount,
  validateSslCommerzPayment,
  verifySslCommerzTransactionStatus,
  type SslCommerzProviderFailureReason,
} from "../lib/sslcommerz-client.js";
import { getOrdersCollection, getTransactionsCollection } from "../models/index.js";
import type { OrderDocument } from "../types/order.types.js";
import type { TransactionDocument } from "../types/transaction.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import { assertNoQueryParameters } from "../validations/cart.validation.js";
import {
  parsePaymentCallbackInput,
} from "../validations/payment.validation.js";

interface VerifiedPaymentContext {
  order: OrderDocument;
  expectedAmount: number;
}

function amountsMatch(left: number, right: number): boolean {
  return Math.abs(left - right) <= 1e-6;
}

function buildCallbackResponseData(transaction: TransactionDocument) {
  return {
    transactionId: transaction.transactionId,
    orderId: transaction.orderId.toHexString(),
    paymentStatus: transaction.paymentStatus,
    verificationStatus: transaction.verificationStatus ?? null,
  };
}

const PAYMENT_RESULT_PATHS = {
  success: "/dashboard/customer/payment/success",
  failed: "/dashboard/customer/payment/failed",
  cancelled: "/dashboard/customer/payment/cancelled",
  pending: "/dashboard/customer/payment/pending",
} as const;

type BrowserPaymentResult = keyof typeof PAYMENT_RESULT_PATHS;

function resolveBrowserPaymentResult(
  transaction: TransactionDocument,
): BrowserPaymentResult {
  if (transaction.verificationStatus === "HELD_FOR_REVIEW") {
    return "pending";
  }

  if (transaction.paymentStatus === "PAID") {
    return "success";
  }

  if (transaction.verificationStatus === "VERIFIED_CANCELLATION") {
    return "cancelled";
  }

  if (
    transaction.paymentStatus === "FAILED" ||
    transaction.verificationStatus === "VERIFIED_FAILURE"
  ) {
    return "failed";
  }

  return "pending";
}

function sendBrowserRedirect(
  response: Response,
  transaction: TransactionDocument,
  result: BrowserPaymentResult,
): void {
  const query = new URLSearchParams({
    transactionId: transaction.transactionId,
  });
  response.redirect(
    303,
    `${env.clientUrl}${PAYMENT_RESULT_PATHS[result]}?${query.toString()}`,
  );
}

function sendCallbackSuccess(
  response: Response,
  message: string,
  transaction: TransactionDocument,
): void {
  response.status(200).json({
    status: "success",
    message,
    data: buildCallbackResponseData(transaction),
  });
}

function rejectVerification(reason: string): never {
  console.warn(
    `[payments] SSLCommerz callback verification rejected (${reason}).`,
  );
  throw new HttpError(409, "Payment could not be verified.");
}

function handleProviderUnavailable(
  reason: SslCommerzProviderFailureReason,
): never {
  console.warn(`[payments] SSLCommerz verification unavailable (${reason}).`);
  throw new HttpError(
    502,
    "Payment verification is temporarily unavailable. Please try again.",
  );
}

async function loadTransactionForCallback(
  transactionId: string,
): Promise<TransactionDocument> {
  const transaction = await getTransactionsCollection().findOne({
    transactionId,
  });

  if (!transaction) {
    throw new HttpError(404, "Transaction not found.");
  }

  return transaction;
}

async function resolvePendingOnlinePaymentContext(
  transaction: TransactionDocument,
): Promise<VerifiedPaymentContext> {
  if (transaction.paymentMethod !== "ONLINE_PAYMENT") {
    throw new HttpError(
      409,
      "Payment transaction is not eligible for verification.",
    );
  }

  const order = await getOrdersCollection().findOne({
    _id: transaction.orderId,
    customerId: transaction.customerId,
  });

  if (
    !order ||
    order.paymentMethod !== "ONLINE_PAYMENT" ||
    order.paymentStatus !== "PENDING" ||
    !isValidSslCommerzAmount(transaction.amount) ||
    !isValidSslCommerzAmount(order.totalPayable) ||
    !amountsMatch(transaction.amount, order.totalPayable)
  ) {
    throw new HttpError(409, "Payment transaction details are inconsistent.");
  }

  return { order, expectedAmount: order.totalPayable };
}

function sendBrowserPrecheckResponseIfSettled(
  response: Response,
  transaction: TransactionDocument,
): boolean {
  if (getPaymentCallbackPrecheckState(transaction) === "pending") {
    return false;
  }

  sendBrowserRedirect(
    response,
    transaction,
    resolveBrowserPaymentResult(transaction),
  );
  return true;
}

function sendIpnPrecheckResponseIfSettled(
  response: Response,
  transaction: TransactionDocument,
): boolean {
  const state = getPaymentCallbackPrecheckState(transaction);

  if (state === "pending") {
    return false;
  }

  if (state === "held") {
    sendCallbackSuccess(
      response,
      "Payment is held for manual review.",
      transaction,
    );
    return true;
  }

  if (state === "already_paid") {
    sendCallbackSuccess(
      response,
      "Payment has already been verified successfully.",
      transaction,
    );
    return true;
  }

  sendCallbackSuccess(
    response,
    "Payment transaction has already been finalized.",
    transaction,
  );
  return true;
}

function sendSuccessSettlementResponse(
  response: Response,
  result: PaymentSuccessSettlementResult,
): void {
  switch (result.kind) {
    case "settled":
      sendCallbackSuccess(
        response,
        "Payment verified successfully.",
        result.transaction,
      );
      return;
    case "held":
      sendCallbackSuccess(
        response,
        "Payment is held for manual review.",
        result.transaction,
      );
      return;
    case "already_paid":
      sendCallbackSuccess(
        response,
        "Payment has already been verified successfully.",
        result.transaction,
      );
      return;
    case "already_finalized":
      sendCallbackSuccess(
        response,
        "Payment transaction has already been finalized.",
        result.transaction,
      );
      return;
    case "conflict":
      throw new HttpError(409, "Payment transaction could not be settled.");
  }
}

function sendFailureSettlementResponse(
  response: Response,
  result: PaymentFailureSettlementResult,
): void {
  switch (result.kind) {
    case "settled":
      sendCallbackSuccess(
        response,
        result.transaction.verificationStatus === "VERIFIED_CANCELLATION"
          ? "Payment cancellation verified successfully."
          : "Payment failure verified successfully.",
        result.transaction,
      );
      return;
    case "held":
      sendCallbackSuccess(
        response,
        "Payment is held for manual review.",
        result.transaction,
      );
      return;
    case "already_paid":
      sendCallbackSuccess(
        response,
        "Payment has already been verified successfully; failure/cancellation callback ignored.",
        result.transaction,
      );
      return;
    case "already_finalized":
      sendCallbackSuccess(
        response,
        "Payment transaction has already been finalized.",
        result.transaction,
      );
      return;
    case "conflict":
      throw new HttpError(409, "Payment transaction could not be settled.");
  }
}

function sendBrowserSuccessSettlementResponse(
  response: Response,
  result: PaymentSuccessSettlementResult,
): void {
  switch (result.kind) {
    case "settled":
      sendBrowserRedirect(response, result.transaction, "success");
      return;
    case "held":
      sendBrowserRedirect(response, result.transaction, "pending");
      return;
    case "already_paid":
      sendBrowserRedirect(response, result.transaction, "success");
      return;
    case "already_finalized":
      sendBrowserRedirect(
        response,
        result.transaction,
        resolveBrowserPaymentResult(result.transaction),
      );
      return;
    case "conflict":
      throw new HttpError(409, "Payment transaction could not be settled.");
  }
}

function sendBrowserFailureSettlementResponse(
  response: Response,
  result: PaymentFailureSettlementResult,
): void {
  switch (result.kind) {
    case "settled":
      sendBrowserRedirect(
        response,
        result.transaction,
        resolveBrowserPaymentResult(result.transaction),
      );
      return;
    case "held":
      sendBrowserRedirect(response, result.transaction, "pending");
      return;
    case "already_paid":
      sendBrowserRedirect(response, result.transaction, "success");
      return;
    case "already_finalized":
      sendBrowserRedirect(
        response,
        result.transaction,
        resolveBrowserPaymentResult(result.transaction),
      );
      return;
    case "conflict":
      throw new HttpError(409, "Payment transaction could not be settled.");
  }
}

export const handlePaymentSuccess: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const payload = parsePaymentCallbackInput(request.body, "success");
    const transaction = await loadTransactionForCallback(
      payload.transactionId,
    );

    if (sendBrowserPrecheckResponseIfSettled(response, transaction)) {
      return;
    }

    const context = await resolvePendingOnlinePaymentContext(transaction);
    const validation = await validateSslCommerzPayment({
      valId: payload.validationId!,
      transactionId: transaction.transactionId,
      expectedAmount: context.expectedAmount,
    });

    if (validation.outcome === "unavailable") {
      handleProviderUnavailable(validation.reason);
    }

    if (validation.outcome === "rejected") {
      rejectVerification(validation.reason);
    }

    const result = await settleVerifiedSslCommerzPaymentSuccess({
      transaction,
      details: validation.details,
    });
    sendBrowserSuccessSettlementResponse(response, result);
  } catch (error) {
    next(mapMongoError(error));
  }
};

async function handleFailureOrCancellationCallback(
  request: Parameters<RequestHandler>[0],
  response: Response,
  kind: "fail" | "cancel",
): Promise<void> {
  assertNoQueryParameters(request.query);
  const payload = parsePaymentCallbackInput(request.body, kind);
  const transaction = await loadTransactionForCallback(payload.transactionId);

  if (sendBrowserPrecheckResponseIfSettled(response, transaction)) {
    return;
  }

  const context = await resolvePendingOnlinePaymentContext(transaction);
  const lookup = await verifySslCommerzTransactionStatus({
    transactionId: transaction.transactionId,
    expectedAmount: context.expectedAmount,
  });

  if (lookup.outcome === "unavailable") {
    handleProviderUnavailable(lookup.reason);
  }

  if (lookup.outcome === "rejected") {
    rejectVerification(lookup.reason);
  }

  if (
    lookup.details.status !== "FAILED" &&
    lookup.details.status !== "CANCELLED"
  ) {
    rejectVerification("NON_FAILURE_STATUS");
  }

  const result = await settleVerifiedSslCommerzPaymentFailure({
    transaction,
    details: lookup.details,
  });
  sendBrowserFailureSettlementResponse(response, result);
}

export const handlePaymentFailure: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    await handleFailureOrCancellationCallback(request, response, "fail");
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const handlePaymentCancellation: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    await handleFailureOrCancellationCallback(request, response, "cancel");
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const handlePaymentIpn: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const payload = parsePaymentCallbackInput(request.body, "ipn");
    const transaction = await loadTransactionForCallback(
      payload.transactionId,
    );

    if (sendIpnPrecheckResponseIfSettled(response, transaction)) {
      return;
    }

    const context = await resolvePendingOnlinePaymentContext(transaction);
    let rejectedValidation:
      | { valId: string; reason: string }
      | undefined;

    if (payload.validationId !== undefined) {
      const validation = await validateSslCommerzPayment({
        valId: payload.validationId,
        transactionId: transaction.transactionId,
        expectedAmount: context.expectedAmount,
      });

      if (validation.outcome === "unavailable") {
        handleProviderUnavailable(validation.reason);
      }

      if (validation.outcome === "verified") {
        const result = await settleVerifiedSslCommerzPaymentSuccess({
          transaction,
          details: validation.details,
        });
        sendSuccessSettlementResponse(response, result);
        return;
      }

      // A rejected validation ID can still belong to a failed/cancelled
      // payment. The provider status API is authoritative for failure flows.
      rejectedValidation = {
        valId: payload.validationId,
        reason: validation.reason,
      };
    }

    const lookup = await verifySslCommerzTransactionStatus({
      transactionId: transaction.transactionId,
      expectedAmount: context.expectedAmount,
    });

    if (lookup.outcome === "unavailable") {
      handleProviderUnavailable(lookup.reason);
    }

    if (lookup.outcome === "rejected") {
      rejectVerification(lookup.reason);
    }

    if (
      lookup.details.status === "FAILED" ||
      lookup.details.status === "CANCELLED"
    ) {
      const result = await settleVerifiedSslCommerzPaymentFailure({
        transaction,
        details: lookup.details,
      });
      sendFailureSettlementResponse(response, result);
      return;
    }

    if (lookup.details.valId === undefined) {
      rejectVerification("VALIDATION_ID_REQUIRED");
    }

    if (
      rejectedValidation !== undefined &&
      lookup.details.valId === rejectedValidation.valId
    ) {
      rejectVerification(rejectedValidation.reason);
    }

    const validation = await validateSslCommerzPayment({
      valId: lookup.details.valId,
      transactionId: transaction.transactionId,
      expectedAmount: context.expectedAmount,
    });

    if (validation.outcome === "unavailable") {
      handleProviderUnavailable(validation.reason);
    }

    if (validation.outcome === "rejected") {
      rejectVerification(validation.reason);
    }

    const result = await settleVerifiedSslCommerzPaymentSuccess({
      transaction,
      details: validation.details,
    });
    sendSuccessSettlementResponse(response, result);
  } catch (error) {
    next(mapMongoError(error));
  }
};
