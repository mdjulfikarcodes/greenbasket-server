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
const TEST_PREFIX = `orderstock-${RUN_ID}`;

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
        name: `Order Stock Test ${label}`,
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

function orderBody(
  paymentMethod: "CASH_ON_DELIVERY" | "ONLINE_PAYMENT" = "CASH_ON_DELIVERY",
) {
  return {
    deliveryInfo: {
      customerName: "Order Stock Test Customer",
      contactNumber: "+880 1712-345678",
      address: "House 10, Road 5, Dhanmondi, Dhaka",
    },
    paymentMethod,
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
    description: "Temporary order stock test store",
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
  discountedPrice?: number;
  stockQuantity: number;
  unit?: string;
}): Promise<ObjectId> {
  const now = new Date();
  const _id = new ObjectId();
  await db.collection("products").insertOne({
    _id,
    productName: options.name,
    description: "Temporary order stock test product",
    imageUrl: "https://example.com/test-product.jpg",
    categoryId: options.categoryId,
    storeId: options.storeId,
    storeManagerId: options.storeManagerId,
    regularPrice: options.regularPrice,
    ...(options.discountedPrice !== undefined
      ? { discountedPrice: options.discountedPrice }
      : {}),
    unit: options.unit ?? "kg",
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

async function setProductStock(
  productId: ObjectId,
  stockQuantity: number,
): Promise<void> {
  await db
    .collection("products")
    .updateOne({ _id: productId }, { $set: { stockQuantity } });
}

async function addCartItem(
  cookie: string,
  productId: ObjectId,
  quantity: number,
): Promise<void> {
  const result = await apiRequest("POST", "/cart/items", {
    cookie,
    body: { productId: productId.toHexString(), quantity },
  });
  assert.equal(
    result.status,
    201,
    `Add cart item failed: ${result.status} ${result.text}`,
  );
}

async function removeCartItem(
  cookie: string,
  productId: ObjectId,
): Promise<void> {
  const result = await apiRequest(
    "DELETE",
    `/cart/items/${productId.toHexString()}`,
    { cookie },
  );
  assert.equal(
    result.status,
    200,
    `Remove cart item failed: ${result.status} ${result.text}`,
  );
}

async function clearCart(cookie: string): Promise<void> {
  const cart = await apiRequest("GET", "/cart", { cookie });
  assert.equal(cart.status, 200, cart.text);

  for (const item of cart.body.data.items) {
    await removeCartItem(cookie, new ObjectId(item.productId));
  }
}

async function placeOrder(
  cookie: string,
  productId: ObjectId,
  quantity: number,
): Promise<any> {
  await addCartItem(cookie, productId, quantity);
  const result = await apiRequest("POST", "/orders", {
    cookie,
    body: orderBody(),
  });
  assert.equal(
    result.status,
    201,
    `Create order failed: ${result.status} ${result.text}`,
  );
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

async function countOrdersContainingProduct(
  productId: ObjectId,
): Promise<number> {
  return db
    .collection("orders")
    .countDocuments({ "items.productId": productId });
}

async function snapshotCounts(): Promise<Record<string, number>> {
  const names = [
    "user",
    "session",
    "account",
    "verification",
    "stores",
    "categories",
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
  await db.collection("carts").deleteMany({
    customerId: { $in: createdUserIds },
  });
  await db.collection("transactions").deleteMany({
    customerId: { $in: createdUserIds },
  });
  await db.collection("products").deleteMany({
    $or: [
      { _id: { $in: createdProductIds } },
      { storeId: { $in: createdStoreIds } },
    ],
  });
  await db.collection("stores").deleteMany({ _id: { $in: createdStoreIds } });
  await db.collection("session").deleteMany({
    userId: { $in: createdUserIds },
  });
  await db.collection("account").deleteMany({
    userId: { $in: createdUserIds },
  });
  await db.collection("user").deleteMany({ _id: { $in: createdUserIds } });
  await db.collection("verification").deleteMany({
    $or: [
      { identifier: { $regex: TEST_PREFIX } },
      { value: { $regex: TEST_PREFIX } },
    ],
  });
}

test("order stock management integration", async (t) => {
  db = await connectToDatabase();
  await initializeDatabaseCollections(db);
  const baselineCounts = await snapshotCounts();

  const customer1 = await createAuthAccount("customer1", "NORMAL_USER");
  const customer2 = await createAuthAccount("customer2", "NORMAL_USER");
  const manager1 = await createAuthAccount("manager1", "STORE_MANAGER");
  const manager2 = await createAuthAccount("manager2", "STORE_MANAGER");

  const category = await db
    .collection("categories")
    .findOne<{ _id: ObjectId }>({}, { projection: { _id: 1 } });
  assert.ok(category, "At least one category is required for stock tests");

  const store1 = await seedStore(`${TEST_PREFIX}-store1`, manager1.id);
  const store2 = await seedStore(`${TEST_PREFIX}-store2`, manager2.id);

  const productA = await seedProduct({
    storeId: store1,
    storeManagerId: manager1.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-a`,
    regularPrice: 100,
    discountedPrice: 80,
    stockQuantity: 10,
  });
  const productB = await seedProduct({
    storeId: store1,
    storeManagerId: manager1.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-b`,
    regularPrice: 50,
    stockQuantity: 5,
    unit: "piece",
  });
  const productInsufficient = await seedProduct({
    storeId: store1,
    storeManagerId: manager1.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-insufficient`,
    regularPrice: 20,
    discountedPrice: 15,
    stockQuantity: 2,
    unit: "piece",
  });
  const productOtherStore = await seedProduct({
    storeId: store2,
    storeManagerId: manager2.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-store2`,
    regularPrice: 30,
    stockQuantity: 5,
    unit: "piece",
  });
  const productConcurrent = await seedProduct({
    storeId: store1,
    storeManagerId: manager1.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-concurrent`,
    regularPrice: 25,
    stockQuantity: 1,
    unit: "piece",
  });
  const productCancel = await seedProduct({
    storeId: store1,
    storeManagerId: manager1.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-cancel`,
    regularPrice: 40,
    stockQuantity: 10,
    unit: "piece",
  });
  const productShipped = await seedProduct({
    storeId: store1,
    storeManagerId: manager1.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-shipped`,
    regularPrice: 35,
    stockQuantity: 5,
    unit: "piece",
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
    await t.test("successful order creation decrements stock and clears cart", async () => {
      await addCartItem(customer1.cookie, productA, 2);
      await addCartItem(customer1.cookie, productB, 3);

      const response = await apiRequest("POST", "/orders", {
        cookie: customer1.cookie,
        body: orderBody(),
      });
      assert.equal(response.status, 201, response.text);
      createdOrderIds.push(new ObjectId(response.body.data._id));

      assert.equal(await getProductStock(productA), 8);
      assert.equal(await getProductStock(productB), 2);
      assert.deepEqual(response.body.data.items[0].productId, productA.toHexString());
      assert.equal(response.body.data.items[0].quantity, 2);
      assert.equal(response.body.data.items[1].quantity, 3);

      const cart = await apiRequest("GET", "/cart", { cookie: customer1.cookie });
      assert.equal(cart.status, 200);
      assert.deepEqual(cart.body.data.items, []);
    });

    await t.test("insufficient stock rejects the order without changing stock or cart", async () => {
      await addCartItem(customer1.cookie, productInsufficient, 2);
      await setProductStock(productInsufficient, 1);

      const response = await apiRequest("POST", "/orders", {
        cookie: customer1.cookie,
        body: orderBody(),
      });
      assert.equal(response.status, 409, response.text);
      assert.equal(response.body.status, "error");
      assert.match(response.body.message, /Insufficient stock/);

      assert.equal(await getProductStock(productInsufficient), 1);
      assert.equal(await countOrdersContainingProduct(productInsufficient), 0);
      const cart = await apiRequest("GET", "/cart", { cookie: customer1.cookie });
      assert.equal(cart.status, 200);
      assert.ok(
        cart.body.data.items.some(
          (item: any) => item.productId === productInsufficient.toHexString(),
        ),
      );
      await removeCartItem(customer1.cookie, productInsufficient);
    });

    await t.test("failed order creation leaves stock and cart unchanged", async () => {
      const beforeA = await getProductStock(productA);
      const beforeOther = await getProductStock(productOtherStore);
      const beforeOrders = await db.collection("orders").countDocuments({
        customerId: customer1.id,
      });

      await addCartItem(customer1.cookie, productA, 1);
      await addCartItem(customer1.cookie, productOtherStore, 1);
      const response = await apiRequest("POST", "/orders", {
        cookie: customer1.cookie,
        body: orderBody(),
      });
      assert.equal(response.status, 409, response.text);
      assert.match(response.body.message, /multiple stores/);

      assert.equal(await getProductStock(productA), beforeA);
      assert.equal(await getProductStock(productOtherStore), beforeOther);
      assert.equal(
        await db.collection("orders").countDocuments({
          customerId: customer1.id,
        }),
        beforeOrders,
      );
      const cart = await apiRequest("GET", "/cart", { cookie: customer1.cookie });
      assert.equal(cart.status, 200);
      assert.equal(cart.body.data.items.length, 2);
      await removeCartItem(customer1.cookie, productA);
      await removeCartItem(customer1.cookie, productOtherStore);
    });

    await t.test("concurrent orders cannot reduce stock below zero", async () => {
      await addCartItem(customer1.cookie, productConcurrent, 1);
      await addCartItem(customer2.cookie, productConcurrent, 1);

      const [result1, result2] = await Promise.all([
        apiRequest("POST", "/orders", {
          cookie: customer1.cookie,
          body: orderBody(),
        }),
        apiRequest("POST", "/orders", {
          cookie: customer2.cookie,
          body: orderBody(),
        }),
      ]);

      const results = [
        { customer: customer1, result: result1 },
        { customer: customer2, result: result2 },
      ];
      const successes = results.filter((entry) => entry.result.status === 201);
      const failures = results.filter((entry) => entry.result.status === 409);

      assert.equal(successes.length, 1, `${result1.text} | ${result2.text}`);
      assert.equal(failures.length, 1, `${result1.text} | ${result2.text}`);
      const success = successes[0]!;
      const failure = failures[0]!;
      createdOrderIds.push(new ObjectId(success.result.body.data._id));

      assert.equal(await getProductStock(productConcurrent), 0);
      assert.equal(
        await countOrdersContainingProduct(productConcurrent),
        1,
      );

      const winnerCart = await apiRequest("GET", "/cart", {
        cookie: success.customer.cookie,
      });
      assert.deepEqual(winnerCart.body.data.items, []);

      const loserCart = await apiRequest("GET", "/cart", {
        cookie: failure.customer.cookie,
      });
      assert.ok(
        loserCart.body.data.items.some(
          (item: any) => item.productId === productConcurrent.toHexString(),
        ),
      );

      await clearCart(customer1.cookie);
      await clearCart(customer2.cookie);
    });

    await t.test("store isolation and roles are preserved", async () => {
      const store2Order = await placeOrder(
        customer1.cookie,
        productOtherStore,
        1,
      );
      assert.equal(await getProductStock(productOtherStore), 4);

      const normalUserAttempt = await patchStatus(
        customer1.cookie,
        store2Order._id,
        "CANCELLED",
      );
      assert.equal(normalUserAttempt.status, 403, normalUserAttempt.text);

      const crossStoreAttempt = await patchStatus(
        manager1.cookie,
        store2Order._id,
        "CANCELLED",
      );
      assert.equal(crossStoreAttempt.status, 403, crossStoreAttempt.text);
      assert.equal(await getProductStock(productOtherStore), 4);

      const store2Cancel = await patchStatus(
        manager2.cookie,
        store2Order._id,
        "CANCELLED",
      );
      assert.equal(store2Cancel.status, 200, store2Cancel.text);
      assert.equal(await getProductStock(productOtherStore), 5);
    });

    await t.test("eligible cancellation restores stock and duplicate cancellation does not restore twice", async () => {
      const order = await placeOrder(customer1.cookie, productCancel, 3);
      assert.equal(await getProductStock(productCancel), 7);

      const confirm = await patchStatus(
        manager1.cookie,
        order._id,
        "CONFIRMED",
      );
      assert.equal(confirm.status, 200, confirm.text);
      assert.equal(await getProductStock(productCancel), 7);

      const cancel = await patchStatus(manager1.cookie, order._id, "CANCELLED");
      assert.equal(cancel.status, 200, cancel.text);
      assert.equal(cancel.body.data.orderStatus, "CANCELLED");
      assert.equal(await getProductStock(productCancel), 10);

      const duplicateCancel = await patchStatus(
        manager1.cookie,
        order._id,
        "CANCELLED",
      );
      assert.equal(duplicateCancel.status, 409, duplicateCancel.text);
      assert.equal(await getProductStock(productCancel), 10);

      const reopen = await patchStatus(manager1.cookie, order._id, "CONFIRMED");
      assert.equal(reopen.status, 409, reopen.text);
      assert.equal(await getProductStock(productCancel), 10);
    });

    await t.test("concurrent duplicate cancellation restores stock exactly once", async () => {
      const order = await placeOrder(customer1.cookie, productCancel, 2);
      assert.equal(await getProductStock(productCancel), 8);

      const [first, second] = await Promise.all([
        patchStatus(manager1.cookie, order._id, "CANCELLED"),
        patchStatus(manager1.cookie, order._id, "CANCELLED"),
      ]);
      const statuses = [first.status, second.status].sort();
      assert.deepEqual(statuses, [200, 409]);
      assert.equal(await getProductStock(productCancel), 10);
      const storedOrder = await db
        .collection("orders")
        .findOne<{ orderStatus: string }>({ _id: new ObjectId(order._id) });
      assert.equal(storedOrder?.orderStatus, "CANCELLED");
    });

    await t.test("shipped orders cannot be cancelled and do not restore stock", async () => {
      const order = await placeOrder(customer1.cookie, productShipped, 2);
      assert.equal(await getProductStock(productShipped), 3);

      for (const status of ["CONFIRMED", "PROCESSING", "SHIPPED"]) {
        const update = await patchStatus(manager1.cookie, order._id, status);
        assert.equal(update.status, 200, update.text);
      }

      const cancel = await patchStatus(
        manager1.cookie,
        order._id,
        "CANCELLED",
      );
      assert.equal(cancel.status, 409, cancel.text);
      assert.equal(await getProductStock(productShipped), 3);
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
