import assert from "node:assert/strict";
import test from "node:test";

import { ObjectId, type Db } from "mongodb";

import {
  closeDatabaseConnection,
  connectToDatabase,
} from "../src/config/db.js";
import { getStoreManagerOverview } from "../src/controllers/dashboard.controller.js";

interface OverviewResult {
  statusCode: number;
  body: any;
}

async function callStoreManagerOverview(
  storeManagerId: ObjectId,
): Promise<OverviewResult> {
  let statusCode = 500;
  let body: any = null;
  let nextError: unknown = null;

  const request = { query: {} } as any;
  const response = {
    locals: { user: { id: storeManagerId, role: "STORE_MANAGER" } },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as any;

  await getStoreManagerOverview(request, response, (error?: unknown) => {
    nextError = error;
  });

  if (nextError) {
    throw nextError;
  }

  return { statusCode, body };
}

test("store manager overview excludes CANCELLED orders from totalSales", async () => {
  let db: Db | null = null;
  const createdStoreIds: ObjectId[] = [];
  const createdOrderIds: ObjectId[] = [];

  try {
    db = await connectToDatabase();

    const storeManagerId = new ObjectId();
    const storeId = new ObjectId();
    const customerId = new ObjectId();

    await db.collection("stores").insertOne({
      _id: storeId,
      storeName: `Dashboard Total Sales Test Store ${storeId.toHexString()}`,
      storeManagerId,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    createdStoreIds.push(storeId);

    const now = new Date();
    const orders = [
      {
        _id: new ObjectId(),
        orderNumber: `DASH-${storeId.toHexString()}-1`,
        storeId,
        customerId,
        orderStatus: "DELIVERED",
        paymentStatus: "PAID",
        totalPayable: 100.1,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new ObjectId(),
        orderNumber: `DASH-${storeId.toHexString()}-2`,
        storeId,
        customerId,
        orderStatus: "CONFIRMED",
        paymentStatus: "PAID",
        totalPayable: 50.25,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new ObjectId(),
        orderNumber: `DASH-${storeId.toHexString()}-3`,
        storeId,
        customerId,
        orderStatus: "CANCELLED",
        paymentStatus: "PAID",
        totalPayable: 999.99,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new ObjectId(),
        orderNumber: `DASH-${storeId.toHexString()}-4`,
        storeId,
        customerId,
        orderStatus: "PENDING",
        paymentStatus: "PENDING",
        totalPayable: 75,
        createdAt: now,
        updatedAt: now,
      },
    ];

    await db.collection("orders").insertMany(orders);
    createdOrderIds.push(...orders.map((order) => order._id));

    const result = await callStoreManagerOverview(storeManagerId);

    assert.equal(result.statusCode, 200);
    assert.equal(result.body.status, "success");

    const { charts, ...stats } = result.body.data;
    assert.deepEqual(stats, {
      totalProducts: 0,
      availableProducts: 0,
      lowStockProducts: 0,
      outOfStockProducts: 0,
      totalOrders: 4,
      pendingOrders: 1,
      completedOrders: 1,
      totalSales: 150.35,
    });
    assert.deepEqual(
      charts.map((chart: { title: string }) => chart.title),
      ["Order Trend", "Sales Trend"],
    );
    for (const chart of charts) {
      assert.equal(chart.data.length, 7);
    }
  } finally {
    if (db) {
      await db
        .collection("orders")
        .deleteMany({ _id: { $in: createdOrderIds } });
      await db
        .collection("stores")
        .deleteMany({ _id: { $in: createdStoreIds } });
    }

    await closeDatabaseConnection();
  }
});
