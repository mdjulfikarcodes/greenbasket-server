import type { ObjectId, WithId } from "mongodb";

import type { BetterAuthUserId, Timestamps } from "./common.types.js";

export interface Product extends Timestamps {
  productName: string;
  description: string;
  imageUrl: string;
  categoryId: ObjectId;
  storeId: ObjectId;
  storeManagerId: BetterAuthUserId;
  regularPrice: number;
  discountedPrice?: number;
  unit: string;
  stockQuantity: number;
}

export type ProductDocument = WithId<Product>;
