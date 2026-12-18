import type { RequestHandler } from "express";
import { ObjectId, type Filter } from "mongodb";

import {
  getCategoriesCollection,
  getProductsCollection,
} from "../models/index.js";
import type { Category, CategoryDocument } from "../types/category.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import {
  parseCreateCategoryInput,
  parseUpdateCategoryInput,
} from "../validations/category.validation.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

function parseCategoryId(rawId: unknown): ObjectId {
  if (
    typeof rawId !== "string" ||
    !OBJECT_ID_PATTERN.test(rawId) ||
    !ObjectId.isValid(rawId)
  ) {
    throw new HttpError(
      400,
      "Invalid category ID. Expected a 24-character hexadecimal MongoDB ObjectId.",
    );
  }

  return new ObjectId(rawId);
}

async function categoryNameExists(
  categoryName: string,
  excludeId?: ObjectId,
): Promise<boolean> {
  const filter: Filter<Category> = { categoryName };

  if (excludeId) {
    filter._id = { $ne: excludeId };
  }

  const duplicate = await getCategoriesCollection().findOne(filter, {
    collation: { locale: "en", strength: 2 },
    projection: { _id: 1 },
  });

  return duplicate !== null;
}

export const getCategories: RequestHandler = async (
  _request,
  response,
  next,
) => {
  try {
    const categories = await getCategoriesCollection()
      .find({})
      .sort({ categoryName: 1 })
      .toArray();

    response.status(200).json({
      status: "success",
      count: categories.length,
      data: categories,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const getCategoryById: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const categoryId = parseCategoryId(request.params.id);
    const category = await getCategoriesCollection().findOne({
      _id: categoryId,
    });

    if (!category) {
      throw new HttpError(404, "Category not found.");
    }

    response.status(200).json({
      status: "success",
      data: category,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const createCategory: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const input = parseCreateCategoryInput(request.body);

    if (await categoryNameExists(input.categoryName)) {
      throw new HttpError(409, "A category with this name already exists.");
    }

    const now = new Date();
    const category: CategoryDocument = {
      _id: new ObjectId(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };

    await getCategoriesCollection().insertOne(category);

    response.status(201).json({
      status: "success",
      message: "Category created successfully.",
      data: category,
    });
  } catch (error) {
    next(
      mapMongoError(error, "A category with this name already exists."),
    );
  }
};

export const updateCategory: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const categoryId = parseCategoryId(request.params.id);
    const input = parseUpdateCategoryInput(request.body);
    const categories = getCategoriesCollection();
    const existingCategory = await categories.findOne({ _id: categoryId });

    if (!existingCategory) {
      throw new HttpError(404, "Category not found.");
    }

    if (
      input.categoryName !== undefined &&
      (await categoryNameExists(input.categoryName, categoryId))
    ) {
      throw new HttpError(409, "A category with this name already exists.");
    }

    const updatedCategory = await categories.findOneAndUpdate(
      { _id: categoryId },
      {
        $set: {
          ...input,
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" },
    );

    if (!updatedCategory) {
      throw new HttpError(404, "Category not found.");
    }

    response.status(200).json({
      status: "success",
      message: "Category updated successfully.",
      data: updatedCategory,
    });
  } catch (error) {
    next(
      mapMongoError(error, "A category with this name already exists."),
    );
  }
};

export const deleteCategory: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const categoryId = parseCategoryId(request.params.id);
    const categories = getCategoriesCollection();
    const existingCategory = await categories.findOne(
      { _id: categoryId },
      { projection: { _id: 1 } },
    );

    if (!existingCategory) {
      throw new HttpError(404, "Category not found.");
    }

    const referencedProduct = await getProductsCollection().findOne(
      { categoryId },
      { projection: { _id: 1 } },
    );

    if (referencedProduct) {
      throw new HttpError(
        409,
        "Category cannot be deleted because it is referenced by existing products.",
      );
    }

    const deletion = await categories.deleteOne({ _id: categoryId });

    if (deletion.deletedCount === 0) {
      throw new HttpError(404, "Category not found.");
    }

    response.status(200).json({
      status: "success",
      message: "Category deleted successfully.",
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};
