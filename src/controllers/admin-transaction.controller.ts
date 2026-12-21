import type { RequestHandler } from "express";
import { ObjectId, type Filter } from "mongodb";

import { getDb } from "../config/db.js";
import type {
  PaymentMethod,
  PaymentStatus,
} from "../constants/domain.js";
import {
  getOrdersCollection,
  getTransactionsCollection,
} from "../models/index.js";
import type {
  Transaction,
  TransactionDocument,
} from "../types/transaction.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import { assertNoQueryParameters } from "../validations/cart.validation.js";
import {
  parseAdminTransactionId,
  parseAdminTransactionListQuery,
} from "../validations/admin-transaction.validation.js";

const AUTH_USER_COLLECTION = "user";
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

interface AuthUserSummary {
  _id: ObjectId;
  name?: string | null;
  email?: string | null;
}

interface TransactionResponse {
  _id: string;
  transactionId: string;
  orderId: string;
  orderNumber: string | null;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionTime: Date;
  createdAt: Date;
  updatedAt: Date;
}

function createPagination(total: number, page: number, limit: number) {
  return {
    total,
    page,
    limit,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

async function resolveTransactionResponses(
  transactions: readonly TransactionDocument[],
): Promise<TransactionResponse[]> {
  if (transactions.length === 0) {
    return [];
  }

  const orderIds = [
    ...new Map(
      transactions.map((transaction) => [
        transaction.orderId.toHexString(),
        transaction.orderId,
      ]),
    ).values(),
  ];
  const customerIds = [
    ...new Map(
      transactions.map((transaction) => [
        transaction.customerId.toHexString(),
        transaction.customerId,
      ]),
    ).values(),
  ];

  const [orders, users] = await Promise.all([
    getOrdersCollection()
      .find(
        { _id: { $in: orderIds } },
        { projection: { orderNumber: 1, "deliveryInfo.customerName": 1 } },
      )
      .toArray(),
    getDb()
      .collection<AuthUserSummary>(AUTH_USER_COLLECTION)
      .find(
        { _id: { $in: customerIds } },
        { projection: { name: 1, email: 1 } },
      )
      .toArray(),
  ]);

  const ordersById = new Map(
    orders.map((order) => [order._id.toHexString(), order]),
  );
  const usersById = new Map(users.map((user) => [user._id.toHexString(), user]));

  return transactions.map((transaction) => {
    const order = ordersById.get(transaction.orderId.toHexString());
    const user = usersById.get(transaction.customerId.toHexString());
    const orderCustomerName = order?.deliveryInfo?.customerName;

    return {
      _id: transaction._id.toHexString(),
      transactionId: transaction.transactionId,
      orderId: transaction.orderId.toHexString(),
      orderNumber: order?.orderNumber ?? null,
      customerId: transaction.customerId.toHexString(),
      customerName:
        user?.name ??
        (typeof orderCustomerName === "string" ? orderCustomerName : null),
      customerEmail: user?.email ?? null,
      amount: transaction.amount,
      paymentMethod: transaction.paymentMethod,
      paymentStatus: transaction.paymentStatus,
      transactionTime: transaction.transactionTime,
      createdAt: transaction.createdAt,
      updatedAt: transaction.updatedAt,
    };
  });
}

export const getAdminTransactions: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const query = parseAdminTransactionListQuery(request.query);
    const transactions = getTransactionsCollection();
    const filter: Filter<Transaction> =
      query.paymentStatus !== undefined
        ? { paymentStatus: query.paymentStatus }
        : {};
    const skip = (query.page - 1) * query.limit;

    const [total, transactionDocuments] = await Promise.all([
      transactions.countDocuments(filter),
      transactions
        .find(filter)
        .sort({ transactionTime: -1, _id: 1 })
        .skip(skip)
        .limit(query.limit)
        .toArray(),
    ]);
    const data = await resolveTransactionResponses(transactionDocuments);

    response.status(200).json({
      status: "success",
      pagination: createPagination(total, query.page, query.limit),
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const getAdminTransactionById: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const transactionId = parseAdminTransactionId(
      request.params.transactionId,
    );
    const transactions = getTransactionsCollection();
    let transaction = await transactions.findOne({ transactionId });

    if (
      !transaction &&
      OBJECT_ID_PATTERN.test(transactionId) &&
      ObjectId.isValid(transactionId)
    ) {
      transaction = await transactions.findOne({
        _id: new ObjectId(transactionId),
      });
    }

    if (!transaction) {
      throw new HttpError(404, "Transaction not found.");
    }

    const [data] = await resolveTransactionResponses([transaction]);

    response.status(200).json({
      status: "success",
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};
