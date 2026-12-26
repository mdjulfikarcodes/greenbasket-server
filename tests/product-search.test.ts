import assert from "node:assert/strict";
import test from "node:test";
import type { Server } from "node:http";

import { ObjectId, type Db } from "mongodb";

import { app } from "../src/app.js";
import {
  closeDatabaseConnection,
  connectToDatabase,
} from "../src/config/db.js";
import { initializeDatabaseCollections } from "../src/models/index.js";

const RUN_ID = `${Date.now()}`;
const TEST_PREFIX = `productsearch-${RUN_ID}`;

let db: Db;
let server: Server;
let apiBase = "";

const createdProductIds: ObjectId[] = [];
const createdStoreIds: ObjectId[] = [];
const createdCategoryIds: ObjectId[] = [];

interface ApiResult {
  status: number;
  body: any;
  text: string;
}

async function apiRequest(method: string, path: string): Promise<ApiResult> {
  const response = await fetch(`${apiBase}${path}`, { method });
  const text = await response.text();
  let body: any = null;

  try {
    body = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  return { status: response.status, body, text };
}

function productNames(result: ApiResult): string[] {
  return result.body.data.map((product: any) => product.productName);
}

async function snapshotCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const name of ["categories", "stores", "products"]) {
    counts[name] = await db.collection(name).countDocuments();
  }
  return counts;
}

async function cleanup(): Promise<void> {
  if (!db) return;
  await db
    .collection("products")
    .deleteMany({ _id: { $in: createdProductIds } });
  await db
    .collection("stores")
    .deleteMany({ _id: { $in: createdStoreIds } });
  await db
    .collection("categories")
    .deleteMany({ _id: { $in: createdCategoryIds } });
}

test("product search, filtering, sorting, and pagination APIs", async (t) => {
  db = await connectToDatabase();
  await initializeDatabaseCollections(db);
  const baselineCounts = await snapshotCounts();

  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  apiBase = `http://127.0.0.1:${address.port}/api`;

  try {
    const managerId = new ObjectId();
    const categoryAId = new ObjectId();
    const categoryBId = new ObjectId();
    const activeStoreId = new ObjectId();
    const inactiveStoreId = new ObjectId();
    createdCategoryIds.push(categoryAId, categoryBId);
    createdStoreIds.push(activeStoreId, inactiveStoreId);

    const baseTime = new Date("2026-01-01T00:00:00.000Z").getTime();
    const timestamp = (seconds: number) => {
      const date = new Date(baseTime + seconds * 1_000);
      return { createdAt: date, updatedAt: date };
    };

    await db.collection("categories").insertMany([
      {
        _id: categoryAId,
        categoryName: `${TEST_PREFIX} Fruits`,
        description: "Temporary product search test category A",
        imageUrl: "https://example.com/category-a.jpg",
        ...timestamp(0),
      },
      {
        _id: categoryBId,
        categoryName: `${TEST_PREFIX} Vegetables`,
        description: "Temporary product search test category B",
        imageUrl: "https://example.com/category-b.jpg",
        ...timestamp(0),
      },
    ]);

    await db.collection("stores").insertMany([
      {
        _id: activeStoreId,
        storeName: `${TEST_PREFIX} Active Store`,
        description: "Temporary active store",
        address: "Temporary product search address",
        contactNumber: "+880 1700-000000",
        email: `${TEST_PREFIX}-active@example.com`,
        storeManagerId: managerId,
        isActive: true,
        ...timestamp(0),
      },
      {
        _id: inactiveStoreId,
        storeName: `${TEST_PREFIX} Inactive Store`,
        description: "Temporary inactive store",
        address: "Temporary product search address",
        contactNumber: "+880 1700-000001",
        email: `${TEST_PREFIX}-inactive@example.com`,
        storeManagerId: managerId,
        isActive: false,
        ...timestamp(0),
      },
    ]);

    const seedProducts = [
      {
        key: "organic-apples",
        productName: "Test Organic Apples",
        description: "Fresh red apples from the temporary test catalog",
        regularPrice: 100,
        discountedPrice: 80,
        stockQuantity: 10,
        categoryId: categoryAId,
        storeId: activeStoreId,
        seconds: 1,
      },
      {
        key: "banana-bunch",
        productName: "Test Banana Bunch",
        description: "Ripe bananas",
        regularPrice: 50,
        stockQuantity: 0,
        categoryId: categoryAId,
        storeId: activeStoreId,
        seconds: 2,
      },
      {
        key: "apple-juice",
        productName: "Test Apple Juice",
        description: "Bottled apple juice",
        regularPrice: 200,
        discountedPrice: 150,
        stockQuantity: 5,
        categoryId: categoryAId,
        storeId: activeStoreId,
        seconds: 3,
      },
      {
        key: "carrot-fresh",
        productName: "Test Carrot Fresh",
        description: "Crunchy carrots",
        regularPrice: 30,
        stockQuantity: 20,
        categoryId: categoryAId,
        storeId: activeStoreId,
        seconds: 4,
      },
      {
        key: "grapes",
        productName: "Test Grapes",
        description: "Sweet green grapes",
        regularPrice: 120,
        stockQuantity: 0,
        categoryId: categoryAId,
        storeId: activeStoreId,
        seconds: 5,
      },
      {
        key: "green-apple",
        productName: "Test Green Apple",
        description: "Crisp green apples",
        regularPrice: 90,
        discountedPrice: 60,
        stockQuantity: 2,
        categoryId: categoryAId,
        storeId: activeStoreId,
        seconds: 6,
      },
      {
        key: "mango-description",
        productName: "Test Mango Description",
        description: "This description mentions apple but not the product name",
        regularPrice: 70,
        stockQuantity: 9,
        categoryId: categoryAId,
        storeId: activeStoreId,
        seconds: 7,
      },
      {
        key: "broccoli",
        productName: "Test Broccoli",
        description: "Fresh broccoli in the second category",
        regularPrice: 300,
        stockQuantity: 4,
        categoryId: categoryBId,
        storeId: activeStoreId,
        seconds: 8,
      },
      {
        key: "inactive-store-apple",
        productName: "Test Apple Inactive Store",
        description: "Product belonging to an inactive store",
        regularPrice: 10,
        stockQuantity: 1,
        categoryId: categoryAId,
        storeId: inactiveStoreId,
        seconds: 9,
      },
    ];

    await db.collection("products").insertMany(
      seedProducts.map((seed) => {
        const _id = new ObjectId();
        createdProductIds.push(_id);
        return {
          _id,
          productName: seed.productName,
          description: seed.description,
          imageUrl: "https://example.com/test-product.jpg",
          categoryId: seed.categoryId,
          storeId: seed.storeId,
          storeManagerId: managerId,
          regularPrice: seed.regularPrice,
          ...(seed.discountedPrice !== undefined
            ? { discountedPrice: seed.discountedPrice }
            : {}),
          unit: "piece",
          stockQuantity: seed.stockQuantity,
          ...timestamp(seed.seconds),
        };
      }),
    );

    const categoryPath = `/products?storeId=${activeStoreId.toHexString()}&categoryId=${categoryAId.toHexString()}`;
    const storePath = `/products?storeId=${activeStoreId.toHexString()}`;

    await t.test("preserves default listing, category filtering, and response shape", async () => {
      const defaultListing = await apiRequest("GET", categoryPath);
      assert.equal(defaultListing.status, 200, defaultListing.text);
      assert.equal(defaultListing.body.status, "success");
      assert.deepEqual(defaultListing.body.pagination, {
        total: 7,
        page: 1,
        limit: 12,
        totalPages: 1,
      });
      assert.deepEqual(productNames(defaultListing), [
        "Test Mango Description",
        "Test Green Apple",
        "Test Grapes",
        "Test Carrot Fresh",
        "Test Apple Juice",
        "Test Banana Bunch",
        "Test Organic Apples",
      ]);

      const first = defaultListing.body.data[0];
      assert.equal(first.category.categoryName, `${TEST_PREFIX} Fruits`);
      assert.equal(first.store.storeName, `${TEST_PREFIX} Active Store`);
      assert.equal("effectivePrice" in first, false);
      assert.equal(first.productName, "Test Mango Description");

      const categoryB = await apiRequest(
        "GET",
        `/products?storeId=${activeStoreId.toHexString()}&categoryId=${categoryBId.toHexString()}`,
      );
      assert.equal(categoryB.status, 200, categoryB.text);
      assert.equal(categoryB.body.pagination.total, 1);
      assert.deepEqual(productNames(categoryB), ["Test Broccoli"]);

      const publicDefault = await apiRequest("GET", "/products?limit=100");
      assert.equal(publicDefault.status, 200, publicDefault.text);
      assert.equal(publicDefault.body.status, "success");
      assert.equal(
        productNames(publicDefault).includes("Test Apple Inactive Store"),
        false,
      );
      assert.equal(publicDefault.body.data.length, publicDefault.body.pagination.total);
      assert.equal(publicDefault.body.pagination.limit, 100);

      const customLimit = await apiRequest("GET", `${storePath}&limit=5`);
      assert.equal(customLimit.status, 200, customLimit.text);
      assert.deepEqual(customLimit.body.pagination, {
        total: 8,
        page: 1,
        limit: 5,
        totalPages: 2,
      });
      assert.equal(customLimit.body.data.length, 5);
    });

    await t.test("searches keywords by product name only and case-insensitively", async () => {
      const search = await apiRequest("GET", `${storePath}&search=apple`);
      assert.equal(search.status, 200, search.text);
      assert.deepEqual(search.body.pagination, {
        total: 3,
        page: 1,
        limit: 12,
        totalPages: 1,
      });
      assert.deepEqual(productNames(search), [
        "Test Green Apple",
        "Test Apple Juice",
        "Test Organic Apples",
      ]);

      const upperCase = await apiRequest(
        "GET",
        `${storePath}&search=${encodeURIComponent("  APPLE  ")}`,
      );
      assert.equal(upperCase.status, 200, upperCase.text);
      assert.deepEqual(productNames(upperCase), productNames(search));

      const regexCharacters = await apiRequest(
        "GET",
        `${storePath}&search=${encodeURIComponent("(apple")}`,
      );
      assert.equal(regexCharacters.status, 200, regexCharacters.text);
      assert.equal(regexCharacters.body.pagination.total, 0);
      assert.deepEqual(regexCharacters.body.data, []);
    });

    await t.test("filters by effective price range with inclusive bounds", async () => {
      const range = await apiRequest(
        "GET",
        `${storePath}&minPrice=60&maxPrice=120`,
      );
      assert.equal(range.status, 200, range.text);
      assert.deepEqual(range.body.pagination, {
        total: 4,
        page: 1,
        limit: 12,
        totalPages: 1,
      });
      assert.deepEqual(productNames(range), [
        "Test Mango Description",
        "Test Green Apple",
        "Test Grapes",
        "Test Organic Apples",
      ]);

      const minOnly = await apiRequest("GET", `${storePath}&minPrice=300`);
      assert.equal(minOnly.status, 200, minOnly.text);
      assert.deepEqual(productNames(minOnly), ["Test Broccoli"]);

      const maxOnly = await apiRequest("GET", `${storePath}&maxPrice=50`);
      assert.equal(maxOnly.status, 200, maxOnly.text);
      assert.deepEqual(productNames(maxOnly), [
        "Test Carrot Fresh",
        "Test Banana Bunch",
      ]);

      const discountedOutOfRange = await apiRequest(
        "GET",
        `${storePath}&minPrice=95&maxPrice=100`,
      );
      assert.equal(discountedOutOfRange.status, 200, discountedOutOfRange.text);
      assert.equal(discountedOutOfRange.body.pagination.total, 0);
      assert.deepEqual(discountedOutOfRange.body.data, []);
    });

    await t.test("filters by stock availability", async () => {
      const inStock = await apiRequest(
        "GET",
        `${storePath}&availability=in_stock`,
      );
      assert.equal(inStock.status, 200, inStock.text);
      assert.equal(inStock.body.pagination.total, 6);
      assert.deepEqual(productNames(inStock), [
        "Test Broccoli",
        "Test Mango Description",
        "Test Green Apple",
        "Test Carrot Fresh",
        "Test Apple Juice",
        "Test Organic Apples",
      ]);

      const outOfStock = await apiRequest(
        "GET",
        `${storePath}&availability=out_of_stock`,
      );
      assert.equal(outOfStock.status, 200, outOfStock.text);
      assert.deepEqual(productNames(outOfStock), [
        "Test Grapes",
        "Test Banana Bunch",
      ]);

      const availableAlias = await apiRequest(
        "GET",
        `${storePath}&availability=available`,
      );
      assert.equal(availableAlias.status, 200, availableAlias.text);
      assert.equal(availableAlias.body.pagination.total, 6);

      const unavailableAlias = await apiRequest(
        "GET",
        `${storePath}&availability=unavailable`,
      );
      assert.equal(unavailableAlias.status, 200, unavailableAlias.text);
      assert.equal(unavailableAlias.body.pagination.total, 2);
    });

    await t.test("sorts by newest and effective price in both directions", async () => {
      const newest = await apiRequest("GET", `${storePath}&sort=newest`);
      assert.equal(newest.status, 200, newest.text);
      assert.deepEqual(productNames(newest), [
        "Test Broccoli",
        "Test Mango Description",
        "Test Green Apple",
        "Test Grapes",
        "Test Carrot Fresh",
        "Test Apple Juice",
        "Test Banana Bunch",
        "Test Organic Apples",
      ]);

      const priceAsc = await apiRequest("GET", `${storePath}&sort=price_asc`);
      assert.equal(priceAsc.status, 200, priceAsc.text);
      assert.deepEqual(productNames(priceAsc), [
        "Test Carrot Fresh",
        "Test Banana Bunch",
        "Test Green Apple",
        "Test Mango Description",
        "Test Organic Apples",
        "Test Grapes",
        "Test Apple Juice",
        "Test Broccoli",
      ]);
      assert.equal("effectivePrice" in priceAsc.body.data[0], false);

      const priceDesc = await apiRequest("GET", `${storePath}&sort=price_desc`);
      assert.equal(priceDesc.status, 200, priceDesc.text);
      assert.deepEqual(productNames(priceDesc), [
        "Test Broccoli",
        "Test Apple Juice",
        "Test Grapes",
        "Test Organic Apples",
        "Test Mango Description",
        "Test Green Apple",
        "Test Banana Bunch",
        "Test Carrot Fresh",
      ]);

      const aliasAsc = await apiRequest(
        "GET",
        `${storePath}&sort=price-low-to-high`,
      );
      assert.equal(aliasAsc.status, 200, aliasAsc.text);
      assert.deepEqual(productNames(aliasAsc), productNames(priceAsc));

      const aliasDesc = await apiRequest(
        "GET",
        `${storePath}&sort=price-high-to-low`,
      );
      assert.equal(aliasDesc.status, 200, aliasDesc.text);
      assert.deepEqual(productNames(aliasDesc), productNames(priceDesc));
    });

    await t.test("combines search, category, availability, price, and sort filters", async () => {
      const combined = await apiRequest(
        "GET",
        `${categoryPath}&search=apple&availability=in_stock&minPrice=60&maxPrice=100&sort=price_asc`,
      );
      assert.equal(combined.status, 200, combined.text);
      assert.deepEqual(combined.body.pagination, {
        total: 2,
        page: 1,
        limit: 12,
        totalPages: 1,
      });
      assert.deepEqual(productNames(combined), [
        "Test Green Apple",
        "Test Organic Apples",
      ]);

      const combinedEmpty = await apiRequest(
        "GET",
        `${categoryPath}&search=apple&availability=out_of_stock`,
      );
      assert.equal(combinedEmpty.status, 200, combinedEmpty.text);
      assert.equal(combinedEmpty.body.pagination.total, 0);
      assert.deepEqual(combinedEmpty.body.data, []);
    });

    await t.test("paginates with accurate metadata for every sort and filters", async () => {
      const page1 = await apiRequest(
        "GET",
        `${categoryPath}&sort=price_asc&page=1&limit=3`,
      );
      assert.equal(page1.status, 200, page1.text);
      assert.deepEqual(page1.body.pagination, {
        total: 7,
        page: 1,
        limit: 3,
        totalPages: 3,
      });
      assert.deepEqual(productNames(page1), [
        "Test Carrot Fresh",
        "Test Banana Bunch",
        "Test Green Apple",
      ]);

      const page2 = await apiRequest(
        "GET",
        `${categoryPath}&sort=price_asc&page=2&limit=3`,
      );
      assert.equal(page2.status, 200, page2.text);
      assert.deepEqual(page2.body.pagination, {
        total: 7,
        page: 2,
        limit: 3,
        totalPages: 3,
      });
      assert.deepEqual(productNames(page2), [
        "Test Mango Description",
        "Test Organic Apples",
        "Test Grapes",
      ]);

      const page3 = await apiRequest(
        "GET",
        `${categoryPath}&sort=price_asc&page=3&limit=3`,
      );
      assert.equal(page3.status, 200, page3.text);
      assert.deepEqual(productNames(page3), ["Test Apple Juice"]);

      const outOfRange = await apiRequest(
        "GET",
        `${categoryPath}&sort=price_asc&page=4&limit=3`,
      );
      assert.equal(outOfRange.status, 200, outOfRange.text);
      assert.deepEqual(outOfRange.body.pagination, {
        total: 7,
        page: 4,
        limit: 3,
        totalPages: 3,
      });
      assert.deepEqual(outOfRange.body.data, []);

      const priceDescPage2 = await apiRequest(
        "GET",
        `${storePath}&sort=price_desc&page=2&limit=2`,
      );
      assert.equal(priceDescPage2.status, 200, priceDescPage2.text);
      assert.deepEqual(priceDescPage2.body.pagination, {
        total: 8,
        page: 2,
        limit: 2,
        totalPages: 4,
      });
      assert.deepEqual(productNames(priceDescPage2), [
        "Test Grapes",
        "Test Organic Apples",
      ]);

      const searchPage1 = await apiRequest(
        "GET",
        `${storePath}&search=apple&sort=price_asc&page=1&limit=2`,
      );
      assert.equal(searchPage1.status, 200, searchPage1.text);
      assert.deepEqual(searchPage1.body.pagination, {
        total: 3,
        page: 1,
        limit: 2,
        totalPages: 2,
      });
      assert.deepEqual(productNames(searchPage1), [
        "Test Green Apple",
        "Test Organic Apples",
      ]);

      const searchPage2 = await apiRequest(
        "GET",
        `${storePath}&search=apple&sort=price_asc&page=2&limit=2`,
      );
      assert.equal(searchPage2.status, 200, searchPage2.text);
      assert.deepEqual(productNames(searchPage2), ["Test Apple Juice"]);
    });

    await t.test("returns empty results with accurate pagination metadata", async () => {
      const noneSearch = await apiRequest(
        "GET",
        `${storePath}&search=nonexistentkeyword`,
      );
      assert.equal(noneSearch.status, 200, noneSearch.text);
      assert.deepEqual(noneSearch.body.pagination, {
        total: 0,
        page: 1,
        limit: 12,
        totalPages: 0,
      });
      assert.deepEqual(noneSearch.body.data, []);

      const nonePrice = await apiRequest("GET", `${storePath}&minPrice=10000`);
      assert.equal(nonePrice.status, 200, nonePrice.text);
      assert.equal(nonePrice.body.pagination.total, 0);
      assert.equal(nonePrice.body.pagination.totalPages, 0);

      const missingCategory = await apiRequest(
        "GET",
        `${storePath}&categoryId=${new ObjectId().toHexString()}`,
      );
      assert.equal(missingCategory.status, 200, missingCategory.text);
      assert.equal(missingCategory.body.pagination.total, 0);

      const inactiveStore = await apiRequest(
        "GET",
        `/products?storeId=${inactiveStoreId.toHexString()}`,
      );
      assert.equal(inactiveStore.status, 200, inactiveStore.text);
      assert.deepEqual(inactiveStore.body.pagination, {
        total: 0,
        page: 1,
        limit: 12,
        totalPages: 0,
      });
      assert.deepEqual(inactiveStore.body.data, []);
    });

    await t.test("rejects invalid search, filter, sort, and pagination queries", async () => {
      const oversizedSearch = "a".repeat(201);
      const invalidQueries = [
        "search=",
        `search=${oversizedSearch}`,
        "categoryId=not-an-id",
        "storeId=not-an-id",
        "minPrice=-1",
        "minPrice=abc",
        "minPrice=",
        "maxPrice=abc",
        "minPrice=100&maxPrice=50",
        "availability=unknown",
        "sort=popular",
        "sort=",
        "page=0",
        "page=abc",
        "page=1.5",
        "limit=0",
        "limit=101",
        "limit=abc",
        "sort=price_asc&sort=price_desc",
        "search=apple&search=banana",
        "sortBy=price_asc",
        "unknown=value",
      ];

      for (const query of invalidQueries) {
        const result = await apiRequest("GET", `/products?${query}`);
        assert.equal(result.status, 400, `${query}: ${result.text}`);
        assert.equal(result.body.status, "error");
      }
    });

    await t.test("keeps product listing public and role-protected writes unchanged", async () => {
      const create = await apiRequest("POST", "/products");
      assert.equal(create.status, 401, create.text);
      assert.equal(create.body.status, "error");

      const update = await apiRequest(
        "PATCH",
        `/products/${createdProductIds[0]?.toHexString()}`,
      );
      assert.equal(update.status, 401, update.text);

      const remove = await apiRequest(
        "DELETE",
        `/products/${createdProductIds[0]?.toHexString()}`,
      );
      assert.equal(remove.status, 401, remove.text);
    });
  } finally {
    await cleanup();
    const finalCounts = await snapshotCounts();
    assert.deepEqual(finalCounts, baselineCounts);
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await closeDatabaseConnection();
  }
});
