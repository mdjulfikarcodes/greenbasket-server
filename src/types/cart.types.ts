import type { ObjectId, WithId } from "mongodb";

import type { BetterAuthUserId, Timestamps } from "./common.types.js";

export interface CartItem {
  productId: ObjectId;
  quantity: number;
}

export interface Cart extends Timestamps {
  customerId: BetterAuthUserId;
  items: CartItem[];
}

export type CartDocument = WithId<Cart>;
