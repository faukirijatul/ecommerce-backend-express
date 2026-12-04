import mongoose, { Schema } from "mongoose";

import type { IProduct, IProductImage, IProductSize } from "../types/index.js";

const imageSchema = new Schema<IProductImage>(
  {
    public_id: { type: String, required: true },
    url: { type: String, required: true },
  },
  { _id: false }
);

const sizeSchema = new Schema<IProductSize>(
  {
    size: { type: String, required: true },
    quantity: { type: Number, required: true },
  },
  { _id: false }
);

const productSchema = new Schema<IProduct>(
  {
    name: { type: String, required: true },
    description: { type: String, required: true },
    price: { type: Number, required: true },
    image: { type: [imageSchema], required: true },
    category: { type: String, required: true },
    subCategory: { type: String, required: true },
    sizes: { type: [sizeSchema], required: true },
    sold: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

const Product = mongoose.model<IProduct>("Product", productSchema);

export default Product;
