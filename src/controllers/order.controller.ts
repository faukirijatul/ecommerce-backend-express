import type { RequestHandler } from "express";
import type { FilterQuery } from "mongoose";
import mongoose from "mongoose";
import "dotenv/config";

import Stripe from "stripe";

import Order from "../models/order.model.js";
import Cart from "../models/cart.model.js";
import Product from "../models/product.model.js";
import type {
  CreateOrderBody,
  IOrder,
  OrderStatus,
  PaymentMethod,
  VerifyStripeBody,
} from "../types/index.js";

// Gateway Init
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);

interface AvailabilityResult {
  available: boolean;
  productId: string;
  name?: string;
  size?: string;
  quantity?: number;
  price?: number;
  message?: string;
}

/**
 * Validates stock/availability for every item in the incoming order.
 * Shared by both the COD and Stripe checkout flows.
 */
const checkProductsAvailability = async (
  products: CreateOrderBody["products"]
): Promise<AvailabilityResult[]> => {
  return Promise.all(
    products.map(async (item): Promise<AvailabilityResult> => {
      const product = await Product.findById(item.product);

      if (!product) {
        return {
          available: false,
          productId: item.product,
          message: "Product not found",
        };
      }

      const sizeInventory = product.sizes.find((s) => s.size === item.size);

      if (!sizeInventory) {
        return {
          available: false,
          productId: item.product,
          name: product.name,
          message: `Size ${item.size} not available for ${product.name}`,
        };
      }

      if (sizeInventory.quantity < item.quantity) {
        return {
          available: false,
          productId: item.product,
          name: product.name,
          message: `Only ${sizeInventory.quantity} items available for ${product.name} in size ${item.size}, requested ${item.quantity}`,
        };
      }

      return {
        available: true,
        productId: item.product,
        name: product.name,
        size: item.size,
        quantity: item.quantity,
        price: product.price,
      };
    })
  );
};

// COD order
export const createOrder: RequestHandler = async (req, res) => {
  try {
    const userId = req.user!._id;
    const body = req.body as CreateOrderBody;

    if (body.paymentMethod !== "cod") {
      return res.status(400).json({
        success: false,
        message:
          "This endpoint is only for COD orders. Please use the appropriate endpoint for other payment methods.",
      });
    }

    if (!body.products || body.products.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No products found",
      });
    }

    const isProductAvailable = await checkProductsAvailability(body.products);

    const unavailableProducts = isProductAvailable.filter((p) => !p.available);
    if (unavailableProducts.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Some products are not available",
        unavailableProducts,
      });
    }

    // Update product quantities and sold count
    await Promise.all(
      isProductAvailable.map(async (item) => {
        await Product.findByIdAndUpdate(
          item.productId,
          {
            $inc: {
              "sizes.$[size].quantity": -(item.quantity ?? 0),
              sold: item.quantity ?? 0,
            },
          },
          {
            arrayFilters: [{ "size.size": item.size }],
            new: true,
          }
        );
      })
    );

    const products = body.products.map((item) => ({
      product: new mongoose.Types.ObjectId(item.product),
      quantity: item.quantity,
      size: item.size,
    }));

    // Create a new order
    const order = new Order({
      user: userId,
      products,
      amount: body.amount,
      deliveryFee: body.deliveryFee,
      totalAmount: body.totalAmount,
      deliveryData: body.deliveryData,
      paymentMethod: body.paymentMethod,
      payment: false,
      status: "Placed",
    });

    const savedOrder = await order.save();

    await Cart.findOneAndUpdate(
      { user: userId },
      { $set: { products: [] } },
      { new: true }
    );

    res.status(201).json({
      success: true,
      message: "Order created successfully",
      order: savedOrder,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      success: false,
      message: "Create Order Failed",
      error: (error as Error).message,
    });
  }
};

// Stripe
export const createStripeOrder: RequestHandler = async (req, res) => {
  try {
    const userId = req.user!._id;
    const body = req.body as CreateOrderBody;

    if (body.paymentMethod !== "online") {
      return res.status(400).json({
        success: false,
        message:
          "This endpoint is only for Online payments. Please use the appropriate endpoint for other payment methods.",
      });
    }

    if (!body.products || body.products.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No products found",
      });
    }

    const isProductAvailable = await checkProductsAvailability(body.products);

    const unavailableProducts = isProductAvailable.filter((p) => !p.available);
    if (unavailableProducts.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Some products are not available",
        unavailableProducts,
      });
    }

    const products = body.products.map((item) => ({
      product: new mongoose.Types.ObjectId(item.product),
      quantity: item.quantity,
      size: item.size,
    }));

    // Create a new order
    const order = new Order({
      user: userId,
      products,
      amount: body.amount,
      deliveryFee: body.deliveryFee,
      totalAmount: body.totalAmount,
      deliveryData: body.deliveryData,
      paymentMethod: body.paymentMethod,
      payment: false,
      status: "Unpaid",
    });

    const savedOrder = await order.save();

    // Calculate total amount for Stripe
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] =
      isProductAvailable.map((item) => ({
        price_data: {
          currency: "idr",
          product_data: {
            name: item.name ?? "Product",
          },
          unit_amount: (item.price ?? 0) * 100,
        },
        quantity: item.quantity ?? 1,
      }));

    if (body.deliveryFee && body.deliveryFee > 0) {
      lineItems.push({
        price_data: {
          currency: "idr",
          product_data: {
            name: "Delivery Fee",
          },
          unit_amount: body.deliveryFee * 100,
        },
        quantity: 1,
      });
    }

    // Create Stripe Checkout Session
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: lineItems,
      mode: "payment",
      success_url: `${process.env.ORIGIN}/success?orderId=${savedOrder._id}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.ORIGIN}/cart`,
      metadata: {
        userId: userId.toString(),
        totalAmount: String(body.totalAmount),
      },
    });

    res.status(200).json({
      success: true,
      message: "Stripe checkout session created",
      url: session.url,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      success: false,
      message: "Create Stripe Order Failed",
      error: (error as Error).message,
    });
  }
};

export const stripeVerify: RequestHandler = async (req, res) => {
  try {
    const userId = req.user!._id;
    const { orderId, session_id } = req.body as VerifyStripeBody;

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const session = await stripe.checkout.sessions.retrieve(session_id);
    if (session.payment_status !== "paid") {
      return res.status(400).json({
        success: false,
        message: "Payment not completed or failed",
      });
    }

    const updatedOrder = await Order.findByIdAndUpdate(
      orderId,
      { status: "Placed", payment: true },
      { new: true }
    );

    await Cart.findOneAndUpdate(
      { user: userId },
      { $set: { products: [] } },
      { new: true }
    );

    res.status(200).json({
      success: true,
      message: "Payment Verified",
      order: updatedOrder,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      success: false,
      message: "Strype Verify Failed",
      error: (error as Error).message,
    });
  }
};

// Get all orders for the logged-in user
export const getUserOrders: RequestHandler = async (req, res) => {
  try {
    const userId = req.user!._id;

    const orders = await Order.find({ user: userId })
      .populate({
        path: "products.product",
        select: {
          name: 1,
          price: 1,
          image: { $slice: 1 },
        },
      })
      .sort({ createdAt: -1 });

    if (!orders || orders.length === 0) {
      return res.status(200).json({
        success: true,
        message: "No orders found for this user",
        orders: [],
      });
    }

    res.status(200).json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      success: false,
      message: "Failed to retrieve orders",
      error: (error as Error).message,
    });
  }
};

// get all orders
export const getAllOrders: RequestHandler = async (req, res) => {
  try {
    // pagination parameters
    const page = parseInt(req.query.page as string, 10) || 1;
    const limit = parseInt(req.query.limit as string, 10) || 10;
    const skip = (page - 1) * limit;

    // filter parameters
    const filter: FilterQuery<IOrder> = {};

    const statusQuery = req.query.status as string | undefined;
    if (statusQuery) filter.status = statusQuery as OrderStatus;

    const paymentMethodQuery = req.query.paymentMethod as string | undefined;
    if (paymentMethodQuery) {
      filter.paymentMethod = paymentMethodQuery as PaymentMethod;
    }

    const paymentQuery = req.query.payment as string | undefined;
    if (paymentQuery) filter.payment = paymentQuery === "true";

    const userIdQuery = req.query.userId as string | undefined;
    if (userIdQuery) filter.user = new mongoose.Types.ObjectId(userIdQuery);

    // sort parameters
    const sort: Record<string, 1 | -1> = {};
    const sortBy = (req.query.sortBy as string) || "createdAt";
    const sortOrder = (req.query.sortOrder as string) || "desc";
    sort[sortBy] = sortOrder === "asc" ? 1 : -1;

    const orders = await Order.find(filter)
      .populate({
        path: "products.product",
        select: {
          name: 1,
          price: 1,
          image: { $slice: 1 },
        },
      })
      .populate({
        path: "user",
        select: "email fullName",
      })
      .sort(sort)
      .skip(skip)
      .limit(limit);

    const totalOrders = await Order.countDocuments(filter);

    res.status(200).json({
      success: true,
      total: totalOrders,
      page,
      pages: Math.ceil(totalOrders / limit),
      limit,
      count: orders.length,
      orders,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      success: false,
      message: "Failed to retrieve orders",
      error: (error as Error).message,
    });
  }
};

export const getOrderById: RequestHandler = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.findById(orderId)
      .populate({
        path: "products.product",
        select: {
          name: 1,
          price: 1,
          image: { $slice: 1 },
        },
      })
      .populate({
        path: "user",
        select: "email fullName",
      });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      success: false,
      message: "Failed to retrieve order",
      error: (error as Error).message,
    });
  }
};

export const updateOrderStatus: RequestHandler = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body as { status: OrderStatus };

    // Valid status values
    const validStatuses: OrderStatus[] = [
      "Unpaid",
      "Placed",
      "Processing",
      "Shipped",
      "Delivered",
      "Cancelled",
      "Returned",
    ];

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "Order ID is required",
      });
    }

    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Status must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    // Update status
    const updatedOrder = await Order.findByIdAndUpdate(
      orderId,
      { status },
      { new: true }
    ).populate({
      path: "products.product",
      select: {
        name: 1,
        price: 1,
        image: { $slice: 1 },
      },
    });

    res.status(200).json({
      success: true,
      message: "Order status updated successfully",
      order: updatedOrder,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      success: false,
      message: "Failed to update order status",
      error: (error as Error).message,
    });
  }
};


