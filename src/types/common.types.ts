import type { ObjectId } from "mongodb";

/**
 * References the `_id` ObjectId of an existing Better Auth `user` document.
 * GreenBasket does not maintain a separate users collection.
 */
export type BetterAuthUserId = ObjectId;

export interface Timestamps {
  createdAt: Date;
  updatedAt: Date;
}
