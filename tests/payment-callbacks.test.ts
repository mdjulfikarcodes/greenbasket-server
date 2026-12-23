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
const TEST_PREFIX = `paymentcallbacks-${RUN_ID}`;

let db: Db;
let server: Server;
let apiBase = "";

const createdStoreIds: ObjectId[] = [];
const createdProductIds: ObjectId[] = [];
const createdOrderIds: ObjectId[] = [];
const createdTransactionInternalIds: ObjectId[] = [];
const createdCartCustomerIds: ObjectId[] = [];
const usedTransactionIds = new Set<string>();

const PAYMENT_RESULT_PATHS = {
  success: "/dashboard/customer/payment/success",
  failed: "/dashboard/customer/payment/failed",
  cancelled: "/dashboard/customer/payment/cancelled",
  pending: "/dashboard/customer/payment/pending",
} as const;

type BrowserPaymentResult = keyof typeof PAYMENT_RESULT_PATHS;

interface ApiResult {
  status: number;
  body: any;
  text: string;
  location: string | null;
}

interface MockSslCommerzCall {
  url: string;
  method: string;
  headers: Headers;
  query: URLSearchParams;
}

type MockHandler = (call: MockSslCommerzCall) => Response | Promise<Response>;

interface ScenarioOrderItem {
  productId: ObjectId;
  quantity: number;
  unitPrice: number;
  currentStock: number;
}

interface PaymentScenario {
  customerId: ObjectId;
  storeId: ObjectId;
  storeManagerId: ObjectId;
  items: ScenarioOrderItem[];
  orderId: ObjectId;
  transactionId: string;
  transactionInternalId: ObjectId;
  totalPayable: number;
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
      const call: MockSslCommerzCall = {
        url: rawUrl,
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        query: parsed.searchParams,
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

async function postForm(
  path: string,
  fields: Record<string, string> | URLSearchParams,
): Promise<ApiResult> {
  const body =
    fields instanceof URLSearchParams
      ? fields.toString()
      : new URLSearchParams(fields).toString();
  const response = await fetch(`${apiBase}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    redirect: "manual",
  });
  const text = await response.text();
  const location = response.headers.get("location");
  let parsed: any = null;

  try {
    parsed = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  return { status: response.status, body: parsed, text, location };
}

function assertBrowserRedirect(
  response: ApiResult,
  result: BrowserPaymentResult,
  transactionId: string,
): void {
  assert.equal(response.status, 303, response.text);
  assert.ok(response.location, "Expected a Location header.");
  const actual = new URL(response.location);
  const expectedBase = new URL(env.clientUrl);
  const expectedBasePath = expectedBase.pathname.replace(/\/+$/, "");

  assert.equal(actual.origin, expectedBase.origin);
  assert.equal(actual.pathname, `${expectedBasePath}${PAYMENT_RESULT_PATHS[result]}`);
  assert.deepEqual(
    [...actual.searchParams.entries()],
    [["transactionId", transactionId]],
  );
  assert.equal(actual.hash, "");
  assertNoSecretsInText(`${response.location}\n${response.text}`);
}

function assertNoRedirect(response: ApiResult): void {
  assert.equal(
    response.location,
    null,
    "Expected a JSON response without a redirect Location header.",
  );
}

function assertNoSecretsInText(
  text: string,
  extraSensitiveValues: readonly string[] = [],
): void {
  assert.ok(
    !text.includes(env.sslCommerz.storeId),
    "Response/log must not include the store ID.",
  );
  assert.ok(
    !text.includes(env.sslCommerz.storePass),
    "Response/log must not include the store password.",
  );

  for (const value of extraSensitiveValues) {
    assert.ok(
      !text.includes(value),
      "Response/log must not include raw provider details.",
    );
  }
}

async function seedStore(): Promise<ObjectId> {
  const now = new Date();
  const _id = new ObjectId();
  await db.collection("stores").insertOne({
    _id,
    storeName: `${TEST_PREFIX}-store`,
    description: "Temporary payment callback test store",
    address: "Test Address, Dhaka",
    contactNumber: "+8801712345678",
    email: `${TEST_PREFIX}-${_id.toHexString()}@example.com`,
    storeManagerId: new ObjectId(),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });
  createdStoreIds.push(_id);
  return _id;
}

async function seedCart(
  customerId: ObjectId,
  items: Array<{ productId: ObjectId; quantity: number }>,
): Promise<void> {
  const now = new Date();
  await db.collection("carts").insertOne({
    _id: new ObjectId(),
    customerId,
    items,
    createdAt: now,
    updatedAt: now,
  });
  createdCartCustomerIds.push(customerId);
}

async function createScenario(
  options: {
    storeId?: ObjectId;
    items?: Array<{
      quantity: number;
      unitPrice?: number;
      currentStock: number;
    }>;
    cartQuantityOffset?: number;
    cartExtraItems?: Array<{ productId?: ObjectId; quantity: number }>;
    orderStatus?:
      | "PENDING"
      | "CONFIRMED"
      | "PROCESSING"
      | "SHIPPED"
      | "DELIVERED"
      | "CANCELLED";
    orderPaymentStatus?: "PENDING" | "PAID" | "FAILED" | "REFUNDED";
    transactionPaymentStatus?: "PENDING" | "PAID" | "FAILED" | "REFUNDED";
  } = {},
): Promise<PaymentScenario> {
  const storeId = options.storeId ?? (await seedStore());
  const storeManagerId = new ObjectId();
  const customerId = new ObjectId();
  const itemInputs = options.items ?? [
    { quantity: 2, unitPrice: 100, currentStock: 8 },
  ];
  const now = new Date();
  const items: ScenarioOrderItem[] = [];

  for (const [index, itemInput] of itemInputs.entries()) {
    const unitPrice = itemInput.unitPrice ?? 100;
    const productId = new ObjectId();
    await db.collection("products").insertOne({
      _id: productId,
      productName: `${TEST_PREFIX}-product-${index}`,
      description: "Temporary payment callback test product",
      imageUrl: "https://example.com/test-product.jpg",
      categoryId: new ObjectId(),
      storeId,
      storeManagerId,
      regularPrice: unitPrice,
      unit: "kg",
      stockQuantity: itemInput.currentStock,
      createdAt: now,
      updatedAt: now,
    });
    createdProductIds.push(productId);
    items.push({
      productId,
      quantity: itemInput.quantity,
      unitPrice,
      currentStock: itemInput.currentStock,
    });
  }

  const totalPayable = items.reduce(
    (total, item) => total + item.unitPrice * item.quantity,
    0,
  );
  const orderId = new ObjectId();
  const orderItems = items.map((item, index) => ({
    productId: item.productId,
    name: `${TEST_PREFIX}-product-${index}`,
    imageUrl: "https://example.com/test-product.jpg",
    price: item.unitPrice,
    unit: "kg",
    quantity: item.quantity,
  }));

  await db.collection("orders").insertOne({
    _id: orderId,
    orderNumber: `${TEST_PREFIX}-ORD-${orderId.toHexString().toUpperCase()}`,
    customerId,
    storeId,
    storeManagerId,
    items: orderItems,
    subtotal: totalPayable,
    discount: 0,
    deliveryCharge: 0,
    totalPayable,
    deliveryInfo: {
      customerName: "Callback Test Customer",
      contactNumber: "+8801712345678",
      address: "House 10, Road 5, Dhanmondi, Dhaka",
    },
    paymentMethod: "ONLINE_PAYMENT",
    paymentStatus: options.orderPaymentStatus ?? "PENDING",
    orderStatus: options.orderStatus ?? "PENDING",
    createdAt: now,
    updatedAt: now,
  });
  createdOrderIds.push(orderId);

  const cartItems = items.map((item) => ({
    productId: item.productId,
    quantity: item.quantity + (options.cartQuantityOffset ?? 0),
  }));

  for (const extraItem of options.cartExtraItems ?? []) {
    cartItems.push({
      productId: extraItem.productId ?? new ObjectId(),
      quantity: extraItem.quantity,
    });
  }

  await seedCart(customerId, cartItems);

  let transactionId = generateTransactionId(now);
  while (usedTransactionIds.has(transactionId)) {
    transactionId = generateTransactionId(new Date());
  }
  usedTransactionIds.add(transactionId);

  const transactionInternalId = new ObjectId();
  await db.collection("transactions").insertOne({
    _id: transactionInternalId,
    transactionId,
    orderId,
    customerId,
    amount: totalPayable,
    paymentMethod: "ONLINE_PAYMENT",
    paymentStatus: options.transactionPaymentStatus ?? "PENDING",
    transactionTime: now,
    gatewayPageUrl: `${env.sslCommerz.baseUrl}/gwprocess/v4/checkout/test-session`,
    gatewaySessionKey: "mock-session-key",
    createdAt: now,
    updatedAt: now,
  });
  createdTransactionInternalIds.push(transactionInternalId);

  return {
    customerId,
    storeId,
    storeManagerId,
    items,
    orderId,
    transactionId,
    transactionInternalId,
    totalPayable,
  };
}

async function getTransaction(transactionInternalId: ObjectId) {
  return db.collection("transactions").findOne<Record<string, any>>({
    _id: transactionInternalId,
  });
}

async function getOrder(orderId: ObjectId) {
  return db.collection("orders").findOne<Record<string, any>>({
    _id: orderId,
  });
}

async function getProductStock(productId: ObjectId): Promise<number> {
  const product = await db
    .collection("products")
    .findOne<{ stockQuantity: number }>(
      { _id: productId },
      { projection: { stockQuantity: 1 } },
    );
  assert.ok(product, "Expected product to exist.");
  return product.stockQuantity;
}

async function getCartItems(customerId: ObjectId) {
  const cart = await db
    .collection("carts")
    .findOne<{ items: Array<{ productId: ObjectId; quantity: number }> }>({
      customerId,
    });
  assert.ok(cart, "Expected cart to exist.");
  return cart.items;
}

function validationResponseFor(
  scenario: PaymentScenario,
  overrides: Record<string, unknown> = {},
  status = "VALID",
): Response {
  return jsonResponse({
    status,
    tran_id: scenario.transactionId,
    val_id: `${TEST_PREFIX}-VAL-ID`,
    amount: scenario.totalPayable.toFixed(2),
    currency: "BDT",
    bank_tran_id: `${TEST_PREFIX}-BANK-VALIDATION`,
    risk_level: "0",
    tran_date: "2026-12-22 10:00:00",
    validated_on: "2026-12-22 10:00:05",
    card_no: "************4242",
    ...overrides,
  });
}

function statusResponseFor(
  scenario: PaymentScenario,
  status: "VALID" | "VALIDATED" | "FAILED" | "CANCELLED",
  overrides: Record<string, unknown> = {},
): Response {
  return jsonResponse({
    APIConnect: "DONE",
    no_of_trans_found: 1,
    element: [
      {
        tran_id: scenario.transactionId,
        val_id: `${TEST_PREFIX}-STATUS-VAL-ID`,
        amount: scenario.totalPayable.toFixed(2),
        currency: "BDT",
        bank_tran_id: `${TEST_PREFIX}-BANK-STATUS`,
        status,
        tran_date: "2026-12-22 10:00:00",
        risk_level: "0",
        ...overrides,
      },
    ],
  });
}

function flatStatusResponseFor(
  scenario: PaymentScenario,
  status: string,
  overrides: Record<string, unknown> = {},
): Response {
  return jsonResponse({
    status,
    tran_id: scenario.transactionId,
    amount: scenario.totalPayable.toFixed(2),
    currency: "BDT",
    bank_tran_id: `${TEST_PREFIX}-FLAT-BANK-STATUS`,
    risk_level: "0",
    tran_date: "2026-12-22 10:00:00",
    validated_on: "2026-12-22 10:00:05",
    ...overrides,
  });
}

function assertValidationCall(call: MockSslCommerzCall, valId: string): void {
  const parsed = new URL(call.url);
  const expected = new URL(env.sslCommerz.endpoints.validationUrl);

  assert.equal(call.method, "GET");
  assert.equal(parsed.origin, expected.origin);
  assert.equal(parsed.pathname, expected.pathname);
  assert.deepEqual(
    [...call.query.keys()].sort(),
    ["format", "store_id", "store_passwd", "val_id"],
  );
  assert.equal(call.query.get("val_id"), valId);
  assert.equal(call.query.get("format"), "json");
  assert.ok((call.query.get("store_id") ?? "").length > 0);
  assert.ok((call.query.get("store_passwd") ?? "").length > 0);
}

function assertStatusCall(call: MockSslCommerzCall, tranId: string): void {
  const parsed = new URL(call.url);
  const expected = new URL(env.sslCommerz.endpoints.transactionStatusUrl);

  assert.equal(call.method, "GET");
  assert.equal(parsed.origin, expected.origin);
  assert.equal(parsed.pathname, expected.pathname);
  assert.deepEqual(
    [...call.query.keys()].sort(),
    ["format", "store_id", "store_passwd", "tran_id"],
  );
  assert.equal(call.query.get("tran_id"), tranId);
  assert.equal(call.query.get("format"), "json");
  assert.ok((call.query.get("store_id") ?? "").length > 0);
  assert.ok((call.query.get("store_passwd") ?? "").length > 0);
}

async function snapshotCounts(): Promise<Record<string, number>> {
  const names = ["stores", "products", "carts", "orders", "transactions"];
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
      { _id: { $in: createdTransactionInternalIds } },
      { orderId: { $in: createdOrderIds } },
    ],
  });
  await db.collection("orders").deleteMany({
    $or: [
      { _id: { $in: createdOrderIds } },
      { storeId: { $in: createdStoreIds } },
    ],
  });
  await db.collection("carts").deleteMany({
    customerId: { $in: createdCartCustomerIds },
  });
  await db.collection("products").deleteMany({
    $or: [
      { _id: { $in: createdProductIds } },
      { storeId: { $in: createdStoreIds } },
    ],
  });
  await db.collection("stores").deleteMany({ _id: { $in: createdStoreIds } });
}

test("payment callback verification and settlement", async (t) => {
  db = await connectToDatabase();
  await initializeDatabaseCollections(db);
  const baselineCounts = await snapshotCounts();

  const calls: MockSslCommerzCall[] = [];
  let mockHandler: MockHandler = () => {
    throw new Error("No SSLCommerz mock handler configured.");
  };
  const restoreFetch = installSslCommerzFetchMock(() => mockHandler, calls);

  try {
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
      server.once("listening", () => resolve());
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address === "object");
    apiBase = `http://127.0.0.1:${address.port}/api`;

    await t.test(
      "verifies a valid success callback, stores gateway metadata, marks the order paid/confirmed, and clears only paid cart items",
      async () => {
        const scenario = await createScenario({
          cartQuantityOffset: 2,
          cartExtraItems: [{ quantity: 3 }],
        });
        const unrelatedCartProductId = new ObjectId();
        const otherCustomerId = new ObjectId();
        await seedCart(otherCustomerId, [
          { productId: scenario.items[0]!.productId, quantity: 2 },
          { productId: unrelatedCartProductId, quantity: 1 },
        ]);
        const valId = `${TEST_PREFIX}-VAL-ID`;
        const warnings: string[] = [];
        const originalWarn = console.warn;
        console.warn = (...args: unknown[]) => {
          warnings.push(args.map(String).join(" "));
        };

        calls.length = 0;
        mockHandler = async (call) => {
          assertValidationCall(call, valId);
          return validationResponseFor(scenario, { status: "VALIDATED" });
        };

        try {
          const response = await postForm("/payments/success", {
            tran_id: scenario.transactionId,
            val_id: valId,
            // Tampered callback fields must all be ignored.
            status: "FAILED",
            amount: "1.00",
            currency: "USD",
            risk_level: "1",
            verify_sign: "forged-signature",
            verify_key: "forged-key",
            redirect_url: "https://evil.example/phishing",
            return_url: "https://evil.example/return",
          });

          assertBrowserRedirect(response, "success", scenario.transactionId);
          assertNoSecretsInText(response.text, [
            `${TEST_PREFIX}-BANK-VALIDATION`,
            "forged-signature",
            "forged-key",
            "************4242",
            "evil.example",
          ]);
          assertNoSecretsInText(response.location ?? "", [
            `${TEST_PREFIX}-BANK-VALIDATION`,
            "forged-signature",
            "forged-key",
            "************4242",
            "evil.example",
          ]);
        } finally {
          console.warn = originalWarn;
        }

        assert.equal(calls.length, 1);
        assertValidationCall(calls[0]!, valId);

        // Settlement must be committed before the browser receives the redirect.
        const transaction = await getTransaction(
          scenario.transactionInternalId,
        );
        assert.ok(transaction);
        assert.equal(transaction.paymentStatus, "PAID");
        assert.equal(transaction.valId, valId);
        assert.equal(
          transaction.bankTranId,
          `${TEST_PREFIX}-BANK-VALIDATION`,
        );
        assert.equal(transaction.gatewayStatus, "VALIDATED");
        assert.equal(transaction.riskLevel, 0);
        assert.equal(transaction.verificationStatus, "VERIFIED_SUCCESS");
        assert.equal(transaction.verifiedAmount, 200);
        assert.equal(transaction.verifiedCurrency, "BDT");
        assert.ok(transaction.verifiedAt instanceof Date);
        assert.ok(transaction.gatewayPaymentTime instanceof Date);
        assert.equal(
          transaction.gatewayPaymentTime.getTime(),
          new Date("2026-12-22 10:00:00").getTime(),
        );

        const order = await getOrder(scenario.orderId);
        assert.ok(order);
        assert.equal(order.paymentStatus, "PAID");
        assert.equal(order.orderStatus, "CONFIRMED");

        assert.equal(
          await getProductStock(scenario.items[0]!.productId),
          8,
        );

        const cartItems = await getCartItems(scenario.customerId);
        assert.equal(cartItems.length, 2);
        assert.ok(
          cartItems.some(
            (item) =>
              item.productId.equals(scenario.items[0]!.productId) &&
              item.quantity === 2,
          ),
          "Only the ordered quantity should be cleared from the customer cart.",
        );
        assert.ok(
          cartItems.some(
            (item) =>
              !item.productId.equals(scenario.items[0]!.productId) &&
              item.quantity === 3,
          ),
          "Unrelated cart items must be preserved.",
        );

        const otherCartItems = await getCartItems(otherCustomerId);
        assert.equal(otherCartItems.length, 2);
        assert.equal(
          otherCartItems.find((item) =>
            item.productId.equals(scenario.items[0]!.productId),
          )?.quantity,
          2,
        );

        // Duplicate browser success must redirect to success without another provider call or mutation.
        const duplicateSuccess = await postForm("/payments/success", {
          tran_id: scenario.transactionId,
          val_id: `${TEST_PREFIX}-DUP-SUCCESS-VAL`,
        });
        assertBrowserRedirect(
          duplicateSuccess,
          "success",
          scenario.transactionId,
        );
        assert.equal(calls.length, 1);
        assert.equal(
          (await getTransaction(scenario.transactionInternalId))?.paymentStatus,
          "PAID",
        );
        assert.ok(warnings.length === 0);
      },
    );

    await t.test(
      "rejects invalid validation IDs, mismatched provider details, and unavailable validation responses without mutation",
      async () => {
        const valId = `${TEST_PREFIX}-VAL-ID`;
        const cases: Array<{
          label: string;
          expectedStatus: number;
          expectedMessage: string;
          makeResponse: (scenario: PaymentScenario) => Response;
        }> = [
          {
            label: "invalid validation status",
            expectedStatus: 409,
            expectedMessage: "Payment could not be verified.",
            makeResponse: () =>
              jsonResponse({ status: "INVALID_TRANSACTION" }),
          },
          {
            label: "mismatched validation ID",
            expectedStatus: 409,
            expectedMessage: "Payment could not be verified.",
            makeResponse: (scenario) =>
              validationResponseFor(scenario, { val_id: "different-val-id" }),
          },
          {
            label: "mismatched transaction ID",
            expectedStatus: 409,
            expectedMessage: "Payment could not be verified.",
            makeResponse: (scenario) =>
              validationResponseFor(scenario, { tran_id: "different-tran-id" }),
          },
          {
            label: "mismatched amount",
            expectedStatus: 409,
            expectedMessage: "Payment could not be verified.",
            makeResponse: (scenario) =>
              validationResponseFor(scenario, { amount: "199.99" }),
          },
          {
            label: "mismatched currency",
            expectedStatus: 409,
            expectedMessage: "Payment could not be verified.",
            makeResponse: (scenario) =>
              validationResponseFor(scenario, { currency: "USD" }),
          },
          {
            label: "invalid provider response data",
            expectedStatus: 502,
            expectedMessage:
              "Payment verification is temporarily unavailable. Please try again.",
            makeResponse: (scenario) =>
              validationResponseFor(scenario, { amount: "not-an-amount" }),
          },
          {
            label: "HTTP provider failure",
            expectedStatus: 502,
            expectedMessage:
              "Payment verification is temporarily unavailable. Please try again.",
            makeResponse: () =>
              new Response("raw-provider-error-secret", { status: 500 }),
          },
          {
            label: "timeout",
            expectedStatus: 502,
            expectedMessage:
              "Payment verification is temporarily unavailable. Please try again.",
            makeResponse: () => {
              const error = new Error("raw timeout provider detail");
              error.name = "TimeoutError";
              throw error;
            },
          },
        ];

        for (const testCase of cases) {
          const scenario = await createScenario();
          const warnings: string[] = [];
          const originalWarn = console.warn;
          console.warn = (...args: unknown[]) => {
            warnings.push(args.map(String).join(" "));
          };

          calls.length = 0;
          mockHandler = async (call) => {
            assertValidationCall(call, valId);
            return testCase.makeResponse(scenario);
          };

          let response: ApiResult;
          try {
            response = await postForm("/payments/success", {
              tran_id: scenario.transactionId,
              val_id: valId,
              status: "VALID",
              amount: scenario.totalPayable.toFixed(2),
              currency: "BDT",
            });
          } finally {
            console.warn = originalWarn;
          }

          assert.equal(
            response.status,
            testCase.expectedStatus,
            `${testCase.label}: ${response.text}`,
          );
          assert.equal(
            response.body.message,
            testCase.expectedMessage,
            testCase.label,
          );
          assertNoRedirect(response);
          assert.equal(calls.length, 1, testCase.label);
          assertValidationCall(calls[0]!, valId);

          const transaction = await getTransaction(
            scenario.transactionInternalId,
          );
          assert.ok(transaction);
          assert.equal(transaction.paymentStatus, "PENDING", testCase.label);
          assert.equal(
            transaction.verificationStatus,
            undefined,
            testCase.label,
          );
          assert.equal(transaction.verifiedAt, undefined, testCase.label);

          const order = await getOrder(scenario.orderId);
          assert.ok(order);
          assert.equal(order.paymentStatus, "PENDING", testCase.label);
          assert.equal(order.orderStatus, "PENDING", testCase.label);

          assert.equal(
            await getProductStock(scenario.items[0]!.productId),
            8,
            testCase.label,
          );
          const cartItems = await getCartItems(scenario.customerId);
          assert.equal(cartItems.length, 1, testCase.label);
          assert.equal(cartItems[0]!.quantity, 2, testCase.label);

          assertNoSecretsInText(response.text);
          const renderedLogs = warnings.join("\n");
          assertNoSecretsInText(renderedLogs, [
            "raw-provider-error-secret",
            "raw timeout provider detail",
          ]);
        }
      },
    );

    await t.test(
      "holds risk-level 1 payments for manual review without marking paid, clearing cart, or restoring stock",
      async () => {
        const scenario = await createScenario();
        const valId = `${TEST_PREFIX}-HELD-VAL`;
        const warnings: string[] = [];
        const originalWarn = console.warn;
        console.warn = (...args: unknown[]) => {
          warnings.push(args.map(String).join(" "));
        };

        calls.length = 0;
        mockHandler = async (call) => {
          assertValidationCall(call, valId);
          return validationResponseFor(scenario, {
            risk_level: "1",
            val_id: valId,
          });
        };

        try {
          const response = await postForm("/payments/success", {
            tran_id: scenario.transactionId,
            val_id: valId,
            status: "VALID",
          });
          assertBrowserRedirect(response, "pending", scenario.transactionId);
        } finally {
          console.warn = originalWarn;
        }

        assert.equal(calls.length, 1);
        const transaction = await getTransaction(scenario.transactionInternalId);
        assert.ok(transaction);
        assert.equal(transaction.paymentStatus, "PENDING");
        assert.equal(transaction.verificationStatus, "HELD_FOR_REVIEW");
        assert.equal(transaction.riskLevel, 1);
        assert.equal(transaction.gatewayStatus, "VALID");
        assert.equal(transaction.valId, valId);
        assert.equal(transaction.verifiedAmount, 200);
        assert.equal(transaction.verifiedCurrency, "BDT");
        const heldUpdatedAt = transaction.updatedAt as Date;

        const order = await getOrder(scenario.orderId);
        assert.ok(order);
        assert.equal(order.paymentStatus, "PENDING");
        assert.equal(order.orderStatus, "PENDING");
        assert.equal(
          await getProductStock(scenario.items[0]!.productId),
          8,
        );
        const cartItems = await getCartItems(scenario.customerId);
        assert.equal(cartItems.length, 1);
        assert.equal(cartItems[0]!.quantity, 2);

        // Repeated success and later failure callbacks must remain held without provider calls/mutations.
        const repeatedSuccess = await postForm("/payments/success", {
          tran_id: scenario.transactionId,
          val_id: valId,
          status: "VALID",
        });
        assertBrowserRedirect(repeatedSuccess, "pending", scenario.transactionId);

        const lateFailure = await postForm("/payments/fail", {
          tran_id: scenario.transactionId,
          status: "FAILED",
        });
        assertBrowserRedirect(lateFailure, "pending", scenario.transactionId);

        assert.equal(calls.length, 1);
        const transactionAfter = await getTransaction(
          scenario.transactionInternalId,
        );
        assert.ok(transactionAfter);
        assert.equal(transactionAfter.paymentStatus, "PENDING");
        assert.equal(transactionAfter.verificationStatus, "HELD_FOR_REVIEW");
        assert.equal(
          (transactionAfter.updatedAt as Date).getTime(),
          heldUpdatedAt.getTime(),
        );
        const orderAfter = await getOrder(scenario.orderId);
        assert.equal(orderAfter?.paymentStatus, "PENDING");
        assert.equal(orderAfter?.orderStatus, "PENDING");
        assert.equal(
          await getProductStock(scenario.items[0]!.productId),
          8,
        );
        assert.equal((await getCartItems(scenario.customerId))[0]!.quantity, 2);
        assert.ok(warnings.length === 0);
      },
    );

    await t.test(
      "verifies failed and cancelled callbacks through the status API, restores stock exactly once, and preserves the cart",
      async () => {
        const failedScenario = await createScenario({
          items: [
            { quantity: 2, unitPrice: 100, currentStock: 8 },
            { quantity: 3, unitPrice: 50, currentStock: 5 },
          ],
        });
        calls.length = 0;
        mockHandler = async (call) => {
          assertStatusCall(call, failedScenario.transactionId);
          return statusResponseFor(failedScenario, "FAILED");
        };

        const failedResponse = await postForm("/payments/fail", {
          tran_id: failedScenario.transactionId,
          // Tampered callback fields must be ignored.
          status: "VALID",
          amount: "1.00",
          currency: "USD",
          risk_level: "1",
          verify_sign: "forged",
        });
        assertBrowserRedirect(failedResponse, "failed", failedScenario.transactionId);
        assertNoSecretsInText(
          `${failedResponse.location ?? ""}\n${failedResponse.text}`,
          [`${TEST_PREFIX}-BANK-STATUS`, "forged"],
        );
        assert.equal(calls.length, 1);
        assertStatusCall(calls[0]!, failedScenario.transactionId);

        // Stock restoration and order cancellation are committed before redirecting.
        const failedTransaction = await getTransaction(
          failedScenario.transactionInternalId,
        );
        assert.ok(failedTransaction);
        assert.equal(failedTransaction.paymentStatus, "FAILED");
        assert.equal(failedTransaction.gatewayStatus, "FAILED");
        assert.equal(failedTransaction.verificationStatus, "VERIFIED_FAILURE");
        assert.equal(failedTransaction.riskLevel, 0);
        assert.equal(failedTransaction.valId, `${TEST_PREFIX}-STATUS-VAL-ID`);
        assert.equal(failedTransaction.bankTranId, `${TEST_PREFIX}-BANK-STATUS`);
        assert.equal(failedTransaction.verifiedAmount, 350);
        assert.equal(failedTransaction.verifiedCurrency, "BDT");
        assert.ok(failedTransaction.verifiedAt instanceof Date);
        assert.ok(failedTransaction.gatewayPaymentTime instanceof Date);
        const failedUpdatedAt = failedTransaction.updatedAt as Date;

        const failedOrder = await getOrder(failedScenario.orderId);
        assert.ok(failedOrder);
        assert.equal(failedOrder.paymentStatus, "FAILED");
        assert.equal(failedOrder.orderStatus, "CANCELLED");
        assert.equal(
          await getProductStock(failedScenario.items[0]!.productId),
          10,
        );
        assert.equal(
          await getProductStock(failedScenario.items[1]!.productId),
          8,
        );
        const failedCart = await getCartItems(failedScenario.customerId);
        assert.equal(failedCart.length, 2);
        assert.equal(
          failedCart.find((item) =>
            item.productId.equals(failedScenario.items[0]!.productId),
          )?.quantity,
          2,
        );
        assert.equal(
          failedCart.find((item) =>
            item.productId.equals(failedScenario.items[1]!.productId),
          )?.quantity,
          3,
        );

        // Duplicate browser failure callback redirects to the stored failed result without another provider call.
        const duplicateFailureBrowser = await postForm("/payments/fail", {
          tran_id: failedScenario.transactionId,
          status: "FAILED",
        });
        assertBrowserRedirect(
          duplicateFailureBrowser,
          "failed",
          failedScenario.transactionId,
        );
        assert.equal(calls.length, 1);

        // Duplicate failure IPN remains JSON, and later success redirects to the stored failure.
        const duplicateFailure = await postForm("/payments/ipn", {
          tran_id: failedScenario.transactionId,
          status: "FAILED",
        });
        assert.equal(duplicateFailure.status, 200, duplicateFailure.text);
        assert.equal(
          duplicateFailure.body.message,
          "Payment transaction has already been finalized.",
        );
        assertNoRedirect(duplicateFailure);
        const lateSuccess = await postForm("/payments/success", {
          tran_id: failedScenario.transactionId,
          val_id: `${TEST_PREFIX}-LATE-VAL`,
          status: "VALID",
        });
        // A late success callback must show the already-finalized failure result.
        assertBrowserRedirect(lateSuccess, "failed", failedScenario.transactionId);
        assert.equal(calls.length, 1);
        assert.equal(
          await getProductStock(failedScenario.items[0]!.productId),
          10,
        );
        assert.equal(
          await getProductStock(failedScenario.items[1]!.productId),
          8,
        );
        const failedTransactionAfter = await getTransaction(
          failedScenario.transactionInternalId,
        );
        assert.equal(failedTransactionAfter?.paymentStatus, "FAILED");
        assert.equal(
          (failedTransactionAfter?.updatedAt as Date).getTime(),
          failedUpdatedAt.getTime(),
        );

        const cancelledScenario = await createScenario();
        calls.length = 0;
        mockHandler = async (call) => {
          assertStatusCall(call, cancelledScenario.transactionId);
          return statusResponseFor(cancelledScenario, "CANCELLED");
        };

        const cancelledResponse = await postForm("/payments/cancel", {
          tran_id: cancelledScenario.transactionId,
          status: "VALID",
        });
        assertBrowserRedirect(
          cancelledResponse,
          "cancelled",
          cancelledScenario.transactionId,
        );
        assert.equal(calls.length, 1);
        assertStatusCall(calls[0]!, cancelledScenario.transactionId);

        const cancelledTransaction = await getTransaction(
          cancelledScenario.transactionInternalId,
        );
        assert.ok(cancelledTransaction);
        assert.equal(cancelledTransaction.paymentStatus, "FAILED");
        assert.equal(cancelledTransaction.gatewayStatus, "CANCELLED");
        assert.equal(
          cancelledTransaction.verificationStatus,
          "VERIFIED_CANCELLATION",
        );
        const cancelledOrder = await getOrder(cancelledScenario.orderId);
        assert.ok(cancelledOrder);
        assert.equal(cancelledOrder.paymentStatus, "FAILED");
        assert.equal(cancelledOrder.orderStatus, "CANCELLED");
        assert.equal(
          await getProductStock(cancelledScenario.items[0]!.productId),
          10,
        );
        assert.equal((await getCartItems(cancelledScenario.customerId))[0]!.quantity, 2);

        const duplicateCancel = await postForm("/payments/cancel", {
          tran_id: cancelledScenario.transactionId,
        });
        // Duplicate cancellation callbacks preserve the cancelled outcome.
        assertBrowserRedirect(
          duplicateCancel,
          "cancelled",
          cancelledScenario.transactionId,
        );
        const duplicateFailureAfterCancel = await postForm("/payments/fail", {
          tran_id: cancelledScenario.transactionId,
        });
        assertBrowserRedirect(
          duplicateFailureAfterCancel,
          "cancelled",
          cancelledScenario.transactionId,
        );
        assert.equal(calls.length, 1);
        assert.equal(
          await getProductStock(cancelledScenario.items[0]!.productId),
          10,
        );
      },
    );

    await t.test(
      "verifies flat merchant transaction status responses and rejects malformed or mismatched flat responses",
      async () => {
        const flatFailureScenario = await createScenario();
        calls.length = 0;
        mockHandler = async (call) => {
          assertStatusCall(call, flatFailureScenario.transactionId);
          return flatStatusResponseFor(flatFailureScenario, "FAILED");
        };

        const flatFailure = await postForm("/payments/fail", {
          tran_id: flatFailureScenario.transactionId,
          // Tampered callback fields must be ignored.
          status: "VALID",
          amount: "1.00",
          currency: "USD",
          risk_level: "1",
          verify_sign: "forged-flat",
        });
        assertBrowserRedirect(
          flatFailure,
          "failed",
          flatFailureScenario.transactionId,
        );
        assert.equal(calls.length, 1);
        assertStatusCall(calls[0]!, flatFailureScenario.transactionId);

        const flatTransaction = await getTransaction(
          flatFailureScenario.transactionInternalId,
        );
        assert.ok(flatTransaction);
        assert.equal(flatTransaction.paymentStatus, "FAILED");
        assert.equal(flatTransaction.gatewayStatus, "FAILED");
        assert.equal(flatTransaction.verificationStatus, "VERIFIED_FAILURE");
        assert.equal(flatTransaction.riskLevel, 0);
        assert.equal(flatTransaction.valId, undefined);
        assert.equal(
          flatTransaction.bankTranId,
          `${TEST_PREFIX}-FLAT-BANK-STATUS`,
        );
        assert.equal(
          flatTransaction.verifiedAmount,
          flatFailureScenario.totalPayable,
        );
        assert.equal(flatTransaction.verifiedCurrency, "BDT");
        assert.ok(flatTransaction.verifiedAt instanceof Date);
        assert.ok(flatTransaction.gatewayPaymentTime instanceof Date);
        const flatUpdatedAt = flatTransaction.updatedAt as Date;

        const flatOrder = await getOrder(flatFailureScenario.orderId);
        assert.ok(flatOrder);
        assert.equal(flatOrder.paymentStatus, "FAILED");
        assert.equal(flatOrder.orderStatus, "CANCELLED");
        assert.equal(
          await getProductStock(flatFailureScenario.items[0]!.productId),
          10,
        );
        assert.equal(
          (await getCartItems(flatFailureScenario.customerId))[0]!.quantity,
          2,
        );

        // Duplicate browser/IPN callbacks and a late success must preserve the
        // finalized flat failure without provider calls or extra stock restoration.
        const duplicateBrowser = await postForm("/payments/fail", {
          tran_id: flatFailureScenario.transactionId,
          status: "VALID",
        });
        assertBrowserRedirect(
          duplicateBrowser,
          "failed",
          flatFailureScenario.transactionId,
        );
        const duplicateIpn = await postForm("/payments/ipn", {
          tran_id: flatFailureScenario.transactionId,
          status: "VALID",
        });
        assert.equal(duplicateIpn.status, 200, duplicateIpn.text);
        assert.equal(
          duplicateIpn.body.message,
          "Payment transaction has already been finalized.",
        );
        assertNoRedirect(duplicateIpn);
        const lateSuccess = await postForm("/payments/success", {
          tran_id: flatFailureScenario.transactionId,
          val_id: `${TEST_PREFIX}-LATE-FLAT-VAL`,
          status: "VALID",
        });
        assertBrowserRedirect(
          lateSuccess,
          "failed",
          flatFailureScenario.transactionId,
        );
        assert.equal(calls.length, 1);
        assert.equal(
          await getProductStock(flatFailureScenario.items[0]!.productId),
          10,
        );
        const flatTransactionAfter = await getTransaction(
          flatFailureScenario.transactionInternalId,
        );
        assert.equal(flatTransactionAfter?.paymentStatus, "FAILED");
        assert.equal(
          (flatTransactionAfter?.updatedAt as Date).getTime(),
          flatUpdatedAt.getTime(),
        );

        const flatCases: Array<{
          label: string;
          overrides: Record<string, unknown>;
          expectedStatus: number;
        }> = [
          {
            label: "mismatched transaction ID",
            overrides: { tran_id: "other-flat-transaction-id" },
            expectedStatus: 409,
          },
          {
            label: "mismatched amount",
            overrides: { amount: "199.99" },
            expectedStatus: 409,
          },
          {
            label: "mismatched currency",
            overrides: { currency: "USD" },
            expectedStatus: 409,
          },
          {
            label: "unknown provider status",
            overrides: { status: "PENDING" },
            expectedStatus: 409,
          },
          {
            label: "missing transaction ID",
            overrides: { tran_id: undefined },
            expectedStatus: 502,
          },
          {
            label: "missing status",
            overrides: { status: undefined },
            expectedStatus: 502,
          },
          {
            label: "missing amount",
            overrides: { amount: undefined },
            expectedStatus: 502,
          },
          {
            label: "missing currency",
            overrides: { currency: undefined },
            expectedStatus: 502,
          },
          {
            label: "malformed amount",
            overrides: { amount: "not-a-decimal" },
            expectedStatus: 502,
          },
        ];

        for (const testCase of flatCases) {
          const scenario = await createScenario();
          calls.length = 0;
          mockHandler = async (call) => {
            assertStatusCall(call, scenario.transactionId);
            return flatStatusResponseFor(scenario, "FAILED", testCase.overrides);
          };

          const response = await postForm("/payments/fail", {
            tran_id: scenario.transactionId,
            status: "FAILED",
          });
          assert.equal(
            response.status,
            testCase.expectedStatus,
            `${testCase.label}: ${response.text}`,
          );
          assertNoRedirect(response);
          assert.equal(calls.length, 1, testCase.label);
          const transaction = await getTransaction(
            scenario.transactionInternalId,
          );
          assert.ok(transaction);
          assert.equal(transaction.paymentStatus, "PENDING", testCase.label);
          assert.equal(
            transaction.verificationStatus,
            undefined,
            testCase.label,
          );
          const order = await getOrder(scenario.orderId);
          assert.ok(order);
          assert.equal(order.paymentStatus, "PENDING", testCase.label);
          assert.equal(order.orderStatus, "PENDING", testCase.label);
          assert.equal(
            await getProductStock(scenario.items[0]!.productId),
            8,
            testCase.label,
          );
          assert.equal(
            (await getCartItems(scenario.customerId))[0]!.quantity,
            2,
            testCase.label,
          );
        }
      },
    );

    await t.test(
      "rejects non-failure status API results and mismatched failure status responses without mutation",
      async () => {
        const scenariosAndResponses: Array<{
          label: string;
          path: "/payments/fail" | "/payments/cancel";
          makeResponse: (scenario: PaymentScenario) => Response;
          expectedStatus: number;
        }> = [
          {
            label: "fail callback with valid provider status",
            path: "/payments/fail",
            makeResponse: (scenario) => statusResponseFor(scenario, "VALID"),
            expectedStatus: 409,
          },
          {
            label: "cancel callback with validated provider status",
            path: "/payments/cancel",
            makeResponse: (scenario) =>
              statusResponseFor(scenario, "VALIDATED"),
            expectedStatus: 409,
          },
          {
            label: "status response with mismatched transaction ID",
            path: "/payments/fail",
            makeResponse: (scenario) =>
              statusResponseFor(scenario, "FAILED", {
                tran_id: "other-tran-id",
              }),
            expectedStatus: 409,
          },
          {
            label: "status response with mismatched amount",
            path: "/payments/fail",
            makeResponse: (scenario) =>
              statusResponseFor(scenario, "FAILED", { amount: "199.99" }),
            expectedStatus: 409,
          },
          {
            label: "status response with mismatched currency",
            path: "/payments/fail",
            makeResponse: (scenario) =>
              statusResponseFor(scenario, "FAILED", { currency: "USD" }),
            expectedStatus: 409,
          },
          {
            label: "empty element status response",
            path: "/payments/fail",
            makeResponse: () =>
              jsonResponse({
                APIConnect: "DONE",
                no_of_trans_found: 0,
                element: [],
              }),
            expectedStatus: 409,
          },
          {
            label: "zero-count status response",
            path: "/payments/cancel",
            makeResponse: () =>
              jsonResponse({ APIConnect: "DONE", no_of_trans_found: 0 }),
            expectedStatus: 409,
          },
          {
            label: "provider INVALID_TRANSACTION status response",
            path: "/payments/fail",
            makeResponse: () =>
              jsonResponse({
                APIConnect: "DONE",
                status: "INVALID_TRANSACTION",
              }),
            expectedStatus: 409,
          },
          {
            label: "provider NOT_FOUND status response",
            path: "/payments/cancel",
            makeResponse: () =>
              jsonResponse({ APIConnect: "DONE", status: "NOT_FOUND" }),
            expectedStatus: 409,
          },
          {
            label: "status API HTTP error",
            path: "/payments/fail",
            makeResponse: () =>
              new Response("raw-status-provider-secret", { status: 503 }),
            expectedStatus: 502,
          },
          {
            label: "malformed status API response",
            path: "/payments/cancel",
            makeResponse: () =>
              jsonResponse({ APIConnect: "DONE", element: "not-an-array" }),
            expectedStatus: 502,
          },
        ];

        for (const testCase of scenariosAndResponses) {
          const scenario = await createScenario();
          const warnings: string[] = [];
          const originalWarn = console.warn;
          console.warn = (...args: unknown[]) => {
            warnings.push(args.map(String).join(" "));
          };
          calls.length = 0;
          mockHandler = async (call) => {
            assertStatusCall(call, scenario.transactionId);
            return testCase.makeResponse(scenario);
          };

          let response: ApiResult;
          try {
            response = await postForm(testCase.path, {
              tran_id: scenario.transactionId,
              status: "FAILED",
            });
          } finally {
            console.warn = originalWarn;
          }

          assert.equal(
            response.status,
            testCase.expectedStatus,
            `${testCase.label}: ${response.text}`,
          );
          assertNoRedirect(response);
          assert.equal(calls.length, 1, testCase.label);
          const transaction = await getTransaction(
            scenario.transactionInternalId,
          );
          assert.ok(transaction);
          assert.equal(transaction.paymentStatus, "PENDING", testCase.label);
          assert.equal(
            transaction.verificationStatus,
            undefined,
            testCase.label,
          );
          const order = await getOrder(scenario.orderId);
          assert.ok(order);
          assert.equal(order.paymentStatus, "PENDING", testCase.label);
          assert.equal(order.orderStatus, "PENDING", testCase.label);
          assert.equal(
            await getProductStock(scenario.items[0]!.productId),
            8,
            testCase.label,
          );
          assert.equal(
            (await getCartItems(scenario.customerId))[0]!.quantity,
            2,
            testCase.label,
          );
          assertNoSecretsInText(response.text);
          assertNoSecretsInText(warnings.join("\n"), [
            "raw-status-provider-secret",
          ]);
        }
      },
    );

    await t.test(
      "handles IPN success and failure flows, including tampered IPN status fields and missing validation IDs",
      async () => {
        const ipnSuccessScenario = await createScenario();
        const valId = `${TEST_PREFIX}-IPN-VAL`;
        calls.length = 0;
        mockHandler = async (call) => {
          assertValidationCall(call, valId);
          return validationResponseFor(ipnSuccessScenario, { val_id: valId });
        };

        const ipnSuccess = await postForm("/payments/ipn", {
          tran_id: ipnSuccessScenario.transactionId,
          val_id: valId,
          // IPN says failed, but Order Validation API is authoritative.
          status: "FAILED",
          amount: "1.00",
          currency: "USD",
          risk_level: "1",
          verify_sign: "tampered",
        });
        assert.equal(ipnSuccess.status, 200, ipnSuccess.text);
        assert.equal(ipnSuccess.body.message, "Payment verified successfully.");
        assertNoRedirect(ipnSuccess);
        assert.equal(calls.length, 1);
        const ipnSuccessTransaction = await getTransaction(
          ipnSuccessScenario.transactionInternalId,
        );
        assert.equal(ipnSuccessTransaction?.paymentStatus, "PAID");
        assert.equal(
          ipnSuccessTransaction?.verificationStatus,
          "VERIFIED_SUCCESS",
        );
        assert.equal(
          (await getOrder(ipnSuccessScenario.orderId))?.paymentStatus,
          "PAID",
        );
        assert.equal(
          (await getOrder(ipnSuccessScenario.orderId))?.orderStatus,
          "CONFIRMED",
        );
        assert.deepEqual(await getCartItems(ipnSuccessScenario.customerId), []);
        assert.equal(
          await getProductStock(ipnSuccessScenario.items[0]!.productId),
          8,
        );

        const ipnFailureScenario = await createScenario();
        calls.length = 0;
        mockHandler = async (call) => {
          assertStatusCall(call, ipnFailureScenario.transactionId);
          return statusResponseFor(ipnFailureScenario, "FAILED");
        };

        const ipnFailure = await postForm("/payments/ipn", {
          tran_id: ipnFailureScenario.transactionId,
          val_id: "",
          // IPN says valid, but status API is authoritative.
          status: "VALID",
        });
        assert.equal(ipnFailure.status, 200, ipnFailure.text);
        assert.equal(
          ipnFailure.body.message,
          "Payment failure verified successfully.",
        );
        assertNoRedirect(ipnFailure);
        assert.equal(calls.length, 1);
        const ipnFailureTransaction = await getTransaction(
          ipnFailureScenario.transactionInternalId,
        );
        assert.equal(ipnFailureTransaction?.paymentStatus, "FAILED");
        assert.equal(
          ipnFailureTransaction?.verificationStatus,
          "VERIFIED_FAILURE",
        );
        assert.equal(
          (await getOrder(ipnFailureScenario.orderId))?.orderStatus,
          "CANCELLED",
        );
        assert.equal(
          await getProductStock(ipnFailureScenario.items[0]!.productId),
          10,
        );
        assert.equal(
          (await getCartItems(ipnFailureScenario.customerId))[0]!.quantity,
          2,
        );

        const rejectedValIdScenario = await createScenario();
        const rejectedValId = `${TEST_PREFIX}-IPN-REJECTED-VAL`;
        calls.length = 0;
        mockHandler = async (call) => {
          if (new URL(call.url).pathname.endsWith("validationserverAPI.php")) {
            assertValidationCall(call, rejectedValId);
            return jsonResponse({ status: "INVALID_TRANSACTION" });
          }

          assertStatusCall(call, rejectedValIdScenario.transactionId);
          return statusResponseFor(rejectedValIdScenario, "FAILED");
        };

        const rejectedValIdFallback = await postForm("/payments/ipn", {
          tran_id: rejectedValIdScenario.transactionId,
          val_id: rejectedValId,
          // A failed payment can carry a validation ID that the validation
          // API rejects; the status API must still be allowed to verify it.
          status: "VALID",
        });
        assert.equal(
          rejectedValIdFallback.status,
          200,
          rejectedValIdFallback.text,
        );
        assert.equal(
          rejectedValIdFallback.body.message,
          "Payment failure verified successfully.",
        );
        assertNoRedirect(rejectedValIdFallback);
        assert.equal(calls.length, 2);
        const rejectedValIdTransaction = await getTransaction(
          rejectedValIdScenario.transactionInternalId,
        );
        assert.equal(rejectedValIdTransaction?.paymentStatus, "FAILED");
        assert.equal(
          rejectedValIdTransaction?.verificationStatus,
          "VERIFIED_FAILURE",
        );
        assert.equal(
          (await getOrder(rejectedValIdScenario.orderId))?.orderStatus,
          "CANCELLED",
        );
        assert.equal(
          await getProductStock(rejectedValIdScenario.items[0]!.productId),
          10,
        );
        assert.equal(
          (await getCartItems(rejectedValIdScenario.customerId))[0]!.quantity,
          2,
        );

        const rejectedValidScenario = await createScenario();
        const rejectedValidValId = `${TEST_PREFIX}-IPN-REJECTED-VALID`;
        calls.length = 0;
        mockHandler = async (call) => {
          if (new URL(call.url).pathname.endsWith("validationserverAPI.php")) {
            assertValidationCall(call, rejectedValidValId);
            return jsonResponse({ status: "INVALID_TRANSACTION" });
          }

          assertStatusCall(call, rejectedValidScenario.transactionId);
          return statusResponseFor(rejectedValidScenario, "VALID", {
            val_id: rejectedValidValId,
          });
        };

        const rejectedValidResponse = await postForm("/payments/ipn", {
          tran_id: rejectedValidScenario.transactionId,
          val_id: rejectedValidValId,
          status: "VALID",
        });
        assert.equal(
          rejectedValidResponse.status,
          409,
          rejectedValidResponse.text,
        );
        assert.equal(
          rejectedValidResponse.body.message,
          "Payment could not be verified.",
        );
        assert.equal(calls.length, 2);
        const rejectedValidTransaction = await getTransaction(
          rejectedValidScenario.transactionInternalId,
        );
        assert.equal(rejectedValidTransaction?.paymentStatus, "PENDING");
        assert.equal(
          rejectedValidTransaction?.verificationStatus,
          undefined,
        );
        assert.equal(
          (await getOrder(rejectedValidScenario.orderId))?.paymentStatus,
          "PENDING",
        );
        assert.equal(
          (await getOrder(rejectedValidScenario.orderId))?.orderStatus,
          "PENDING",
        );
        assert.equal(
          await getProductStock(rejectedValidScenario.items[0]!.productId),
          8,
        );
        assert.equal(
          (await getCartItems(rejectedValidScenario.customerId))[0]!.quantity,
          2,
        );

        const missingValIdScenario = await createScenario();
        calls.length = 0;
        mockHandler = async (call) => {
          assertStatusCall(call, missingValIdScenario.transactionId);
          return statusResponseFor(missingValIdScenario, "VALID", {
            val_id: "",
          });
        };
        const warnings: string[] = [];
        const originalWarn = console.warn;
        console.warn = (...args: unknown[]) => {
          warnings.push(args.map(String).join(" "));
        };

        let missingValIdResponse: ApiResult;
        try {
          missingValIdResponse = await postForm("/payments/ipn", {
            tran_id: missingValIdScenario.transactionId,
            status: "VALID",
            verify_sign: "ipn-signature-only",
            verify_key: "ipn-key-only",
          });
        } finally {
          console.warn = originalWarn;
        }

        assert.equal(
          missingValIdResponse.status,
          409,
          missingValIdResponse.text,
        );
        assert.equal(
          missingValIdResponse.body.message,
          "Payment could not be verified.",
        );
        assert.equal(calls.length, 1);
        const missingValIdTransaction = await getTransaction(
          missingValIdScenario.transactionInternalId,
        );
        assert.equal(missingValIdTransaction?.paymentStatus, "PENDING");
        assert.equal(
          missingValIdTransaction?.verificationStatus,
          undefined,
        );
        assert.equal(
          (await getOrder(missingValIdScenario.orderId))?.paymentStatus,
          "PENDING",
        );
        assert.equal(
          (await getOrder(missingValIdScenario.orderId))?.orderStatus,
          "PENDING",
        );
        assert.equal(
          await getProductStock(missingValIdScenario.items[0]!.productId),
          8,
        );
        assert.equal(
          (await getCartItems(missingValIdScenario.customerId))[0]!.quantity,
          2,
        );
        assertNoSecretsInText(missingValIdResponse.text, [
          "ipn-signature-only",
          "ipn-key-only",
        ]);
        assertNoSecretsInText(warnings.join("\n"), [
          "ipn-signature-only",
          "ipn-key-only",
        ]);
      },
    );

    await t.test(
      "processes duplicate and concurrent callbacks idempotently exactly once",
      async () => {
        const duplicateScenario = await createScenario({
          cartQuantityOffset: 2,
        });
        const valId = `${TEST_PREFIX}-DUP-VAL`;
        calls.length = 0;
        mockHandler = async (call) => {
          assertValidationCall(call, valId);
          return validationResponseFor(duplicateScenario, { val_id: valId });
        };

        const first = await postForm("/payments/ipn", {
          tran_id: duplicateScenario.transactionId,
          val_id: valId,
        });
        assert.equal(first.status, 200, first.text);
        assert.equal(first.body.message, "Payment verified successfully.");
        assertNoRedirect(first);
        assert.equal(calls.length, 1);

        const second = await postForm("/payments/ipn", {
          tran_id: duplicateScenario.transactionId,
          val_id: valId,
        });
        assert.equal(second.status, 200, second.text);
        assert.equal(
          second.body.message,
          "Payment has already been verified successfully.",
        );
        assertNoRedirect(second);
        assert.equal(calls.length, 1);
        const duplicateTransaction = await getTransaction(
          duplicateScenario.transactionInternalId,
        );
        const duplicateUpdatedAt = duplicateTransaction?.updatedAt as Date;
        assert.equal(duplicateTransaction?.paymentStatus, "PAID");
        assert.equal(
          (await getOrder(duplicateScenario.orderId))?.paymentStatus,
          "PAID",
        );
        assert.equal(
          (await getOrder(duplicateScenario.orderId))?.orderStatus,
          "CONFIRMED",
        );
        assert.equal(
          await getProductStock(duplicateScenario.items[0]!.productId),
          8,
        );
        const duplicateCart = await getCartItems(duplicateScenario.customerId);
        assert.equal(duplicateCart.length, 1);
        assert.equal(duplicateCart[0]!.quantity, 2);

        // Late fail/cancel callbacks must never overwrite a verified success.
        const lateFail = await postForm("/payments/fail", {
          tran_id: duplicateScenario.transactionId,
          status: "FAILED",
        });
        assertBrowserRedirect(lateFail, "success", duplicateScenario.transactionId);
        const lateCancel = await postForm("/payments/cancel", {
          tran_id: duplicateScenario.transactionId,
          status: "CANCELLED",
        });
        assertBrowserRedirect(
          lateCancel,
          "success",
          duplicateScenario.transactionId,
        );
        assert.equal(calls.length, 1);
        const afterLate = await getTransaction(
          duplicateScenario.transactionInternalId,
        );
        assert.equal(afterLate?.paymentStatus, "PAID");
        assert.equal(
          (afterLate?.updatedAt as Date).getTime(),
          duplicateUpdatedAt.getTime(),
        );
        assert.equal(
          (await getOrder(duplicateScenario.orderId))?.paymentStatus,
          "PAID",
        );
        assert.equal(
          (await getOrder(duplicateScenario.orderId))?.orderStatus,
          "CONFIRMED",
        );
        assert.equal(
          await getProductStock(duplicateScenario.items[0]!.productId),
          8,
        );
        assert.equal(
          (await getCartItems(duplicateScenario.customerId))[0]!.quantity,
          2,
        );

        const concurrentScenario = await createScenario({
          cartQuantityOffset: 2,
          cartExtraItems: [{ quantity: 1 }],
        });
        const concurrentValId = `${TEST_PREFIX}-CONCURRENT-VAL`;
        calls.length = 0;
        let releaseProvider!: () => void;
        const providerGate = new Promise<void>((resolve) => {
          releaseProvider = resolve;
        });
        let arriveCount = 0;
        let markBothArrived!: () => void;
        const bothArrived = new Promise<void>((resolve) => {
          markBothArrived = resolve;
        });
        mockHandler = async (call) => {
          assertValidationCall(call, concurrentValId);
          arriveCount += 1;
          if (arriveCount === 2) {
            markBothArrived();
          }
          await providerGate;
          return validationResponseFor(concurrentScenario, {
            val_id: concurrentValId,
          });
        };

        const firstConcurrent = postForm("/payments/ipn", {
          tran_id: concurrentScenario.transactionId,
          val_id: concurrentValId,
        });
        const secondConcurrent = postForm("/payments/success", {
          tran_id: concurrentScenario.transactionId,
          val_id: concurrentValId,
        });
        await bothArrived;
        releaseProvider();
        const [firstConcurrentResponse, secondConcurrentResponse] =
          await Promise.all([firstConcurrent, secondConcurrent]);

        assert.equal(
          firstConcurrentResponse.status,
          200,
          firstConcurrentResponse.text,
        );
        assertNoRedirect(firstConcurrentResponse);
        assertBrowserRedirect(
          secondConcurrentResponse,
          "success",
          concurrentScenario.transactionId,
        );
        assert.equal(calls.length, 2);
        const concurrentTransaction = await getTransaction(
          concurrentScenario.transactionInternalId,
        );
        assert.equal(concurrentTransaction?.paymentStatus, "PAID");
        assert.equal(
          concurrentTransaction?.verificationStatus,
          "VERIFIED_SUCCESS",
        );
        assert.equal(
          (await getOrder(concurrentScenario.orderId))?.paymentStatus,
          "PAID",
        );
        assert.equal(
          (await getOrder(concurrentScenario.orderId))?.orderStatus,
          "CONFIRMED",
        );
        assert.equal(
          await getProductStock(concurrentScenario.items[0]!.productId),
          8,
        );
        const concurrentCart = await getCartItems(
          concurrentScenario.customerId,
        );
        assert.equal(concurrentCart.length, 2);
        assert.ok(
          concurrentCart.some(
            (item) =>
              item.productId.equals(concurrentScenario.items[0]!.productId) &&
              item.quantity === 2,
          ),
          "Concurrent duplicate success callbacks must clear ordered cart quantity only once.",
        );

        const raceScenario = await createScenario();
        const raceValId = `${TEST_PREFIX}-RACE-VAL`;
        calls.length = 0;
        let releaseRaceProvider!: () => void;
        const raceProviderGate = new Promise<void>((resolve) => {
          releaseRaceProvider = resolve;
        });
        let raceArriveCount = 0;
        let markRaceBothArrived!: () => void;
        const raceBothArrived = new Promise<void>((resolve) => {
          markRaceBothArrived = resolve;
        });
        mockHandler = async (call) => {
          raceArriveCount += 1;
          if (raceArriveCount === 2) {
            markRaceBothArrived();
          }
          await raceProviderGate;

          if (new URL(call.url).pathname.endsWith("validationserverAPI.php")) {
            assertValidationCall(call, raceValId);
            return validationResponseFor(raceScenario, { val_id: raceValId });
          }

          assertStatusCall(call, raceScenario.transactionId);
          return statusResponseFor(raceScenario, "FAILED");
        };

        const raceSuccess = postForm("/payments/success", {
          tran_id: raceScenario.transactionId,
          val_id: raceValId,
        });
        const raceFailure = postForm("/payments/fail", {
          tran_id: raceScenario.transactionId,
        });
        await raceBothArrived;
        releaseRaceProvider();
        const [raceSuccessResponse, raceFailureResponse] = await Promise.all([
          raceSuccess,
          raceFailure,
        ]);

        assert.equal(raceSuccessResponse.status, 303, raceSuccessResponse.text);
        assert.equal(raceFailureResponse.status, 303, raceFailureResponse.text);
        assert.equal(calls.length, 2);
        const raceTransaction = await getTransaction(
          raceScenario.transactionInternalId,
        );
        assert.ok(raceTransaction);
        const raceOrder = await getOrder(raceScenario.orderId);
        assert.ok(raceOrder);
        const raceStock = await getProductStock(
          raceScenario.items[0]!.productId,
        );
        const raceCart = await getCartItems(raceScenario.customerId);
        const expectedRaceResult: BrowserPaymentResult =
          raceTransaction.paymentStatus === "PAID" ? "success" : "failed";
        assertBrowserRedirect(
          raceSuccessResponse,
          expectedRaceResult,
          raceScenario.transactionId,
        );
        assertBrowserRedirect(
          raceFailureResponse,
          expectedRaceResult,
          raceScenario.transactionId,
        );

        if (raceTransaction.paymentStatus === "PAID") {
          assert.equal(
            raceTransaction.verificationStatus,
            "VERIFIED_SUCCESS",
          );
          assert.equal(raceTransaction.gatewayStatus, "VALID");
          assert.equal(raceOrder.paymentStatus, "PAID");
          assert.equal(raceOrder.orderStatus, "CONFIRMED");
          assert.equal(raceStock, 8);
          assert.deepEqual(raceCart, []);
        } else {
          assert.equal(raceTransaction.paymentStatus, "FAILED");
          assert.equal(
            raceTransaction.verificationStatus,
            "VERIFIED_FAILURE",
          );
          assert.equal(raceTransaction.gatewayStatus, "FAILED");
          assert.equal(raceOrder.paymentStatus, "FAILED");
          assert.equal(raceOrder.orderStatus, "CANCELLED");
          assert.equal(raceStock, 10);
          assert.equal(raceCart.length, 1);
          assert.equal(raceCart[0]!.quantity, 2);
        }
      },
    );

    await t.test(
      "rejects malformed payloads, unknown transactions, and query parameters without provider calls",
      async () => {
        const scenario = await createScenario();
        calls.length = 0;
        mockHandler = () => {
          throw new Error("Provider must not be called for malformed input.");
        };

        const unknownSuccess = await postForm("/payments/success", {
          tran_id: `${TEST_PREFIX}-UNKNOWN`,
          val_id: `${TEST_PREFIX}-UNKNOWN-VAL`,
        });
        assert.equal(unknownSuccess.status, 404, unknownSuccess.text);
        assert.equal(unknownSuccess.body.message, "Transaction not found.");
        assertNoRedirect(unknownSuccess);

        const unknownFailure = await postForm("/payments/fail", {
          tran_id: `${TEST_PREFIX}-UNKNOWN`,
        });
        assert.equal(unknownFailure.status, 404, unknownFailure.text);
        assertNoRedirect(unknownFailure);

        const unknownIpn = await postForm("/payments/ipn", {
          tran_id: `${TEST_PREFIX}-UNKNOWN`,
        });
        assert.equal(unknownIpn.status, 404, unknownIpn.text);
        assertNoRedirect(unknownIpn);

        const missingTranId = await postForm("/payments/success", {
          val_id: `${TEST_PREFIX}-VAL-ID`,
        });
        assert.equal(missingTranId.status, 400, missingTranId.text);
        assert.equal(missingTranId.body.message, "tran_id is required.");
        assertNoRedirect(missingTranId);

        const missingValId = await postForm("/payments/success", {
          tran_id: scenario.transactionId,
        });
        assert.equal(missingValId.status, 400, missingValId.text);
        assert.equal(missingValId.body.message, "val_id is required.");
        assertNoRedirect(missingValId);

        const repeatedTranId = await postForm(
          "/payments/fail",
          new URLSearchParams([
            ["tran_id", scenario.transactionId],
            ["tran_id", scenario.transactionId],
          ]),
        );
        assert.equal(repeatedTranId.status, 400, repeatedTranId.text);
        assert.equal(
          repeatedTranId.body.message,
          "Invalid payment callback payload.",
        );
        assertNoRedirect(repeatedTranId);

        const repeatedValId = await postForm(
          "/payments/ipn",
          new URLSearchParams([
            ["tran_id", scenario.transactionId],
            ["val_id", "a"],
            ["val_id", "b"],
          ]),
        );
        assert.equal(repeatedValId.status, 400, repeatedValId.text);
        assertNoRedirect(repeatedValId);

        const queryParameter = await postForm(
          `/payments/ipn?status=VALID`,
          { tran_id: scenario.transactionId },
        );
        assert.equal(queryParameter.status, 400, queryParameter.text);
        assertNoRedirect(queryParameter);

        const redirectQueryParameter = await postForm(
          `/payments/success?redirect_url=${encodeURIComponent("https://evil.example/phish")}`,
          {
            tran_id: scenario.transactionId,
            val_id: `${TEST_PREFIX}-QUERY-REDIRECT-VAL`,
          },
        );
        assert.equal(
          redirectQueryParameter.status,
          400,
          redirectQueryParameter.text,
        );
        assertNoRedirect(redirectQueryParameter);
        assertNoSecretsInText(redirectQueryParameter.text, ["evil.example"]);

        const emptyBody = await fetch(`${apiBase}/payments/ipn`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "",
        });
        assert.equal(emptyBody.status, 400, await emptyBody.clone().text());
        assert.equal(emptyBody.headers.get("location"), null);

        assert.equal(calls.length, 0);
        const transaction = await getTransaction(
          scenario.transactionInternalId,
        );
        assert.equal(transaction?.paymentStatus, "PENDING");
        assert.equal(transaction?.verificationStatus, undefined);
        const order = await getOrder(scenario.orderId);
        assert.equal(order?.paymentStatus, "PENDING");
        assert.equal(order?.orderStatus, "PENDING");
        assert.equal(
          await getProductStock(scenario.items[0]!.productId),
          8,
        );
        assert.equal(
          (await getCartItems(scenario.customerId))[0]!.quantity,
          2,
        );
      },
    );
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
