import assert from "node:assert/strict";
import test from "node:test";
import type { Server } from "node:http";

import { ObjectId, type Db } from "mongodb";

import { app } from "../src/app.js";
import { env } from "../src/config/env.js";
import {
  closeDatabaseConnection,
  connectToDatabase,
} from "../src/config/db.js";
import { initializeDatabaseCollections } from "../src/models/index.js";

const RUN_ID = `${Date.now()}`;
const PASSWORD = "TestPass123";
const TEST_PREFIX = `customerorders-${RUN_ID}`;

let db: Db;
let server: Server;
let apiBase = "";

const createdUserIds: ObjectId[] = [];
const createdStoreIds: ObjectId[] = [];
const createdProductIds: ObjectId[] = [];
const createdOrderIds: ObjectId[] = [];

interface AuthAccount {
  id: ObjectId;
  email: string;
  cookie: string;
}

interface ApiResult {
  status: number;
  body: any;
  text: string;
}

function getCookieHeader(response: Response): string {
  const headers = response.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const rawCookies =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : [response.headers.get("set-cookie")].filter(
          (value): value is string => Boolean(value),
        );

  return rawCookies
    .map((cookie) => cookie.split(";")[0]?.trim())
    .filter((cookie): cookie is string => Boolean(cookie))
    .join("; ");
}

async function createAuthAccount(
  label: string,
  role: "NORMAL_USER" | "STORE_MANAGER",
): Promise<AuthAccount> {
  const email = `${TEST_PREFIX}-${label}@example.com`;
  const origin = new URL(env.authServerUrl).origin;
  const signUpResponse = await fetch(
    `${env.authServerUrl}/api/auth/sign-up/email`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
      },
      body: JSON.stringify({
        name: `Customer Orders Test ${label}`,
        email,
        password: PASSWORD,
        role,
      }),
    },
  );

  assert.ok(
    signUpResponse.ok,
    `Sign-up failed for ${label}: ${signUpResponse.status} ${await signUpResponse.text()}`,
  );

  let cookie = getCookieHeader(signUpResponse);

  if (!cookie) {
    const signInResponse = await fetch(
      `${env.authServerUrl}/api/auth/sign-in/email`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
        },
        body: JSON.stringify({ email, password: PASSWORD }),
      },
    );
    assert.ok(
      signInResponse.ok,
      `Sign-in failed for ${label}: ${signInResponse.status} ${await signInResponse.text()}`,
    );
    cookie = getCookieHeader(signInResponse);
  }

  assert.ok(cookie, `No session cookie returned for ${label}`);

  const user = await db
    .collection("user")
    .findOne<{ _id: ObjectId }>({ email });
  assert.ok(user, `User document missing for ${label}`);
  createdUserIds.push(user._id);

  return { id: user._id, email, cookie };
}

function orderBody() {
  return {
    deliveryInfo: {
      customerName: "Customer Orders Test Customer",
      contactNumber: "+880 1712-345678",
      address: "House 10, Road 5, Dhanmondi, Dhaka",
    },
    paymentMethod: "CASH_ON_DELIVERY",
  };
}

async function apiRequest(
  method: string,
  path: string,
  options: { cookie?: string; body?: unknown } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let body: any = null;

  try {
    body = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  return { status: response.status, body, text };
}

async function seedStore(
  storeName: string,
  storeManagerId: ObjectId,
): Promise<ObjectId> {
  const now = new Date();
  const _id = new ObjectId();
  await db.collection("stores").insertOne({
    _id,
    storeName,
    description: "Temporary customer orders test store",
    address: "Test Address, Dhaka",
    contactNumber: "+8801712345678",
    email: `${TEST_PREFIX}-${_id.toHexString()}@example.com`,
    storeManagerId,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });
  createdStoreIds.push(_id);
  return _id;
}

async function seedProduct(options: {
  storeId: ObjectId;
  storeManagerId: ObjectId;
  categoryId: ObjectId;
  name: string;
  regularPrice: number;
  stockQuantity: number;
}): Promise<ObjectId> {
  const now = new Date();
  const _id = new ObjectId();
  await db.collection("products").insertOne({
    _id,
    productName: options.name,
    description: "Temporary customer orders test product",
    imageUrl: "https://example.com/test-product.jpg",
    categoryId: options.categoryId,
    storeId: options.storeId,
    storeManagerId: options.storeManagerId,
    regularPrice: options.regularPrice,
    unit: "piece",
    stockQuantity: options.stockQuantity,
    createdAt: now,
    updatedAt: now,
  });
  createdProductIds.push(_id);
  return _id;
}

async function getProductStock(productId: ObjectId): Promise<number> {
  const product = await db
    .collection("products")
    .findOne<{ stockQuantity: number }>(
      { _id: productId },
      { projection: { stockQuantity: 1 } },
    );
  assert.ok(product, "Expected product to exist");
  return product.stockQuantity;
}

async function placeOrder(
  cookie: string,
  productId: ObjectId,
  quantity: number,
): Promise<any> {
  const add = await apiRequest("POST", "/cart/items", {
    cookie,
    body: { productId: productId.toHexString(), quantity },
  });
  assert.equal(add.status, 201, add.text);

  const result = await apiRequest("POST", "/orders", {
    cookie,
    body: orderBody(),
  });
  assert.equal(result.status, 201, result.text);
  createdOrderIds.push(new ObjectId(result.body.data._id));
  return result.body.data;
}

async function patchStatus(
  cookie: string,
  orderId: string,
  orderStatus: string,
): Promise<ApiResult> {
  return apiRequest("PATCH", `/store-manager/orders/${orderId}/status`, {
    cookie,
    body: { orderStatus },
  });
}

async function cancelOrder(
  cookie: string,
  orderId: string,
  body?: unknown,
): Promise<ApiResult> {
  return apiRequest("PATCH", `/orders/${orderId}/cancel`, {
    cookie,
    ...(body !== undefined ? { body } : {}),
  });
}

async function snapshotCounts(): Promise<Record<string, number>> {
  const names = [
    "user",
    "session",
    "account",
    "verification",
    "stores",
    "products",
    "carts",
    "orders",
    "transactions",
  ];
  const counts: Record<string, number> = {};
  for (const name of names) {
    counts[name] = await db.collection(name).countDocuments();
  }
  return counts;
}

async function cleanup(): Promise<void> {
  if (!db) return;

  await db.collection("orders").deleteMany({
    $or: [
      { customerId: { $in: createdUserIds } },
      { storeId: { $in: createdStoreIds } },
      ...(createdOrderIds.length > 0
        ? [{ _id: { $in: createdOrderIds } }]
        : []),
    ],
  });
  await db
    .collection("carts")
    .deleteMany({ customerId: { $in: createdUserIds } });
  await db
    .collection("transactions")
    .deleteMany({ customerId: { $in: createdUserIds } });
  await db.collection("products").deleteMany({
    $or: [
      { _id: { $in: createdProductIds } },
      { storeId: { $in: createdStoreIds } },
    ],
  });
  await db.collection("stores").deleteMany({ _id: { $in: createdStoreIds } });
  await db
    .collection("session")
    .deleteMany({ userId: { $in: createdUserIds } });
  await db
    .collection("account")
    .deleteMany({ userId: { $in: createdUserIds } });
  await db.collection("user").deleteMany({ _id: { $in: createdUserIds } });
  await db.collection("verification").deleteMany({
    $or: [
      { identifier: { $regex: TEST_PREFIX } },
      { value: { $regex: TEST_PREFIX } },
    ],
  });
}

test("customer orders, detail, and cancellation APIs", async (t) => {
  db = await connectToDatabase();
  await initializeDatabaseCollections(db);
  const baselineCounts = await snapshotCounts();

  const customer1 = await createAuthAccount("customer1", "NORMAL_USER");
  const customer2 = await createAuthAccount("customer2", "NORMAL_USER");
  const manager = await createAuthAccount("manager", "STORE_MANAGER");
  const admin = await createAuthAccount("admin", "NORMAL_USER");
  await db
    .collection("user")
    .updateOne({ _id: admin.id }, { $set: { role: "ADMIN" } });

  const category = await db
    .collection("categories")
    .findOne<{ _id: ObjectId }>({}, { projection: { _id: 1 } });
  assert.ok(category, "At least one category is required for order tests");

  const storeId = await seedStore(`${TEST_PREFIX}-store`, manager.id);
  const productA = await seedProduct({
    storeId,
    storeManagerId: manager.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-a`,
    regularPrice: 100,
    stockQuantity: 10,
  });
  const productB = await seedProduct({
    storeId,
    storeManagerId: manager.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-b`,
    regularPrice: 50,
    stockQuantity: 5,
  });

  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", () => resolve());
    server.once("error", reject);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  apiBase = `http://127.0.0.1:${address.port}/api`;

  try {
    await t.test("customer lists only their own paginated orders", async () => {
      const order1 = await placeOrder(customer1.cookie, productA, 1);
      const order2 = await placeOrder(customer1.cookie, productA, 2);
      const order3 = await placeOrder(customer1.cookie, productB, 1);
      const order4 = await placeOrder(customer1.cookie, productB, 1);

      assert.equal(await getProductStock(productA), 7);
      assert.equal(await getProductStock(productB), 3);

      const baseTime = new Date("2026-12-20T14:00:00.000Z").getTime();
      const createdOrders = [order1, order2, order3, order4];
      for (let index = 0; index < createdOrders.length; index += 1) {
        await db.collection("orders").updateOne(
          { _id: new ObjectId(createdOrders[index]._id) },
          {
            $set: {
              createdAt: new Date(baseTime + (index + 1) * 60_000),
            },
          },
        );
      }

      const page1 = await apiRequest("GET", "/orders?page=1&limit=2", {
        cookie: customer1.cookie,
      });
      assert.equal(page1.status, 200, page1.text);
      assert.deepEqual(page1.body.pagination, {
        total: 4,
        page: 1,
        limit: 2,
        totalPages: 2,
      });
      assert.deepEqual(
        page1.body.data.map((order: any) => order._id),
        [order4._id, order3._id],
      );

      const page2 = await apiRequest("GET", "/orders?page=2&limit=2", {
        cookie: customer1.cookie,
      });
      assert.equal(page2.status, 200, page2.text);
      assert.deepEqual(
        page2.body.data.map((order: any) => order._id),
        [order2._id, order1._id],
      );

      const requiredFields = [
        "orderNumber",
        "items",
        "totalPayable",
        "orderStatus",
        "paymentStatus",
        "createdAt",
      ];
      for (const field of requiredFields) {
        assert.ok(field in page1.body.data[0], `Missing ${field}`);
      }
      assert.equal(page1.body.data[0].paymentStatus, "PENDING");
      assert.equal(page1.body.data[0].orderStatus, "PENDING");

      const outOfRange = await apiRequest("GET", "/orders?page=3&limit=2", {
        cookie: customer1.cookie,
      });
      assert.equal(outOfRange.status, 200, outOfRange.text);
      assert.deepEqual(outOfRange.body.data, []);
      assert.equal(outOfRange.body.pagination.total, 4);

      const customer2Empty = await apiRequest("GET", "/orders", {
        cookie: customer2.cookie,
      });
      assert.equal(customer2Empty.status, 200, customer2Empty.text);
      assert.deepEqual(customer2Empty.body.data, []);
      assert.equal(customer2Empty.body.pagination.total, 0);

      const customer2Order = await placeOrder(customer2.cookie, productB, 1);
      assert.equal(await getProductStock(productB), 2);

      const customer2List = await apiRequest("GET", "/orders", {
        cookie: customer2.cookie,
      });
      assert.equal(customer2List.status, 200, customer2List.text);
      assert.deepEqual(
        customer2List.body.data.map((order: any) => order._id),
        [customer2Order._id],
      );

      const customer1StillFour = await apiRequest("GET", "/orders", {
        cookie: customer1.cookie,
      });
      assert.equal(customer1StillFour.status, 200, customer1StillFour.text);
      assert.equal(customer1StillFour.body.pagination.total, 4);
      assert.ok(
        !customer1StillFour.body.data.some(
          (order: any) => order._id === customer2Order._id,
        ),
      );

      assert.equal(
        (
          await apiRequest(
            "GET",
            `/orders?customerId=${customer2.id.toHexString()}`,
            { cookie: customer1.cookie },
          )
        ).status,
        400,
      );
      assert.equal(
        (await apiRequest("GET", "/orders?page=0", { cookie: customer1.cookie }))
          .status,
        400,
      );
    });

    await t.test("customer can access only their own order detail", async () => {
      const orders = await db
        .collection("orders")
        .find({ customerId: customer1.id })
        .sort({ createdAt: -1 })
        .toArray();
      assert.equal(orders.length, 4);
      const ownOrderId = orders[0]!._id.toHexString();

      const own = await apiRequest("GET", `/orders/${ownOrderId}`, {
        cookie: customer1.cookie,
      });
      assert.equal(own.status, 200, own.text);
      assert.equal(own.body.status, "success");
      assert.equal(own.body.data._id, ownOrderId);
      assert.equal(own.body.data.customerId, customer1.id.toHexString());
      assert.ok(Array.isArray(own.body.data.items));
      assert.ok(own.body.data.items.length > 0);
      assert.equal(typeof own.body.data.totalPayable, "number");
      assert.equal(own.body.data.paymentStatus, "PENDING");

      const otherCustomer = await apiRequest("GET", `/orders/${ownOrderId}`, {
        cookie: customer2.cookie,
      });
      assert.equal(otherCustomer.status, 404, otherCustomer.text);

      const invalidId = await apiRequest("GET", "/orders/not-an-object-id", {
        cookie: customer1.cookie,
      });
      assert.equal(invalidId.status, 404, invalidId.text);

      const missingId = await apiRequest(
        "GET",
        `/orders/${new ObjectId().toHexString()}`,
        { cookie: customer1.cookie },
      );
      assert.equal(missingId.status, 404, missingId.text);

      assert.equal(
        (
          await apiRequest("GET", `/orders/${ownOrderId}?customerId=other`, {
            cookie: customer1.cookie,
          })
        ).status,
        400,
      );
    });

    await t.test("cancellation restores stock once for eligible statuses", async () => {
      const orders = await db
        .collection("orders")
        .find({ customerId: customer1.id })
        .sort({ createdAt: 1 })
        .toArray();
      const [order1, order2, order3] = orders;
      assert.ok(order1 && order2 && order3);

      assert.equal(await getProductStock(productA), 7);
      const cancelPending = await cancelOrder(
        customer1.cookie,
        order1._id.toHexString(),
      );
      assert.equal(cancelPending.status, 200, cancelPending.text);
      assert.equal(cancelPending.body.message, "Order cancelled successfully.");
      assert.equal(cancelPending.body.data.orderStatus, "CANCELLED");
      assert.equal(cancelPending.body.data.paymentStatus, "PENDING");
      assert.equal(await getProductStock(productA), 8);

      const duplicateCancel = await cancelOrder(
        customer1.cookie,
        order1._id.toHexString(),
      );
      assert.equal(duplicateCancel.status, 409, duplicateCancel.text);
      assert.equal(await getProductStock(productA), 8);

      const confirm = await patchStatus(
        manager.cookie,
        order2._id.toHexString(),
        "CONFIRMED",
      );
      assert.equal(confirm.status, 200, confirm.text);
      const cancelConfirmed = await cancelOrder(
        customer1.cookie,
        order2._id.toHexString(),
      );
      assert.equal(cancelConfirmed.status, 200, cancelConfirmed.text);
      assert.equal(cancelConfirmed.body.data.orderStatus, "CANCELLED");
      assert.equal(await getProductStock(productA), 10);

      const processing = await patchStatus(
        manager.cookie,
        order3._id.toHexString(),
        "CONFIRMED",
      );
      assert.equal(processing.status, 200, processing.text);
      const processingUpdate = await patchStatus(
        manager.cookie,
        order3._id.toHexString(),
        "PROCESSING",
      );
      assert.equal(processingUpdate.status, 200, processingUpdate.text);
      const cancelProcessing = await cancelOrder(
        customer1.cookie,
        order3._id.toHexString(),
      );
      assert.equal(cancelProcessing.status, 200, cancelProcessing.text);
      assert.equal(await getProductStock(productB), 3);
    });

    await t.test("ineligible, cross-owner, and invalid cancellations are rejected", async () => {
      const orders = await db
        .collection("orders")
        .find({ customerId: customer1.id })
        .sort({ createdAt: -1 })
        .toArray();
      const latestOrder = orders.find(
        (order) => order.orderStatus === "PENDING",
      );
      assert.ok(latestOrder, "Expected one pending customer order");

      for (const status of ["CONFIRMED", "PROCESSING", "SHIPPED"]) {
        const update = await patchStatus(
          manager.cookie,
          latestOrder._id.toHexString(),
          status,
        );
        assert.equal(update.status, 200, update.text);
      }

      const beforeStock = await getProductStock(productB);
      const shippedCancel = await cancelOrder(
        customer1.cookie,
        latestOrder._id.toHexString(),
      );
      assert.equal(shippedCancel.status, 409, shippedCancel.text);
      assert.match(shippedCancel.body.message, /Invalid order status transition/);
      assert.equal(await getProductStock(productB), beforeStock);
      assert.equal(
        (
          await apiRequest(
            "GET",
            `/orders/${latestOrder._id.toHexString()}`,
            { cookie: customer1.cookie },
          )
        ).body.data.orderStatus,
        "SHIPPED",
      );

      const customer2Orders = await db
        .collection("orders")
        .find({ customerId: customer2.id })
        .toArray();
      assert.equal(customer2Orders.length, 1);
      const customer2Order = customer2Orders[0]!;

      const crossOwnerCancel = await cancelOrder(
        customer1.cookie,
        customer2Order._id.toHexString(),
      );
      assert.equal(crossOwnerCancel.status, 404, crossOwnerCancel.text);
      assert.equal(await getProductStock(productB), beforeStock);
      assert.equal(
        (
          await apiRequest("GET", `/orders/${customer2Order._id.toHexString()}`, {
            cookie: customer2.cookie,
          })
        ).body.data.orderStatus,
        "PENDING",
      );

      const invalidBody = await cancelOrder(
        customer2.cookie,
        customer2Order._id.toHexString(),
        { orderStatus: "CANCELLED" },
      );
      assert.equal(invalidBody.status, 400, invalidBody.text);
      assert.equal(await getProductStock(productB), beforeStock);

      const customer2Cancel = await cancelOrder(
        customer2.cookie,
        customer2Order._id.toHexString(),
      );
      assert.equal(customer2Cancel.status, 200, customer2Cancel.text);
      assert.equal(await getProductStock(productB), beforeStock + 1);
    });

    await t.test("concurrent customer cancellations restore stock once", async () => {
      const beforeStock = await getProductStock(productA);
      const order = await placeOrder(customer1.cookie, productA, 2);
      assert.equal(await getProductStock(productA), beforeStock - 2);

      const beforeStockAfterOrder = await getProductStock(productA);
      const [first, second] = await Promise.all([
        cancelOrder(customer1.cookie, order._id),
        cancelOrder(customer1.cookie, order._id),
      ]);
      assert.deepEqual(
        [first.status, second.status].sort((a, b) => a - b),
        [200, 409],
      );
      assert.equal(await getProductStock(productA), beforeStockAfterOrder + 2);

      const stored = await db
        .collection("orders")
        .findOne<{ orderStatus: string; paymentStatus: string }>({
          _id: new ObjectId(order._id),
        });
      assert.equal(stored?.orderStatus, "CANCELLED");
      assert.equal(stored?.paymentStatus, "PENDING");
    });

    await t.test("role-based access is enforced on customer order routes", async () => {
      const ownOrderId = createdOrderIds[0]!.toHexString();

      for (const cookie of [admin.cookie, manager.cookie]) {
        assert.equal(
          (await apiRequest("GET", "/orders", { cookie })).status,
          403,
        );
        assert.equal(
          (await apiRequest("GET", `/orders/${ownOrderId}`, { cookie }))
            .status,
          403,
        );
        assert.equal(
          (await cancelOrder(cookie, ownOrderId)).status,
          403,
        );
      }

      assert.equal((await apiRequest("GET", "/orders")).status, 401);
      assert.equal(
        (await apiRequest("GET", `/orders/${ownOrderId}`)).status,
        401,
      );
      assert.equal((await cancelOrder("", ownOrderId)).status, 401);

      assert.equal(
        (
          await apiRequest("GET", "/orders", {
            cookie: "better-auth.session_token=invalid",
          })
        ).status,
        401,
      );
    });
  } finally {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }

    await cleanup();
    const finalCounts = await snapshotCounts();
    assert.deepEqual(finalCounts, baselineCounts);
    await closeDatabaseConnection();
  }
});
