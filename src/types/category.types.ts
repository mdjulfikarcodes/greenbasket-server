import type { WithId } from "mongodb";

import type { Timestamps } from "./common.types.js";

export interface Category extends Timestamps {
  categoryName: string;
  description: string;
  imageUrl: string;
}

export type CategoryDocument = WithId<Category>;
