import type { RequestHandler } from "express";
import type { FilterQuery } from "mongoose";
import type { UploadApiResponse } from "cloudinary";

import Product from "../models/product.model.js";
import { uploadImage, deleteImage } from "../config/cloudinary.js";
import type { IProduct, IProductImage, IProductSize } from "../types/index.js";

interface AddProductBody {
  name: string;
  description: string;
  price: string | number;
  category: string;
  subCategory: string;
  sizes: string;
}

interface UpdateProductBody {
  name?: string;
  description?: string;
  price?: string | number;
  category?: string;
  subCategory?: string;
  sizes?: string;
  existingImages?: string[];
}

interface ProductQuery {
  search?: string;
  category?: string | string[];
  subCategory?: string | string[];
  sortBy?: string;
  sortOrder?: string;
  page?: string;
  limit?: string;
}

/** Single Cloudinary folder for every product image the API writes. */
const PRODUCT_IMAGE_FOLDER = "rupaka/products";

export const addProduct: RequestHandler = async (req, res) => {
  let uploadedImages: UploadApiResponse[] = [];

  try {
    const { name, description, price, category, subCategory, sizes } =
      req.body as AddProductBody;
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];

    if (files.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Image is required",
      });
    }

    uploadedImages = await Promise.all(
      files.map((file) => uploadImage(file, PRODUCT_IMAGE_FOLDER))
    );

    const images = uploadedImages.map((upload) => ({
      public_id: upload.public_id,
      url: upload.secure_url,
    }));

    const product = new Product({
      name,
      description,
      price: Number(price),
      image: images,
      category,
      subCategory,
      sizes: JSON.parse(sizes) as IProductSize[],
    });

    await product.save();

    res.status(201).json({ success: true, message: "Product added", product });
  } catch (error) {
    console.error(error);

    // Rollback Cloudinary uploads if product creation fails
    await Promise.all(
      uploadedImages.map((image) => deleteImage(image.public_id))
    );

    res.status(500).json({
      success: false,
      message: "Add Product Failed",
      error: (error as Error).message,
    });
  }
};

export const getAllProducts: RequestHandler = async (req, res) => {
  try {
    const {
      search = "",
      category,
      subCategory,
      sortBy = "createdAt",
      sortOrder = "desc",
      page = "1",
      limit = "40",
    } = req.query as ProductQuery;

    const query: FilterQuery<IProduct> = {};

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } },
      ];
    }

    if (category) {
      query.category = Array.isArray(category)
        ? { $in: category }
        : category;
    }

    if (subCategory) {
      query.subCategory = Array.isArray(subCategory)
        ? { $in: subCategory }
        : subCategory;
    }

    const validSortFields = ["price", "sold", "createdAt"];
    const sanitizedSortBy = validSortFields.includes(sortBy)
      ? sortBy
      : "createdAt";

    const sort: Record<string, 1 | -1> = {
      [sanitizedSortBy]: sortOrder === "asc" ? 1 : -1,
    };

    const pageNumber = Math.max(1, parseInt(page, 10));
    const limitNumber = Math.max(1, parseInt(limit, 10));
    const skip = (pageNumber - 1) * limitNumber;

    const products = await Product.find(query)
      .sort(sort)
      .skip(skip)
      .limit(limitNumber)
      .select({
        name: 1,
        description: 1,
        price: 1,
        image: { $slice: 1 },
        sold: 1,
        category: 1,
        subCategory: 1,
      });

    const totalProducts = await Product.countDocuments(query);

    const totalPages = Math.ceil(totalProducts / limitNumber);

    res.json({
      success: true,
      message: "Get all products successful",
      products,
      pagination: {
        currentPage: pageNumber,
        totalPages,
        totalProducts,
        limit: limitNumber,
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to get all products",
      error: (error as Error).message,
    });
  }
};

export const getProductById: RequestHandler = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return res
        .status(404)
        .json({ success: false, message: "Product not found" });
    }

    const transformedProduct = {
      _id: product._id,
      name: product.name,
      description: product.description,
      price: product.price,
      image: product.image.map((img) => ({ url: img.url })),
      category: product.category,
      subCategory: product.subCategory,
      sizes: product.sizes.map((size) => ({
        size: size.size,
        quantity: size.quantity,
      })),
      sold: product.sold,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    };

    res.json({
      success: true,
      message: "Product found",
      product: transformedProduct,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Server Error",
      error: (error as Error).message,
    });
  }
};

export const updateProduct: RequestHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      description,
      price,
      category,
      subCategory,
      sizes,
      existingImages = [],
    } = req.body as UpdateProductBody;

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    // Upload new images
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const newImageUploads = await Promise.all(
      files.map((file) => uploadImage(file, PRODUCT_IMAGE_FOLDER))
    );

    const newImages = newImageUploads.map((upload) => ({
      public_id: upload.public_id,
      url: upload.secure_url,
    }));

    // Remove old images not in existing images
    const imagesToDelete = product.image.filter(
      (img) => !existingImages.includes(img.public_id)
    );

    // Delete old images from Cloudinary
    await Promise.all(imagesToDelete.map((img) => deleteImage(img.public_id)));

    product.name = name || product.name;
    product.description = description || product.description;
    product.price = price ? Number(price) : product.price;
    product.category = category || product.category;
    product.subCategory = subCategory || product.subCategory;
    product.sizes = sizes
      ? (JSON.parse(sizes) as IProductSize[])
      : product.sizes;

    const keptImages = existingImages
      .map((imageId) => product.image.find((img) => img.public_id === imageId))
      .filter((img): img is IProductImage => Boolean(img));

    product.image = [...keptImages, ...newImages];

    await product.save();

    const transformedProduct = {
      name: product.name,
      description: product.description,
      price: product.price,
      image: product.image.map((img) => ({ url: img.url })),
      category: product.category,
      subCategory: product.subCategory,
      sizes: product.sizes.map((size) => ({
        size: size.size,
        quantity: size.quantity,
      })),
      sold: product.sold,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    };

    res.status(200).json({
      message: "Product updated",
      product: transformedProduct,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Update Product Failed",
      error: (error as Error).message,
    });
  }
};

export const deleteProduct: RequestHandler = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return res
        .status(404)
        .json({ success: false, message: "Product not found" });
    }

    await Promise.all(
      product.image.map((image) => deleteImage(image.public_id))
    );

    await product.deleteOne();

    res
      .status(200)
      .json({ success: true, message: "Product deleted", product });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Delete Product Failed",
      error: (error as Error).message,
    });
  }
};


