import mongoose, { Schema } from "mongoose";

import type {
  IDeliveryData,
  IOrder,
  IOrderProduct,
  OrderStatus,
} from "../types/index.js";

const ORDER_STATUSES: OrderStatus[] = [
  "Unpaid",
  "Placed",
  "Processing",
  "Shipped",
  "Delivered",
  "Cancelled",
  "Returned",
];

const orderProductSchema = new Schema<IOrderProduct>(
  {
    product: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    quantity: { type: Number, required: true },
    size: { type: String, required: true },
  },
  { _id: false }
);

const deliveryDataSchema = new Schema<IDeliveryData>(
  {
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    email: { type: String, required: true },
    street: { type: String },
    city: { type: String, required: true },
    state: { type: String, required: true },
    zipCode: { type: String },
    country: { type: String },
  },
  { _id: false }
);

const orderSchema = new Schema<IOrder>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    products: { type: [orderProductSchema], required: true },
    amount: { type: Number, required: true },
    deliveryFee: { type: Number, required: true },
    totalAmount: { type: Number, required: true },
    status: {
      type: String,
      enum: ORDER_STATUSES,
      required: true,
      default: "Placed",
    },
    deliveryData: { type: deliveryDataSchema, required: true },
    paymentMethod: {
      type: String,
      enum: ["cod", "online"],
      required: true,
    },
    payment: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const Order = mongoose.model<IOrder>("Order", orderSchema);

export default Order;
