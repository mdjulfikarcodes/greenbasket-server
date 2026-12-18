import type { WithId } from "mongodb";

import type { BetterAuthUserId, Timestamps } from "./common.types.js";

export interface Store extends Timestamps {
  storeName: string;
  description: string;
  address: string;
  contactNumber: string;
  email?: string;
  storeManagerId: BetterAuthUserId;
  isActive: boolean;
}

export type StoreDocument = WithId<Store>;
