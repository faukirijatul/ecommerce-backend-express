import mongoose, { Schema } from "mongoose";

import type { ICart, ICartProduct } from "../types/index.js";

const cartProductSchema = new Schema<ICartProduct>(
  {
    product: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    quantity: { type: Number, required: true, default: 1 },
    size: { type: String, required: true },
  },
  { _id: false }
);

const cartSchema = new Schema<ICart>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    products: { type: [cartProductSchema], default: [] },
  },
  { timestamps: true }
);

const Cart = mongoose.model<ICart>("Cart", cartSchema);

export default Cart;
