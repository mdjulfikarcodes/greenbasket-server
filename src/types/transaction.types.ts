import type { ObjectId, WithId } from "mongodb";

import type { PaymentMethod, PaymentStatus } from "../constants/domain.js";
import type { BetterAuthUserId, Timestamps } from "./common.types.js";

export interface Transaction extends Timestamps {
  transactionId: string;
  orderId: ObjectId;
  customerId: BetterAuthUserId;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionTime: Date;
}

export type TransactionDocument = WithId<Transaction>;
