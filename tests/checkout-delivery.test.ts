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
const TEST_PREFIX = `checkout-${RUN_ID}`;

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
        name: `Checkout Test ${label}`,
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

function validDeliveryInfo() {
  return {
    customerName: "Checkout Test Customer",
    contactNumber: "+880 1712-345678",
    address: "House 10, Road 5, Dhanmondi, Dhaka",
  };
}

function validOrderBody(
  paymentMethod: "CASH_ON_DELIVERY" | "ONLINE_PAYMENT" = "CASH_ON_DELIVERY",
) {
  return {
    deliveryInfo: validDeliveryInfo(),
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
    description: "Temporary checkout test store",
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
    description: "Temporary checkout test product",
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

async function setStoreActive(
  storeId: ObjectId,
  isActive: boolean,
): Promise<void> {
  await db
    .collection("stores")
    .updateOne({ _id: storeId }, { $set: { isActive } });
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

async function countOrdersForCustomer(customerId: ObjectId): Promise<number> {
  return db.collection("orders").countDocuments({ customerId });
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

test("checkout and delivery address support", async (t) => {
  db = await connectToDatabase();
  await initializeDatabaseCollections(db);
  const baselineCounts = await snapshotCounts();

  const customer = await createAuthAccount("customer", "NORMAL_USER");
  const manager = await createAuthAccount("manager", "STORE_MANAGER");

  const category = await db
    .collection("categories")
    .findOne<{ _id: ObjectId }>({}, { projection: { _id: 1 } });
  assert.ok(category, "At least one category is required for checkout tests");

  const storeId = await seedStore(`${TEST_PREFIX}-store`, manager.id);
  const inactiveStoreId = await seedStore(
    `${TEST_PREFIX}-inactive-store`,
    manager.id,
  );

  const productA = await seedProduct({
    storeId,
    storeManagerId: manager.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-a`,
    regularPrice: 100,
    discountedPrice: 79.99,
    stockQuantity: 10,
    unit: "kg",
  });
  const productB = await seedProduct({
    storeId,
    storeManagerId: manager.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-b`,
    regularPrice: 45.5,
    stockQuantity: 5,
    unit: "piece",
  });
  const productOutOfStock = await seedProduct({
    storeId,
    storeManagerId: manager.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-out-of-stock`,
    regularPrice: 10,
    stockQuantity: 1,
    unit: "piece",
  });
  const productLowStock = await seedProduct({
    storeId,
    storeManagerId: manager.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-low-stock`,
    regularPrice: 20,
    stockQuantity: 2,
    unit: "piece",
  });
  const productDeleted = await seedProduct({
    storeId,
    storeManagerId: manager.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-deleted`,
    regularPrice: 15,
    stockQuantity: 5,
    unit: "piece",
  });
  const productInactiveStore = await seedProduct({
    storeId: inactiveStoreId,
    storeManagerId: manager.id,
    categoryId: category._id,
    name: `${TEST_PREFIX}-product-inactive-store`,
    regularPrice: 12,
    stockQuantity: 4,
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

  let firstOrderId = "";

  try {
    await t.test(
      "valid online payment checkout trims delivery info, calculates totals, decrements stock, and preserves cart",
      async () => {
        await addCartItem(customer.cookie, productA, 2);
        await addCartItem(customer.cookie, productB, 3);

        const response = await apiRequest("POST", "/orders", {
          cookie: customer.cookie,
          body: {
            deliveryInfo: {
              customerName: "  Ayesha Rahman  ",
              contactNumber: "  +880 1712-345678  ",
              address: "  House 10, Road 5, Dhanmondi, Dhaka  ",
            },
            paymentMethod: "ONLINE_PAYMENT",
          },
        });
        assert.equal(response.status, 201, response.text);
        assert.equal(response.body.status, "success");
        assert.equal(response.body.message, "Order created successfully.");

        const order = response.body.data;
        firstOrderId = order._id;
        createdOrderIds.push(new ObjectId(order._id));

        assert.match(
          order.orderNumber,
          /^GB-\d{8}-[0-9A-F]{8}$/,
          `Unexpected order number: ${order.orderNumber}`,
        );
        assert.equal(order.customerId, customer.id.toHexString());
        assert.equal(order.storeId, storeId.toHexString());
        assert.equal(order.storeManagerId, manager.id.toHexString());
        assert.deepEqual(order.deliveryInfo, {
          customerName: "Ayesha Rahman",
          contactNumber: "+880 1712-345678",
          address: "House 10, Road 5, Dhanmondi, Dhaka",
        });
        assert.equal(order.items.length, 2);

        const itemA = order.items.find(
          (item: any) => item.productId === productA.toHexString(),
        );
        const itemB = order.items.find(
          (item: any) => item.productId === productB.toHexString(),
        );
        assert.ok(itemA, "Expected product A in order items");
        assert.ok(itemB, "Expected product B in order items");
        assert.equal(itemA.price, 79.99);
        assert.equal(itemA.quantity, 2);
        assert.equal(itemA.unit, "kg");
        assert.equal(itemB.price, 45.5);
        assert.equal(itemB.quantity, 3);
        assert.equal(itemB.unit, "piece");

        assert.equal(order.subtotal, 296.48);
        assert.equal(order.discount, 0);
        assert.equal(order.deliveryCharge, 0);
        assert.equal(order.totalPayable, 296.48);
        assert.equal(order.paymentMethod, "ONLINE_PAYMENT");
        assert.equal(order.paymentStatus, "PENDING");
        assert.equal(order.orderStatus, "PENDING");

        assert.equal(await getProductStock(productA), 8);
        assert.equal(await getProductStock(productB), 2);

        const storedOrder = await db
          .collection("orders")
          .findOne<Record<string, any>>({ _id: new ObjectId(order._id) });
        assert.ok(storedOrder, "Expected order document to be stored");
        assert.deepEqual(storedOrder.deliveryInfo, order.deliveryInfo);
        assert.equal(storedOrder.subtotal, 296.48);
        assert.equal(storedOrder.discount, 0);
        assert.equal(storedOrder.deliveryCharge, 0);
        assert.equal(storedOrder.totalPayable, 296.48);
        assert.equal(storedOrder.paymentStatus, "PENDING");
        assert.equal(storedOrder.orderStatus, "PENDING");

        const cart = await apiRequest("GET", "/cart", {
          cookie: customer.cookie,
        });
        assert.equal(cart.status, 200, cart.text);
        assert.equal(cart.body.data.items.length, 2);
        const cartItemA = cart.body.data.items.find(
          (item: any) => item.productId === productA.toHexString(),
        );
        const cartItemB = cart.body.data.items.find(
          (item: any) => item.productId === productB.toHexString(),
        );
        assert.ok(cartItemA, "Expected product A to remain in the cart");
        assert.ok(cartItemB, "Expected product B to remain in the cart");
        assert.equal(cartItemA.quantity, 2);
        assert.equal(cartItemB.quantity, 3);
        assert.equal(cart.body.data.totalQuantity, 5);
        assert.equal(cart.body.data.subtotal, 296.48);

        const storedCart = await db
          .collection("carts")
          .findOne<Record<string, any>>({ customerId: customer.id });
        assert.ok(storedCart, "Expected cart document to remain stored");
        assert.equal(storedCart.items.length, 2);
        const storedItemA = storedCart.items.find(
          (item: any) =>
            item.productId instanceof ObjectId &&
            item.productId.equals(productA),
        );
        const storedItemB = storedCart.items.find(
          (item: any) =>
            item.productId instanceof ObjectId &&
            item.productId.equals(productB),
        );
        assert.ok(storedItemA, "Expected product A in the stored cart");
        assert.ok(storedItemB, "Expected product B in the stored cart");
        assert.equal(storedItemA.quantity, 2);
        assert.equal(storedItemB.quantity, 3);

        await removeCartItem(customer.cookie, productA);
        await removeCartItem(customer.cookie, productB);
      },
    );

    await t.test(
      "delivery information remains an order snapshot after profile changes",
      async () => {
        assert.ok(firstOrderId, "Expected a previously created order");

        await db.collection("user").updateOne(
          { _id: customer.id },
          {
            $set: {
              name: "Updated Profile Name",
              phone: "+880 1999-000000",
              address: "Completely Different Profile Address, Dhaka",
            },
          },
        );

        const detail = await apiRequest("GET", `/orders/${firstOrderId}`, {
          cookie: customer.cookie,
        });
        assert.equal(detail.status, 200, detail.text);
        assert.deepEqual(detail.body.data.deliveryInfo, {
          customerName: "Ayesha Rahman",
          contactNumber: "+880 1712-345678",
          address: "House 10, Road 5, Dhanmondi, Dhaka",
        });
        assert.equal(detail.body.data.totalPayable, 296.48);
        assert.equal(detail.body.data.paymentStatus, "PENDING");
      },
    );

    await t.test(
      "cash on delivery order stays PENDING, keeps its own delivery snapshot, and clears cart",
      async () => {
        await addCartItem(customer.cookie, productB, 1);

        const response = await apiRequest("POST", "/orders", {
          cookie: customer.cookie,
          body: {
            deliveryInfo: {
              customerName: "Ayesha Rahman",
              contactNumber: "01712345678",
              address: "Gulshan 2, Dhaka",
            },
            paymentMethod: "CASH_ON_DELIVERY",
          },
        });
        assert.equal(response.status, 201, response.text);
        const order = response.body.data;
        createdOrderIds.push(new ObjectId(order._id));

        assert.equal(order.paymentMethod, "CASH_ON_DELIVERY");
        assert.equal(order.paymentStatus, "PENDING");
        assert.equal(order.orderStatus, "PENDING");
        assert.deepEqual(order.deliveryInfo, {
          customerName: "Ayesha Rahman",
          contactNumber: "01712345678",
          address: "Gulshan 2, Dhaka",
        });
        assert.equal(order.subtotal, 45.5);
        assert.equal(order.discount, 0);
        assert.equal(order.deliveryCharge, 0);
        assert.equal(order.totalPayable, 45.5);
        assert.equal(await getProductStock(productB), 1);

        const cart = await apiRequest("GET", "/cart", {
          cookie: customer.cookie,
        });
        assert.equal(cart.status, 200, cart.text);
        assert.deepEqual(cart.body.data.items, []);
        assert.equal(cart.body.data.totalQuantity, 0);
        assert.equal(cart.body.data.subtotal, 0);

        const storedCart = await db
          .collection("carts")
          .findOne<Record<string, any>>({ customerId: customer.id });
        assert.ok(storedCart, "Expected cart document to remain stored");
        assert.deepEqual(storedCart.items, []);

        const firstOrder = await apiRequest("GET", `/orders/${firstOrderId}`, {
          cookie: customer.cookie,
        });
        assert.equal(firstOrder.status, 200, firstOrder.text);
        assert.equal(
          firstOrder.body.data.deliveryInfo.address,
          "House 10, Road 5, Dhanmondi, Dhaka",
        );
        assert.equal(
          firstOrder.body.data.deliveryInfo.contactNumber,
          "+880 1712-345678",
        );
      },
    );

    await t.test(
      "invalid delivery information and client-supplied totals are rejected without side effects",
      async () => {
        await addCartItem(customer.cookie, productA, 1);

        const ordersBefore = await countOrdersForCustomer(customer.id);
        const stockBefore = await getProductStock(productA);

        const withoutDeliveryField = (field: string) => {
          const delivery: Record<string, unknown> = validDeliveryInfo();
          delete delivery[field];
          return {
            deliveryInfo: delivery,
            paymentMethod: "CASH_ON_DELIVERY",
          };
        };

        const badCases: Array<{ label: string; body: unknown }> = [
          {
            label: "missing deliveryInfo",
            body: { paymentMethod: "CASH_ON_DELIVERY" },
          },
          {
            label: "null deliveryInfo",
            body: { deliveryInfo: null, paymentMethod: "CASH_ON_DELIVERY" },
          },
          {
            label: "array deliveryInfo",
            body: { deliveryInfo: [], paymentMethod: "CASH_ON_DELIVERY" },
          },
          {
            label: "string deliveryInfo",
            body: {
              deliveryInfo: "House 10, Road 5",
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "missing customerName",
            body: withoutDeliveryField("customerName"),
          },
          {
            label: "missing contactNumber",
            body: withoutDeliveryField("contactNumber"),
          },
          {
            label: "missing address",
            body: withoutDeliveryField("address"),
          },
          {
            label: "blank customerName",
            body: {
              deliveryInfo: {
                ...validDeliveryInfo(),
                customerName: "   ",
              },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "blank contactNumber",
            body: {
              deliveryInfo: {
                ...validDeliveryInfo(),
                contactNumber: "   ",
              },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "blank address",
            body: {
              deliveryInfo: { ...validDeliveryInfo(), address: "   " },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "non-string customerName",
            body: {
              deliveryInfo: { ...validDeliveryInfo(), customerName: 123 },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "non-string contactNumber",
            body: {
              deliveryInfo: { ...validDeliveryInfo(), contactNumber: 123 },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "non-string address",
            body: {
              deliveryInfo: { ...validDeliveryInfo(), address: 123 },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "customerName longer than 150 characters",
            body: {
              deliveryInfo: {
                ...validDeliveryInfo(),
                customerName: "a".repeat(151),
              },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "contactNumber longer than 30 characters",
            body: {
              deliveryInfo: {
                ...validDeliveryInfo(),
                contactNumber: "1".repeat(31),
              },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "address longer than 500 characters",
            body: {
              deliveryInfo: { ...validDeliveryInfo(), address: "a".repeat(501) },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "too-short contactNumber",
            body: {
              deliveryInfo: { ...validDeliveryInfo(), contactNumber: "1234" },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "alphabetic contactNumber",
            body: {
              deliveryInfo: {
                ...validDeliveryInfo(),
                contactNumber: "abc12345",
              },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "punctuation-only contactNumber",
            body: {
              deliveryInfo: { ...validDeliveryInfo(), contactNumber: "+++++" },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "contactNumber containing a newline",
            body: {
              deliveryInfo: {
                ...validDeliveryInfo(),
                contactNumber: "12345\n67890",
              },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "unexpected deliveryInfo field",
            body: {
              deliveryInfo: {
                ...validDeliveryInfo(),
                email: "customer@example.com",
              },
              paymentMethod: "CASH_ON_DELIVERY",
            },
          },
          {
            label: "missing paymentMethod",
            body: { deliveryInfo: validDeliveryInfo() },
          },
          {
            label: "invalid paymentMethod",
            body: {
              deliveryInfo: validDeliveryInfo(),
              paymentMethod: "CARD",
            },
          },
          {
            label: "non-object request body",
            body: [],
          },
        ];

        for (const extraField of [
          "items",
          "subtotal",
          "discount",
          "deliveryCharge",
          "totalPayable",
          "price",
          "stockQuantity",
          "customerId",
          "storeId",
          "paymentStatus",
          "orderStatus",
        ]) {
          badCases.push({
            label: `unexpected top-level field ${extraField}`,
            body: {
              ...validOrderBody(),
              [extraField]:
                extraField === "items" ? [] : "client-supplied-value",
            },
          });
        }

        for (const badCase of badCases) {
          const response = await apiRequest("POST", "/orders", {
            cookie: customer.cookie,
            body: badCase.body,
          });
          assert.equal(
            response.status,
            400,
            `${badCase.label}: ${response.status} ${response.text}`,
          );
          assert.equal(
            response.body?.status,
            "error",
            `${badCase.label}: expected error envelope`,
          );
        }

        const queryResponse = await apiRequest(
          "POST",
          `/orders?customerId=${customer.id.toHexString()}`,
          { cookie: customer.cookie, body: validOrderBody() },
        );
        assert.equal(queryResponse.status, 400, queryResponse.text);

        assert.equal(
          await countOrdersForCustomer(customer.id),
          ordersBefore,
          "Rejected checkout attempts must not create orders",
        );
        assert.equal(
          await getProductStock(productA),
          stockBefore,
          "Rejected checkout attempts must not change stock",
        );

        const cart = await apiRequest("GET", "/cart", {
          cookie: customer.cookie,
        });
        assert.equal(cart.status, 200, cart.text);
        assert.equal(cart.body.data.items.length, 1);
        assert.equal(cart.body.data.items[0].productId, productA.toHexString());
        assert.equal(cart.body.data.items[0].quantity, 1);

        await removeCartItem(customer.cookie, productA);
      },
    );

    await t.test(
      "unavailable and out-of-stock products are rejected without creating orders",
      async () => {
        const ordersBefore = await countOrdersForCustomer(customer.id);

        // Out of stock after the item was added to the cart.
        await addCartItem(customer.cookie, productOutOfStock, 1);
        await setProductStock(productOutOfStock, 0);
        const outOfStockResponse = await apiRequest("POST", "/orders", {
          cookie: customer.cookie,
          body: validOrderBody(),
        });
        assert.equal(outOfStockResponse.status, 409, outOfStockResponse.text);
        assert.equal(outOfStockResponse.body.message, "Product is out of stock.");
        assert.equal(await getProductStock(productOutOfStock), 0);
        assert.equal(
          await countOrdersForCustomer(customer.id),
          ordersBefore,
        );
        const cartWithOutOfStockItem = await db
          .collection("carts")
          .findOne<Record<string, any>>({ customerId: customer.id });
        assert.ok(
          cartWithOutOfStockItem?.items?.some(
            (item: any) =>
              item.productId instanceof ObjectId &&
              item.productId.equals(productOutOfStock),
          ),
          "Cart item must remain when checkout is rejected",
        );
        await removeCartItem(customer.cookie, productOutOfStock);

        // Insufficient stock after the item was added to the cart.
        await addCartItem(customer.cookie, productLowStock, 2);
        await setProductStock(productLowStock, 1);
        const insufficientResponse = await apiRequest("POST", "/orders", {
          cookie: customer.cookie,
          body: validOrderBody(),
        });
        assert.equal(
          insufficientResponse.status,
          409,
          insufficientResponse.text,
        );
        assert.match(
          insufficientResponse.body.message,
          /Insufficient stock for/,
        );
        assert.match(insufficientResponse.body.message, /Only 1 unit\(s\) available/);
        assert.equal(await getProductStock(productLowStock), 1);
        assert.equal(
          await countOrdersForCustomer(customer.id),
          ordersBefore,
        );
        await removeCartItem(customer.cookie, productLowStock);

        // Product removed after being added to the cart.
        await addCartItem(customer.cookie, productDeleted, 1);
        await db.collection("products").deleteOne({ _id: productDeleted });
        const deletedProductResponse = await apiRequest("POST", "/orders", {
          cookie: customer.cookie,
          body: validOrderBody(),
        });
        assert.equal(
          deletedProductResponse.status,
          404,
          deletedProductResponse.text,
        );
        assert.equal(deletedProductResponse.body.message, "Product not found.");
        assert.equal(
          await countOrdersForCustomer(customer.id),
          ordersBefore,
        );
        const cartWithDeletedProduct = await db
          .collection("carts")
          .findOne<Record<string, any>>({ customerId: customer.id });
        assert.ok(
          cartWithDeletedProduct?.items?.some(
            (item: any) =>
              item.productId instanceof ObjectId &&
              item.productId.equals(productDeleted),
          ),
          "Cart item must remain when its product no longer exists",
        );
        await removeCartItem(customer.cookie, productDeleted);

        // Store deactivated after the item was added to the cart.
        await addCartItem(customer.cookie, productInactiveStore, 1);
        await setStoreActive(inactiveStoreId, false);
        const inactiveStoreResponse = await apiRequest("POST", "/orders", {
          cookie: customer.cookie,
          body: validOrderBody(),
        });
        assert.equal(
          inactiveStoreResponse.status,
          404,
          inactiveStoreResponse.text,
        );
        assert.equal(
          inactiveStoreResponse.body.message,
          "Product is not available because its store is inactive.",
        );
        assert.equal(await getProductStock(productInactiveStore), 4);
        assert.equal(
          await countOrdersForCustomer(customer.id),
          ordersBefore,
        );
        await removeCartItem(customer.cookie, productInactiveStore);
        await setStoreActive(inactiveStoreId, true);

        // Empty cart is rejected only after all item validation passes.
        const emptyCartResponse = await apiRequest("POST", "/orders", {
          cookie: customer.cookie,
          body: validOrderBody(),
        });
        assert.equal(emptyCartResponse.status, 400, emptyCartResponse.text);
        assert.equal(emptyCartResponse.body.message, "Cart is empty.");
        assert.equal(
          await countOrdersForCustomer(customer.id),
          ordersBefore,
        );
      },
    );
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
