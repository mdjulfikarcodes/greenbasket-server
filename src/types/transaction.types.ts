import type { ObjectId, WithId } from "mongodb";

import type { PaymentMethod, PaymentStatus } from "../constants/domain.js";
import type { BetterAuthUserId, Timestamps } from "./common.types.js";

export const TRANSACTION_GATEWAY_STATUSES = [
  "VALID",
  "VALIDATED",
  "FAILED",
  "CANCELLED",
] as const;

export type TransactionGatewayStatus =
  (typeof TRANSACTION_GATEWAY_STATUSES)[number];

export const TRANSACTION_VERIFICATION_STATUSES = [
  "VERIFIED_SUCCESS",
  "HELD_FOR_REVIEW",
  "VERIFIED_FAILURE",
  "VERIFIED_CANCELLATION",
] as const;

export type TransactionVerificationStatus =
  (typeof TRANSACTION_VERIFICATION_STATUSES)[number];

export interface Transaction extends Timestamps {
  transactionId: string;
  orderId: ObjectId;
  customerId: BetterAuthUserId;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionTime: Date;
  gatewayPageUrl?: string;
  gatewaySessionKey?: string;
  failureReason?: string;
  valId?: string;
  bankTranId?: string;
  gatewayPaymentTime?: Date;
  riskLevel?: 0 | 1;
  gatewayStatus?: TransactionGatewayStatus;
  verificationStatus?: TransactionVerificationStatus;
  verifiedAmount?: number;
  verifiedCurrency?: "BDT";
  verifiedAt?: Date;
}

export type TransactionDocument = WithId<Transaction>;
