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
import { generateTransactionId } from "../src/controllers/payment.controller.js";
import { initializeDatabaseCollections } from "../src/models/index.js";

const RUN_ID = `${Date.now()}`;
const PASSWORD = "TestPass123";
const TEST_PREFIX = `payments-${RUN_ID}`;
const MOCK_GATEWAY_URL = `${env.sslCommerz.baseUrl}/gwprocess/v4/checkout/test-session`;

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

interface MockSslCommerzCall {
  url: string;
  method: string;
  headers: Headers;
  form: URLSearchParams;
}

type MockHandler = (call: MockSslCommerzCall) => Response | Promise<Response>;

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
        name: `Payment Test ${label}`,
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

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function installSslCommerzFetchMock(
  getHandler: () => MockHandler,
  calls: MockSslCommerzCall[],
): () => void {
  const realFetch = globalThis.fetch;

  const mockedFetch: typeof fetch = async (input, init) => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const parsed = new URL(rawUrl);

    if (
      parsed.hostname === "sslcommerz.com" ||
      parsed.hostname.endsWith(".sslcommerz.com")
    ) {
      const form = new URLSearchParams(
        typeof init?.body === "string" ? init.body : "",
      );
      const call: MockSslCommerzCall = {
        url: rawUrl,
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        form,
      };
      calls.push(call);
      return await getHandler()(call);
    }

    return realFetch(input, init);
  };

  globalThis.fetch = mockedFetch;

  return () => {
    globalThis.fetch = realFetch;
  };
}

async function waitFor(
  promise: Promise<void>,
  timeoutMs = 5_000,
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;

  try {
    await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Timed out waiting for mock SSLCommerz call.")),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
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
    description: "Temporary payment test store",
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
    description: "Temporary payment test product",
    imageUrl: "https://example.com/test-product.jpg",
    categoryId: options.categoryId,
    storeId: options.storeId,
    storeManagerId: options.storeManagerId,
    regularPrice: options.regularPrice,
    unit: "kg",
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

async function seedOrder(options: {
  customerId: ObjectId;
  storeId: ObjectId;
  storeManagerId: ObjectId;
  productId: ObjectId;
  paymentMethod?: "CASH_ON_DELIVERY" | "ONLINE_PAYMENT";
  paymentStatus?: "PENDING" | "PAID" | "FAILED" | "REFUNDED";
  orderStatus?:
    | "PENDING"
    | "CONFIRMED"
    | "PROCESSING"
    | "SHIPPED"
    | "DELIVERED"
    | "CANCELLED";
  totalPayable?: number;
}): Promise<ObjectId> {
  const now = new Date();
  const _id = new ObjectId();
  await db.collection("orders").insertOne({
    _id,
    orderNumber: `${TEST_PREFIX}-ORD-${_id.toHexString().toUpperCase()}`,
    customerId: options.customerId,
    storeId: options.storeId,
    storeManagerId: options.storeManagerId,
    items: [
      {
        productId: options.productId,
        name: `${TEST_PREFIX}-product-a`,
        imageUrl: "https://example.com/test-product.jpg",
        price: 100,
        unit: "kg",
        quantity: 2,
      },
    ],
    subtotal: 200,
    discount: 0,
    deliveryCharge: 0,
    totalPayable: options.totalPayable ?? 200,
    deliveryInfo: {
      customerName: "Payment Test Customer",
      contactNumber: "+880 1712-345678",
      address: "House 10, Road 5, Dhanmondi, Dhaka",
    },
    paymentMethod: options.paymentMethod ?? "ONLINE_PAYMENT",
    paymentStatus: options.paymentStatus ?? "PENDING",
    orderStatus: options.orderStatus ?? "PENDING",
    createdAt: now,
    updatedAt: now,
  });
  createdOrderIds.push(_id);
  return _id;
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

async function clearCart(cookie: string): Promise<void> {
  const cart = await apiRequest("GET", "/cart", { cookie });
  assert.equal(cart.status, 200, cart.text);

  for (const item of cart.body.data.items) {
    const result = await apiRequest(
      "DELETE",
      `/cart/items/${item.productId}`,
      { cookie },
    );
    assert.equal(result.status, 200, result.text);
  }
}

async function countPendingTransactionsForOrder(
  orderId: ObjectId,
): Promise<number> {
  return db.collection("transactions").countDocuments({
    orderId,
    paymentStatus: "PENDING",
  });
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

  await db.collection("transactions").deleteMany({
    $or: [
      { customerId: { $in: createdUserIds } },
      ...(createdOrderIds.length > 0
        ? [{ orderId: { $in: createdOrderIds } }]
        : []),
    ],
  });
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

test("transaction ID generation format, length, and uniqueness", () => {
  const now = new Date("2026-12-22T10:00:00.000Z");
  const ids = new Set<string>();

  for (let index = 0; index < 1_000; index += 1) {
    const transactionId = generateTransactionId(now);
    assert.ok(transactionId.length <= 30);
    assert.match(transactionId, /^GB-TXN-20261222-[0-9A-F]{12}$/);
    ids.add(transactionId);
  }

  assert.equal(ids.size, 1_000);
});

test("payment initialization API", async (t) => {
  db = await connectToDatabase();
  await initializeDatabaseCollections(db);
  const baselineCounts = await snapshotCounts();

  const calls: MockSslCommerzCall[] = [];
  let mockHandler: MockHandler = () => {
    throw new Error("No SSLCommerz mock handler configured.");
  };
  const restoreFetch = installSslCommerzFetchMock(() => mockHandler, calls);

  try {
    const customer = await createAuthAccount("customer", "NORMAL_USER");
    const otherCustomer = await createAuthAccount("other", "NORMAL_USER");
    const manager = await createAuthAccount("manager", "STORE_MANAGER");

    const category = await db
      .collection("categories")
      .findOne<{ _id: ObjectId }>({}, { projection: { _id: 1 } });
    assert.ok(category, "At least one category is required for payment tests");

    const storeId = await seedStore(`${TEST_PREFIX}-store`, manager.id);
    const productId = await seedProduct({
      storeId,
      storeManagerId: manager.id,
      categoryId: category._id,
      name: `${TEST_PREFIX}-product-a`,
      regularPrice: 100,
      stockQuantity: 10,
    });
    const codProductId = await seedProduct({
      storeId,
      storeManagerId: manager.id,
      categoryId: category._id,
      name: `${TEST_PREFIX}-product-cod`,
      regularPrice: 50,
      stockQuantity: 3,
    });

    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
      server.once("listening", () => resolve());
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address === "object");
    apiBase = `http://127.0.0.1:${address.port}/api`;

    await t.test(
      "rejects unauthenticated and non-customer requests",
      async () => {
        const unauthorized = await apiRequest("POST", "/payments/init", {
          body: { orderId: new ObjectId().toHexString() },
        });
        assert.equal(unauthorized.status, 401, unauthorized.text);
        assert.equal(unauthorized.body.message, "Authentication is required.");

        const forbidden = await apiRequest("POST", "/payments/init", {
          cookie: manager.cookie,
          body: { orderId: new ObjectId().toHexString() },
        });
        assert.equal(forbidden.status, 403, forbidden.text);
        assert.equal(
          forbidden.body.message,
          "Insufficient permissions for this operation.",
        );
        assert.equal(calls.length, 0);
      },
    );

    await t.test(
      "rejects foreign orders and unexpected client-supplied fields",
      async () => {
        const orderId = await seedOrder({
          customerId: customer.id,
          storeId,
          storeManagerId: manager.id,
          productId,
        });

        const foreign = await apiRequest("POST", "/payments/init", {
          cookie: otherCustomer.cookie,
          body: { orderId: orderId.toHexString() },
        });
        assert.equal(foreign.status, 404, foreign.text);
        assert.equal(foreign.body.message, "Order not found.");

        const withAmount = await apiRequest("POST", "/payments/init", {
          cookie: customer.cookie,
          body: { orderId: orderId.toHexString(), amount: 1 },
        });
        assert.equal(withAmount.status, 400, withAmount.text);
        assert.match(withAmount.body.message, /Unexpected field/);

        const withStatus = await apiRequest("POST", "/payments/init", {
          cookie: customer.cookie,
          body: {
            orderId: orderId.toHexString(),
            paymentStatus: "PAID",
          },
        });
        assert.equal(withStatus.status, 400, withStatus.text);

        const missingOrderId = await apiRequest("POST", "/payments/init", {
          cookie: customer.cookie,
          body: {},
        });
        assert.equal(missingOrderId.status, 400, missingOrderId.text);

        const queryParameter = await apiRequest(
          "POST",
          `/payments/init?amount=1`,
          {
            cookie: customer.cookie,
            body: { orderId: orderId.toHexString() },
          },
        );
        assert.equal(queryParameter.status, 400, queryParameter.text);

        assert.equal(
          await db.collection("transactions").countDocuments({ orderId }),
          0,
        );
        assert.equal(calls.length, 0);
      },
    );

    await t.test(
      "rejects COD, ineligible statuses, and invalid amounts",
      async () => {
        const codOrderId = await seedOrder({
          customerId: customer.id,
          storeId,
          storeManagerId: manager.id,
          productId,
          paymentMethod: "CASH_ON_DELIVERY",
        });
        const paidOrderId = await seedOrder({
          customerId: customer.id,
          storeId,
          storeManagerId: manager.id,
          productId,
          paymentStatus: "PAID",
        });
        const confirmedOrderId = await seedOrder({
          customerId: customer.id,
          storeId,
          storeManagerId: manager.id,
          productId,
          orderStatus: "CONFIRMED",
        });
        const lowAmountOrderId = await seedOrder({
          customerId: customer.id,
          storeId,
          storeManagerId: manager.id,
          productId,
          totalPayable: 9.99,
        });
        const highAmountOrderId = await seedOrder({
          customerId: customer.id,
          storeId,
          storeManagerId: manager.id,
          productId,
          totalPayable: 500_001,
        });

        const cases: Array<{
          label: string;
          orderId: ObjectId;
          expectedMessage: string;
        }> = [
          {
            label: "COD order",
            orderId: codOrderId,
            expectedMessage:
              "This order is not eligible for online payment initialization.",
          },
          {
            label: "already paid order",
            orderId: paidOrderId,
            expectedMessage: "Order payment is not in a payable state.",
          },
          {
            label: "non-pending order",
            orderId: confirmedOrderId,
            expectedMessage:
              "Order status is not eligible for payment initialization.",
          },
          {
            label: "below minimum amount",
            orderId: lowAmountOrderId,
            expectedMessage:
              "Order amount is outside the supported SSLCommerz limits.",
          },
          {
            label: "above maximum amount",
            orderId: highAmountOrderId,
            expectedMessage:
              "Order amount is outside the supported SSLCommerz limits.",
          },
        ];

        for (const testCase of cases) {
          const response = await apiRequest("POST", "/payments/init", {
            cookie: customer.cookie,
            body: { orderId: testCase.orderId.toHexString() },
          });
          assert.equal(
            response.status,
            409,
            `${testCase.label}: ${response.status} ${response.text}`,
          );
          assert.equal(
            response.body.message,
            testCase.expectedMessage,
            testCase.label,
          );
        }

        for (const orderId of [
          codOrderId,
          paidOrderId,
          confirmedOrderId,
          lowAmountOrderId,
          highAmountOrderId,
        ]) {
          assert.equal(
            await db.collection("transactions").countDocuments({ orderId }),
            0,
          );
        }
        assert.equal(calls.length, 0);
      },
    );

    let successOrderId = "";
    let successTransactionId = "";

    await t.test(
      "initializes an eligible online payment, persists pending transaction, and is idempotent",
      async () => {
        await addCartItem(customer.cookie, productId, 2);

        const orderResponse = await apiRequest("POST", "/orders", {
          cookie: customer.cookie,
          body: {
            deliveryInfo: {
              customerName: "Payment Test Customer",
              contactNumber: "+880 1712-345678",
              address: "House 10, Road 5, Dhanmondi, Dhaka",
            },
            paymentMethod: "ONLINE_PAYMENT",
          },
        });
        assert.equal(orderResponse.status, 201, orderResponse.text);
        const order = orderResponse.body.data;
        successOrderId = order._id;
        createdOrderIds.push(new ObjectId(order._id));
        assert.equal(order.orderNumber.startsWith("GB-"), true);
        assert.equal(order.totalPayable, 200);
        assert.equal(await getProductStock(productId), 8);

        const cartAfterOrder = await apiRequest("GET", "/cart", {
          cookie: customer.cookie,
        });
        assert.equal(cartAfterOrder.status, 200, cartAfterOrder.text);
        assert.equal(cartAfterOrder.body.data.items.length, 1);
        assert.equal(cartAfterOrder.body.data.items[0].quantity, 2);

        calls.length = 0;
        mockHandler = async (call) => {
          const tranId = call.form.get("tran_id");
          assert.ok(tranId, "Expected tran_id in SSLCommerz form");
          const persisted = await db
            .collection("transactions")
            .findOne({ transactionId: tranId, paymentStatus: "PENDING" });
          assert.ok(
            persisted,
            "Transaction must be persisted before the Session API call",
          );
          return jsonResponse({
            status: "SUCCESS",
            sessionkey: "mock-session-key",
            GatewayPageURL: MOCK_GATEWAY_URL,
          });
        };

        const response = await apiRequest("POST", "/payments/init", {
          cookie: customer.cookie,
          body: { orderId: order._id },
        });
        assert.equal(response.status, 201, response.text);
        assert.equal(response.body.status, "success");
        assert.equal(
          response.body.message,
          "Payment initialized successfully.",
        );

        const data = response.body.data;
        successTransactionId = data.transactionId;
        assert.deepEqual(
          Object.keys(data).sort(),
          [
            "amount",
            "currency",
            "gatewayPageURL",
            "orderId",
            "orderNumber",
            "paymentStatus",
            "transactionId",
          ].sort(),
        );
        assert.ok(data.transactionId.length <= 30);
        assert.match(data.transactionId, /^GB-TXN-\d{8}-[0-9A-F]{12}$/);
        assert.equal(data.orderId, order._id);
        assert.equal(data.orderNumber, order.orderNumber);
        assert.equal(data.amount, 200);
        assert.equal(data.currency, "BDT");
        assert.equal(data.paymentStatus, "PENDING");
        assert.equal(data.gatewayPageURL, MOCK_GATEWAY_URL);
        assert.ok(!response.text.includes(env.sslCommerz.storeId));
        assert.ok(!response.text.includes(env.sslCommerz.storePass));

        assert.equal(calls.length, 1);
        const call = calls[0]!;
        assert.equal(call.url, env.sslCommerz.endpoints.initUrl);
        assert.equal(call.method, "POST");
        assert.equal(call.form.get("tran_id"), data.transactionId);
        assert.equal(call.form.get("total_amount"), "200.00");
        assert.equal(call.form.get("currency"), "BDT");
        assert.equal(
          call.form.get("success_url"),
          `${env.serverUrl}/api/payments/success`,
        );
        assert.equal(
          call.form.get("fail_url"),
          `${env.serverUrl}/api/payments/fail`,
        );
        assert.equal(
          call.form.get("cancel_url"),
          `${env.serverUrl}/api/payments/cancel`,
        );
        assert.equal(
          call.form.get("ipn_url"),
          `${env.serverUrl}/api/payments/ipn`,
        );
        assert.equal(call.form.get("product_category"), "Grocery");
        assert.equal(call.form.get("product_profile"), "general");
        assert.equal(call.form.get("cus_name"), "Payment Test Customer");
        assert.equal(call.form.get("cus_email"), customer.email);
        assert.equal(call.form.get("cus_phone"), "+880 1712-345678");
        assert.equal(
          call.form.get("cus_add1"),
          "House 10, Road 5, Dhanmondi, Dhaka",
        );
        assert.equal(call.form.get("cus_country"), "Bangladesh");
        assert.equal(call.form.get("value_a"), order._id);
        assert.ok(
          (call.form.get("product_name") ?? "").includes(
            `${TEST_PREFIX}-product-a`,
          ),
        );
        assert.ok((call.form.get("store_id") ?? "").length > 0);
        assert.ok((call.form.get("store_passwd") ?? "").length > 0);

        const storedTransaction = await db
          .collection("transactions")
          .findOne<Record<string, any>>({
            transactionId: data.transactionId,
          });
        assert.ok(storedTransaction);
        assert.equal(
          storedTransaction.orderId.toHexString(),
          order._id,
        );
        assert.equal(
          storedTransaction.customerId.toHexString(),
          customer.id.toHexString(),
        );
        assert.equal(storedTransaction.amount, 200);
        assert.equal(storedTransaction.paymentMethod, "ONLINE_PAYMENT");
        assert.equal(storedTransaction.paymentStatus, "PENDING");
        assert.equal(storedTransaction.gatewayPageUrl, MOCK_GATEWAY_URL);
        assert.equal(
          storedTransaction.gatewaySessionKey,
          "mock-session-key",
        );
        assert.ok(storedTransaction.transactionTime instanceof Date);

        const storedOrder = await db
          .collection("orders")
          .findOne<Record<string, any>>({
            _id: new ObjectId(order._id),
          });
        assert.ok(storedOrder);
        assert.equal(storedOrder.paymentStatus, "PENDING");
        assert.equal(storedOrder.orderStatus, "PENDING");

        assert.equal(await getProductStock(productId), 8);
        const cartAfterInit = await apiRequest("GET", "/cart", {
          cookie: customer.cookie,
        });
        assert.equal(cartAfterInit.status, 200, cartAfterInit.text);
        assert.equal(cartAfterInit.body.data.items.length, 1);
        assert.equal(cartAfterInit.body.data.items[0].quantity, 2);

        const duplicate = await apiRequest("POST", "/payments/init", {
          cookie: customer.cookie,
          body: { orderId: order._id },
        });
        assert.equal(duplicate.status, 200, duplicate.text);
        assert.equal(
          duplicate.body.message,
          "Payment initialization already completed for the pending attempt.",
        );
        assert.equal(duplicate.body.data.transactionId, data.transactionId);
        assert.equal(duplicate.body.data.gatewayPageURL, MOCK_GATEWAY_URL);
        assert.equal(duplicate.body.data.paymentStatus, "PENDING");
        assert.equal(calls.length, 1);
        assert.equal(
          await countPendingTransactionsForOrder(new ObjectId(order._id)),
          1,
        );
        assert.equal(await getProductStock(productId), 8);
      },
    );

    await t.test(
      "prevents a concurrent duplicate initialization request",
      async () => {
        const orderId = await seedOrder({
          customerId: customer.id,
          storeId,
          storeManagerId: manager.id,
          productId,
        });

        calls.length = 0;
        let releaseProvider!: () => void;
        const providerGate = new Promise<void>((resolve) => {
          releaseProvider = resolve;
        });
        let markProviderStarted!: () => void;
        const providerStarted = new Promise<void>((resolve) => {
          markProviderStarted = resolve;
        });

        mockHandler = async () => {
          markProviderStarted();
          await providerGate;
          return jsonResponse({
            status: "SUCCESS",
            sessionkey: "concurrent-session-key",
            GatewayPageURL: MOCK_GATEWAY_URL,
          });
        };

        const firstRequest = apiRequest("POST", "/payments/init", {
          cookie: customer.cookie,
          body: { orderId: orderId.toHexString() },
        });

        await waitFor(providerStarted);

        const duplicateRequest = await apiRequest("POST", "/payments/init", {
          cookie: customer.cookie,
          body: { orderId: orderId.toHexString() },
        });
        assert.equal(duplicateRequest.status, 409, duplicateRequest.text);
        assert.equal(
          duplicateRequest.body.message,
          "Payment initialization is already in progress for this order.",
        );
        assert.equal(calls.length, 1);

        releaseProvider();
        const firstResponse = await firstRequest;
        assert.equal(firstResponse.status, 201, firstResponse.text);
        assert.equal(calls.length, 1);
        assert.equal(await countPendingTransactionsForOrder(orderId), 1);
        assert.equal(
          await db.collection("transactions").countDocuments({ orderId }),
          1,
        );
      },
    );

    await t.test(
      "records provider failures safely and allows fresh retry attempts",
      async () => {
        const orderId = await seedOrder({
          customerId: customer.id,
          storeId,
          storeManagerId: manager.id,
          productId,
        });

        calls.length = 0;
        const seenTransactionIds = new Set<string>();
        const loggedWarnings: string[] = [];
        const originalWarn = console.warn;
        console.warn = (...args: unknown[]) => {
          loggedWarnings.push(args.map(String).join(" "));
        };

        const getNewTransaction = async (): Promise<Record<string, any>> => {
          const transactions = await db
            .collection("transactions")
            .find<Record<string, any>>({ orderId })
            .toArray();
          const newTransaction = transactions.find(
            (transaction) =>
              !seenTransactionIds.has(transaction.transactionId),
          );
          assert.ok(newTransaction, "Expected a new transaction attempt");
          seenTransactionIds.add(newTransaction.transactionId);
          return newTransaction;
        };

        try {
          mockHandler = () => {
            throw new TypeError("mock SSLCommerz network failure");
          };
          const networkFailure = await apiRequest("POST", "/payments/init", {
            cookie: customer.cookie,
            body: { orderId: orderId.toHexString() },
          });
          assert.equal(networkFailure.status, 502, networkFailure.text);
          assert.equal(
            networkFailure.body.message,
            "Payment initialization failed. Please try again.",
          );
          assert.ok(
            !networkFailure.text.includes("mock SSLCommerz network failure"),
          );
          const networkFailureTransaction = await getNewTransaction();
          assert.equal(networkFailureTransaction.paymentStatus, "FAILED");
          assert.equal(networkFailureTransaction.failureReason, "NETWORK_ERROR");
          assert.equal(networkFailureTransaction.gatewayPageUrl, undefined);
          assert.equal(
            calls[calls.length - 1]?.form.get("tran_id"),
            networkFailureTransaction.transactionId,
          );

          mockHandler = () => jsonResponse({ status: "SUCCESS" });
          const missingGateway = await apiRequest("POST", "/payments/init", {
            cookie: customer.cookie,
            body: { orderId: orderId.toHexString() },
          });
          assert.equal(missingGateway.status, 502, missingGateway.text);
          assert.equal(
            missingGateway.body.message,
            "Payment initialization failed. Please try again.",
          );
          const missingGatewayTransaction = await getNewTransaction();
          assert.notEqual(
            missingGatewayTransaction.transactionId,
            networkFailureTransaction.transactionId,
          );
          assert.equal(missingGatewayTransaction.paymentStatus, "FAILED");
          assert.equal(
            missingGatewayTransaction.failureReason,
            "MISSING_GATEWAY_URL",
          );
          assert.equal(
            calls[calls.length - 1]?.form.get("tran_id"),
            missingGatewayTransaction.transactionId,
          );

          mockHandler = () =>
            new Response("not-json", {
              status: 200,
              headers: { "Content-Type": "text/plain" },
            });
          const malformedResponse = await apiRequest("POST", "/payments/init", {
            cookie: customer.cookie,
            body: { orderId: orderId.toHexString() },
          });
          assert.equal(malformedResponse.status, 502, malformedResponse.text);
          assert.equal(
            malformedResponse.body.message,
            "Payment initialization failed. Please try again.",
          );
          const malformedTransaction = await getNewTransaction();
          assert.notEqual(
            malformedTransaction.transactionId,
            missingGatewayTransaction.transactionId,
          );
          assert.equal(malformedTransaction.paymentStatus, "FAILED");
          assert.equal(
            malformedTransaction.failureReason,
            "INVALID_RESPONSE",
          );

          mockHandler = () =>
            jsonResponse({
              status: "SUCCESS",
              GatewayPageURL: MOCK_GATEWAY_URL,
            });
          const retrySuccess = await apiRequest("POST", "/payments/init", {
            cookie: customer.cookie,
            body: { orderId: orderId.toHexString() },
          });
          assert.equal(retrySuccess.status, 201, retrySuccess.text);
          const successfulTransaction = await getNewTransaction();
          assert.equal(successfulTransaction.paymentStatus, "PENDING");
          assert.equal(successfulTransaction.gatewayPageUrl, MOCK_GATEWAY_URL);
          assert.equal(
            retrySuccess.body.data.transactionId,
            successfulTransaction.transactionId,
          );
          assert.equal(seenTransactionIds.size, 4);
          assert.equal(calls.length, 4);
          assert.equal(
            await countPendingTransactionsForOrder(orderId),
            1,
          );

          const storedOrder = await db
            .collection("orders")
            .findOne<Record<string, any>>({ _id: orderId });
          assert.ok(storedOrder);
          assert.equal(storedOrder.paymentStatus, "PENDING");
          assert.equal(storedOrder.orderStatus, "PENDING");

          const renderedLogs = loggedWarnings.join("\n");
          assert.ok(
            !renderedLogs.includes(env.sslCommerz.storeId),
            "Logs must not include the store ID.",
          );
          assert.ok(
            !renderedLogs.includes(env.sslCommerz.storePass),
            "Logs must not include the store password.",
          );
          assert.ok(
            !renderedLogs.includes("mock SSLCommerz network failure"),
            "Logs must not include raw provider/network errors.",
          );
          assert.ok(renderedLogs.includes("NETWORK_ERROR"));
          assert.ok(renderedLogs.includes("MISSING_GATEWAY_URL"));
          assert.ok(renderedLogs.includes("INVALID_RESPONSE"));
        } finally {
          console.warn = originalWarn;
        }
      },
    );

    await t.test(
      "keeps COD checkout clearing the cart and does not deduct stock again during initialization",
      async () => {
        await clearCart(customer.cookie);
        await addCartItem(customer.cookie, codProductId, 1);
        const stockBefore = await getProductStock(codProductId);

        const orderResponse = await apiRequest("POST", "/orders", {
          cookie: customer.cookie,
          body: {
            deliveryInfo: {
              customerName: "Payment Test Customer",
              contactNumber: "+880 1712-345678",
              address: "House 10, Road 5, Dhanmondi, Dhaka",
            },
            paymentMethod: "CASH_ON_DELIVERY",
          },
        });
        assert.equal(orderResponse.status, 201, orderResponse.text);
        const order = orderResponse.body.data;
        createdOrderIds.push(new ObjectId(order._id));

        assert.equal(order.paymentMethod, "CASH_ON_DELIVERY");
        assert.equal(order.paymentStatus, "PENDING");
        assert.equal(order.orderStatus, "PENDING");
        assert.equal(await getProductStock(codProductId), stockBefore - 1);

        const cartAfterOrder = await apiRequest("GET", "/cart", {
          cookie: customer.cookie,
        });
        assert.equal(cartAfterOrder.status, 200, cartAfterOrder.text);
        assert.deepEqual(cartAfterOrder.body.data.items, []);
        assert.equal(cartAfterOrder.body.data.totalQuantity, 0);

        const callsBefore = calls.length;
        const initResponse = await apiRequest("POST", "/payments/init", {
          cookie: customer.cookie,
          body: { orderId: order._id },
        });
        assert.equal(initResponse.status, 409, initResponse.text);
        assert.equal(calls.length, callsBefore);
        assert.equal(
          await db.collection("transactions").countDocuments({
            orderId: new ObjectId(order._id),
          }),
          0,
        );
        assert.equal(await getProductStock(codProductId), stockBefore - 1);
      },
    );

    assert.ok(successOrderId.length > 0);
    assert.ok(successTransactionId.length > 0);
  } finally {
    restoreFetch();

    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }

    try {
      await cleanup();
      const finalCounts = await snapshotCounts();
      assert.deepEqual(finalCounts, baselineCounts);
    } finally {
      await closeDatabaseConnection();
    }
  }
});
