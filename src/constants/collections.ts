export const COLLECTIONS = {
  STORES: "stores",
  CATEGORIES: "categories",
  PRODUCTS: "products",
  CARTS: "carts",
  ORDERS: "orders",
  TRANSACTIONS: "transactions",
} as const;

export type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];
