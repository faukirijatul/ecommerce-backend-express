import * as orderController from "../../src/controllers/order.controller.js";
import {
  createMockRequest,
  createMockResponse,
  getLastJsonBody,
} from "../helpers/mockExpress.js";

jest.mock("stripe", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    checkout: { sessions: { create: jest.fn(), retrieve: jest.fn() } },
  })),
}));

jest.mock("../../src/models/order.model.js", () => {
  const ctor = jest.fn().mockImplementation((doc: Record<string, unknown>) => ({
    ...doc,
    _id: "order-1",
    save: () => Promise.resolve({ ...doc, _id: "order-1" }),
  }));

  return {
    __esModule: true,
    default: Object.assign(ctor, {
      find: jest.fn(),
      findById: jest.fn(),
      findByIdAndUpdate: jest.fn(),
      countDocuments: jest.fn(),
    }),
  };
});

jest.mock("../../src/models/cart.model.js", () => ({
  __esModule: true,
  default: { findOneAndUpdate: jest.fn() },
}));

jest.mock("../../src/models/product.model.js", () => ({
  __esModule: true,
  default: { findById: jest.fn(), findByIdAndUpdate: jest.fn() },
}));

// eslint-disable-next-line import/first
import Stripe from "stripe";
// eslint-disable-next-line import/first
import Order from "../../src/models/order.model.js";
// eslint-disable-next-line import/first
import Cart from "../../src/models/cart.model.js";
// eslint-disable-next-line import/first
import Product from "../../src/models/product.model.js";

const stripeInstance = (Stripe as unknown as jest.Mock).mock.results[0].value as {
  checkout: { sessions: { create: jest.Mock; retrieve: jest.Mock } };
};

const mockedOrderFind = Order.find as unknown as jest.Mock;
const mockedOrderFindById = Order.findById as unknown as jest.Mock;
const mockedOrderFindByIdAndUpdate =
  Order.findByIdAndUpdate as unknown as jest.Mock;
const mockedOrderCountDocuments =
  Order.countDocuments as unknown as jest.Mock;
const mockedCartFindOneAndUpdate =
  Cart.findOneAndUpdate as unknown as jest.Mock;
const mockedProductFindById = Product.findById as unknown as jest.Mock;
const mockedProductFindByIdAndUpdate =
  Product.findByIdAndUpdate as unknown as jest.Mock;

const USER_ID = "64b7f1a2c3d4e5f607182930";
const PRODUCT_ID = "64b7f1a2c3d4e5f607182931";
const ORDER_ID = "64b7f1a2c3d4e5f607182932";

const buildProduct = (quantity = 10) => ({
  _id: PRODUCT_ID,
  name: "Kaos Polos",
  price: 100000,
  sizes: [{ size: "M", quantity }],
});

const buildOrderBody = (overrides: Record<string, unknown> = {}) => ({
  products: [{ product: PRODUCT_ID, quantity: 2, size: "M" }],
  amount: 200000,
  deliveryFee: 20000,
  totalAmount: 220000,
  paymentMethod: "cod",
  deliveryData: {
    fullName: "Budi",
    email: "budi@test.com",
    street: "Jl. Mawar 1",
    city: "Bandung",
    state: "Jawa Barat",
    zipCode: "40111",
    country: "Indonesia",
    phone: "08123456789",
  },
  ...overrides,
});

beforeEach(() => {
  mockedOrderFind.mockReset();
  mockedOrderFindById.mockReset();
  mockedOrderFindByIdAndUpdate.mockReset();
  mockedOrderCountDocuments.mockReset();
  mockedCartFindOneAndUpdate.mockReset().mockResolvedValue({ products: [] });
  mockedProductFindById.mockReset();
  mockedProductFindByIdAndUpdate.mockReset().mockResolvedValue(null);
  stripeInstance.checkout.sessions.create.mockReset();
  stripeInstance.checkout.sessions.retrieve.mockReset();
});

describe("controllers/order.controller", () => {
  describe("createOrder (COD)", () => {
    it("responds 400 when the payment method is not cod", async () => {
      const req = createMockRequest({
        user: { _id: USER_ID },
        body: buildOrderBody({ paymentMethod: "online" }),
      });
      const res = createMockResponse();

      await orderController.createOrder(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        success: false,
        message: expect.stringContaining("only for COD orders"),
      });
    });

    it("responds 400 when no products are sent", async () => {
      const req = createMockRequest({
        user: { _id: USER_ID },
        body: buildOrderBody({ products: [] }),
      });
      const res = createMockResponse();

      await orderController.createOrder(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "No products found",
      });
    });

    it("responds 400 and reports unavailable products", async () => {
      mockedProductFindById.mockResolvedValue(buildProduct(1));

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: buildOrderBody(),
      });
      const res = createMockResponse();

      await orderController.createOrder(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);

      const body = getLastJsonBody<{
        unavailableProducts: Array<Record<string, unknown>>;
      }>(res);
      expect(body.unavailableProducts).toHaveLength(1);
      expect(body.unavailableProducts[0]).toMatchObject({
        productId: PRODUCT_ID,
        available: false,
        name: "Kaos Polos",
      });
      expect(mockedProductFindByIdAndUpdate).not.toHaveBeenCalled();
    });

    it("decrements stock, clears the cart and creates the order", async () => {
      mockedProductFindById.mockResolvedValue(buildProduct(10));

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: buildOrderBody(),
      });
      const res = createMockResponse();

      await orderController.createOrder(req, res, jest.fn());

      expect(mockedProductFindByIdAndUpdate).toHaveBeenCalledWith(
        PRODUCT_ID,
        { $inc: { "sizes.$[size].quantity": -2, sold: 2 } },
        { arrayFilters: [{ "size.size": "M" }], new: true }
      );
      expect(mockedCartFindOneAndUpdate).toHaveBeenCalledWith(
        { user: USER_ID },
        { $set: { products: [] } },
        { new: true }
      );
      expect(res.status).toHaveBeenCalledWith(201);
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        message: "Order created successfully",
        order: { status: "Placed", paymentMethod: "cod" },
      });
    });

    it("responds 500 when the cart cannot be cleared", async () => {
      mockedProductFindById.mockResolvedValue(buildProduct(10));
      mockedCartFindOneAndUpdate.mockRejectedValue(new Error("db down"));

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: buildOrderBody(),
      });
      const res = createMockResponse();

      await orderController.createOrder(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
      expect(getLastJsonBody(res)).toMatchObject({
        success: false,
        message: "Create Order Failed",
      });
    });
  });

  describe("createStripeOrder", () => {
    it("responds 400 when the payment method is not online", async () => {
      const req = createMockRequest({
        user: { _id: USER_ID },
        body: buildOrderBody(),
      });
      const res = createMockResponse();

      await orderController.createStripeOrder(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: expect.stringContaining("only for Online payments"),
      });
    });

    it("creates a checkout session including the delivery fee", async () => {
      mockedProductFindById.mockResolvedValue(buildProduct(10));
      stripeInstance.checkout.sessions.create.mockResolvedValue({
        url: "https://checkout.stripe.com/session/1",
      });

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: buildOrderBody({ paymentMethod: "online" }),
      });
      const res = createMockResponse();

      await orderController.createStripeOrder(req, res, jest.fn());

      const sessionArgs =
        stripeInstance.checkout.sessions.create.mock.calls[0][0];

      expect(sessionArgs.mode).toBe("payment");
      expect(sessionArgs.line_items).toHaveLength(2);
      expect(sessionArgs.line_items[0].price_data.unit_amount).toBe(10000000);
      expect(sessionArgs.line_items[1].price_data.product_data.name).toBe(
        "Delivery Fee"
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(getLastJsonBody(res)).toEqual({
        success: true,
        message: "Stripe checkout session created",
        url: "https://checkout.stripe.com/session/1",
      });
    });
  });

  describe("stripeVerify", () => {
    it("responds 404 when the order is missing", async () => {
      mockedOrderFindById.mockResolvedValue(null);

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { orderId: ORDER_ID, session_id: "sess_1" },
      });
      const res = createMockResponse();

      await orderController.stripeVerify(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("responds 400 when stripe reports an unpaid session", async () => {
      mockedOrderFindById.mockResolvedValue({ _id: ORDER_ID });
      stripeInstance.checkout.sessions.retrieve.mockResolvedValue({
        payment_status: "unpaid",
      });

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { orderId: ORDER_ID, session_id: "sess_1" },
      });
      const res = createMockResponse();

      await orderController.stripeVerify(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Payment not completed or failed",
      });
    });

    it("marks the order as paid and clears the cart", async () => {
      mockedOrderFindById.mockResolvedValue({ _id: ORDER_ID });
      stripeInstance.checkout.sessions.retrieve.mockResolvedValue({
        payment_status: "paid",
      });
      mockedOrderFindByIdAndUpdate.mockResolvedValue({
        _id: ORDER_ID,
        payment: true,
      });

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { orderId: ORDER_ID, session_id: "sess_1" },
      });
      const res = createMockResponse();

      await orderController.stripeVerify(req, res, jest.fn());

      expect(mockedOrderFindByIdAndUpdate).toHaveBeenCalledWith(
        ORDER_ID,
        { status: "Placed", payment: true },
        { new: true }
      );
      expect(mockedCartFindOneAndUpdate).toHaveBeenCalledWith(
        { user: USER_ID },
        { $set: { products: [] } },
        { new: true }
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        message: "Payment Verified",
      });
    });
  });

  describe("getUserOrders", () => {
    it("returns an empty list when the user has no orders", async () => {
      mockedOrderFind.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          sort: jest.fn().mockResolvedValue([]),
        }),
      });

      const req = createMockRequest({ user: { _id: USER_ID } });
      const res = createMockResponse();

      await orderController.getUserOrders(req, res, jest.fn());

      expect(mockedOrderFind).toHaveBeenCalledWith({ user: USER_ID });
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        orders: [],
      });
    });

    it("returns the user orders with a count", async () => {
      const orders = [{ _id: ORDER_ID }];
      mockedOrderFind.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          sort: jest.fn().mockResolvedValue(orders),
        }),
      });

      const req = createMockRequest({ user: { _id: USER_ID } });
      const res = createMockResponse();

      await orderController.getUserOrders(req, res, jest.fn());

      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        count: 1,
        orders,
      });
    });
  });

  describe("getAllOrders", () => {
    it("applies filters and pagination and returns metadata", async () => {
      const orders = [{ _id: ORDER_ID }];
      const skip = jest.fn().mockReturnValue({
        limit: jest.fn().mockResolvedValue(orders),
      });
      const sort = jest.fn().mockReturnValue({ skip });
      const secondPopulate = jest.fn().mockReturnValue({ sort });
      mockedOrderFind.mockReturnValue({
        populate: jest.fn().mockReturnValue({ populate: secondPopulate }),
      });
      mockedOrderCountDocuments.mockResolvedValue(25);

      const req = createMockRequest({
        query: {
          page: "2",
          limit: "10",
          status: "Placed",
          payment: "true",
          sortBy: "totalAmount",
          sortOrder: "asc",
        },
      });
      const res = createMockResponse();

      await orderController.getAllOrders(req, res, jest.fn());

      expect(mockedOrderFind).toHaveBeenCalledWith({
        status: "Placed",
        payment: true,
      });
      expect(sort).toHaveBeenCalledWith({ totalAmount: 1 });
      expect(skip).toHaveBeenCalledWith(10);
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        total: 25,
        page: 2,
        pages: 3,
        limit: 10,
        count: 1,
      });
    });

    it("responds 500 when the query fails", async () => {
      mockedOrderFind.mockImplementation(() => {
        throw new Error("boom");
      });

      const req = createMockRequest({ query: {} });
      const res = createMockResponse();

      await orderController.getAllOrders(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Failed to retrieve orders",
      });
    });
  });

  describe("getOrderById", () => {
    it("responds 404 when the order does not exist", async () => {
      const populate = jest.fn().mockReturnValue({
        populate: jest.fn().mockResolvedValue(null),
      });
      mockedOrderFindById.mockReturnValue({ populate });

      const req = createMockRequest({ params: { orderId: ORDER_ID } });
      const res = createMockResponse();

      await orderController.getOrderById(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("returns the populated order", async () => {
      const order = { _id: ORDER_ID };
      const populate = jest.fn().mockReturnValue({
        populate: jest.fn().mockResolvedValue(order),
      });
      mockedOrderFindById.mockReturnValue({ populate });

      const req = createMockRequest({ params: { orderId: ORDER_ID } });
      const res = createMockResponse();

      await orderController.getOrderById(req, res, jest.fn());

      expect(mockedOrderFindById).toHaveBeenCalledWith(ORDER_ID);
      expect(getLastJsonBody(res)).toMatchObject({ success: true, order });
    });
  });

  describe("updateOrderStatus", () => {
    it("responds 400 for an unknown status", async () => {
      const req = createMockRequest({
        params: { orderId: ORDER_ID },
        body: { status: "Lost" },
      });
      const res = createMockResponse();

      await orderController.updateOrderStatus(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: expect.stringContaining("Status must be one of"),
      });
      expect(mockedOrderFindById).not.toHaveBeenCalled();
    });

    it("responds 404 when the order does not exist", async () => {
      mockedOrderFindById.mockResolvedValue(null);

      const req = createMockRequest({
        params: { orderId: ORDER_ID },
        body: { status: "Shipped" },
      });
      const res = createMockResponse();

      await orderController.updateOrderStatus(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("updates the status and returns the new order", async () => {
      mockedOrderFindById.mockResolvedValue({ _id: ORDER_ID });
      const populate = jest.fn().mockResolvedValue({
        _id: ORDER_ID,
        status: "Shipped",
      });
      mockedOrderFindByIdAndUpdate.mockReturnValue({ populate });

      const req = createMockRequest({
        params: { orderId: ORDER_ID },
        body: { status: "Shipped" },
      });
      const res = createMockResponse();

      await orderController.updateOrderStatus(req, res, jest.fn());

      expect(mockedOrderFindByIdAndUpdate).toHaveBeenCalledWith(
        ORDER_ID,
        { status: "Shipped" },
        { new: true }
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        message: "Order status updated successfully",
        order: { status: "Shipped" },
      });
    });
  });
});
