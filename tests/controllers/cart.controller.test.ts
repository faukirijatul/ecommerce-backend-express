import * as cartController from "../../src/controllers/cart.controller.js";
import {
  createMockRequest,
  createMockResponse,
  getLastJsonBody,
} from "../helpers/mockExpress.js";

jest.mock("../../src/models/cart.model.js", () => {
  const save = jest.fn().mockResolvedValue(undefined);
  const ctor = jest
    .fn()
    .mockImplementation((doc: Record<string, unknown>) => ({ ...doc, save }));

  return {
    __esModule: true,
    default: Object.assign(ctor, {
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn(),
    }),
  };
});

jest.mock("../../src/models/product.model.js", () => ({
  __esModule: true,
  default: {
    findById: jest.fn(),
    findByIdAndUpdate: jest.fn(),
  },
}));

// eslint-disable-next-line import/first
import Cart from "../../src/models/cart.model.js";
// eslint-disable-next-line import/first
import Product from "../../src/models/product.model.js";

const mockedCartFindOne = Cart.findOne as unknown as jest.Mock;
const mockedProductFindById = Product.findById as unknown as jest.Mock;

beforeEach(() => {
  mockedCartFindOne.mockReset();
  mockedProductFindById.mockReset();
});

const USER_ID = "64b7f1a2c3d4e5f607182930";
const PRODUCT_ID = "64b7f1a2c3d4e5f607182931";

const buildProduct = (sizes = [{ size: "M", quantity: 10 }]) => ({
  _id: PRODUCT_ID,
  name: "Kaos Polos",
  price: 100000,
  sizes,
});

interface CartItemStub {
  product: unknown;
  size: string;
  quantity: number;
}

const buildCart = (products: CartItemStub[] = []) => ({
  _id: "cart-1",
  user: USER_ID,
  products,
  save: jest.fn().mockResolvedValue(undefined),
});

const populatedCartQuery = (result: unknown) => ({
  populate: jest.fn().mockResolvedValue(result),
});

describe("controllers/cart.controller", () => {
  describe("addToCart", () => {
    it("responds 400 when required fields are missing", async () => {
      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID },
      });
      const res = createMockResponse();

      await cartController.addToCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toEqual({
        success: false,
        message: "Product ID, size and quantity are required",
      });
    });

    it("responds 404 when the product does not exist", async () => {
      mockedProductFindById.mockResolvedValue(null);

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: 1 },
      });
      const res = createMockResponse();

      await cartController.addToCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Product not found",
      });
    });

    it("responds 400 when the requested size is not offered", async () => {
      mockedProductFindById.mockResolvedValue(buildProduct());

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "XXL", quantity: 1 },
      });
      const res = createMockResponse();

      await cartController.addToCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Size not available for this product",
      });
    });

    it("responds 400 when the stock is insufficient", async () => {
      mockedProductFindById.mockResolvedValue(buildProduct());

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: 99 },
      });
      const res = createMockResponse();

      await cartController.addToCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Not enough quantity available",
      });
    });

    it("creates a cart when the user does not have one", async () => {
      mockedProductFindById.mockResolvedValue(buildProduct());
      const updatedCart = buildCart([{ product: PRODUCT_ID, size: "M", quantity: 2 }]);
      mockedCartFindOne
        .mockResolvedValueOnce(null)
        .mockReturnValueOnce(populatedCartQuery(updatedCart));

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: 2 },
      });
      const res = createMockResponse();

      await cartController.addToCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(200);
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        message: "Product added to cart",
        cart: updatedCart,
      });
    });

    it("increments the quantity of an item already in the cart", async () => {
      mockedProductFindById.mockResolvedValue(buildProduct());
      const cart = buildCart([
        { product: { toString: () => PRODUCT_ID }, size: "M", quantity: 1 },
      ]);
      mockedCartFindOne
        .mockResolvedValueOnce(cart)
        .mockReturnValueOnce(populatedCartQuery(cart));

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: 3 },
      });
      const res = createMockResponse();

      await cartController.addToCart(req, res, jest.fn());

      expect(cart.products).toHaveLength(1);
      expect(cart.products[0].quantity).toBe(4);
      expect(cart.save).toHaveBeenCalledTimes(1);
    });

    it("appends a second product to an existing cart", async () => {
      const OTHER_PRODUCT_ID = "64b7f1a2c3d4e5f607182939";
      const cart = buildCart([
        { product: { toString: () => PRODUCT_ID }, size: "M", quantity: 1 },
      ]);
      mockedCartFindOne
        .mockResolvedValueOnce(cart)
        .mockReturnValueOnce(populatedCartQuery(cart));
      mockedProductFindById.mockResolvedValue({
        ...buildProduct([
          { size: "M", quantity: 10 },
          { size: "L", quantity: 10 },
        ]),
        _id: OTHER_PRODUCT_ID,
      });

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: OTHER_PRODUCT_ID, size: "L", quantity: 2 },
      });
      const res = createMockResponse();

      await cartController.addToCart(req, res, jest.fn());

      expect(cart.products).toHaveLength(2);
      expect(cart.products[1]).toMatchObject({ size: "L", quantity: 2 });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("responds 500 when the database throws", async () => {
      mockedProductFindById.mockRejectedValue(new Error("db down"));

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: 1 },
      });
      const res = createMockResponse();

      await cartController.addToCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
      expect(getLastJsonBody(res)).toMatchObject({
        success: false,
        message: "Failed add to cart",
      });
    });
  });

  describe("bulkAddToCart", () => {
    it("responds 400 when the products array is missing", async () => {
      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { products: [] },
      });
      const res = createMockResponse();

      await cartController.bulkAddToCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Products array is required",
      });
    });

    it("skips invalid items and adds the valid ones to a new cart", async () => {
      mockedProductFindById
        .mockResolvedValueOnce(buildProduct())
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(buildProduct([{ size: "S", quantity: 0 }]));
      const cart = buildCart();
      mockedCartFindOne
        .mockResolvedValueOnce(null)
        .mockReturnValueOnce(populatedCartQuery(cart));

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: {
          products: [
            { productId: PRODUCT_ID, size: "M", quantity: 2 },
            { productId: "64b7f1a2c3d4e5f607182938", size: "M", quantity: 1 },
            { productId: PRODUCT_ID, size: "M", quantity: 3 },
          ],
        },
      });
      const res = createMockResponse();

      await cartController.bulkAddToCart(req, res, jest.fn());

      const CartCtor = Cart as unknown as jest.Mock;
      const createdCart = CartCtor.mock.results[0].value;

      expect(createdCart.products).toHaveLength(1);
      expect(createdCart.save).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        message: "Products added to cart",
      });
    });

    it("increments the quantity of a product already in the cart", async () => {
      const cart = buildCart([
        { product: { toString: () => PRODUCT_ID }, size: "M", quantity: 1 },
      ]);
      mockedCartFindOne
        .mockResolvedValueOnce(cart)
        .mockReturnValueOnce(populatedCartQuery(cart));
      mockedProductFindById.mockResolvedValue(buildProduct());

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { products: [{ productId: PRODUCT_ID, size: "M", quantity: 4 }] },
      });
      const res = createMockResponse();

      await cartController.bulkAddToCart(req, res, jest.fn());

      expect(cart.products).toHaveLength(1);
      expect(cart.products[0].quantity).toBe(5);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("responds 500 when the database throws", async () => {
      mockedCartFindOne.mockRejectedValue(new Error("db down"));

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { products: [{ productId: PRODUCT_ID, size: "M", quantity: 1 }] },
      });
      const res = createMockResponse();

      await cartController.bulkAddToCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Failed to add products to cart",
      });
    });
  });

  describe("getCart", () => {
    it("returns an empty cart when the user has none yet", async () => {
      mockedCartFindOne.mockReturnValue(populatedCartQuery(null));

      const req = createMockRequest({ user: { _id: USER_ID } });
      const res = createMockResponse();

      await cartController.getCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(200);
      expect(getLastJsonBody(res)).toEqual({
        success: true,
        cart: { products: [] },
      });
    });

    it("returns the populated cart", async () => {
      const cart = buildCart([{ product: { name: "Kaos" }, size: "M", quantity: 1 }]);
      mockedCartFindOne.mockReturnValue(populatedCartQuery(cart));

      const req = createMockRequest({ user: { _id: USER_ID } });
      const res = createMockResponse();

      await cartController.getCart(req, res, jest.fn());

      expect(getLastJsonBody(res)).toEqual({ success: true, cart });
    });
  });

  describe("updateCartItem", () => {
    it("responds 400 when required fields are missing", async () => {
      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID },
      });
      const res = createMockResponse();

      await cartController.updateCartItem(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("responds 404 when the user has no cart", async () => {
      mockedCartFindOne.mockResolvedValue(null);

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: 1 },
      });
      const res = createMockResponse();

      await cartController.updateCartItem(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
      expect(getLastJsonBody(res)).toMatchObject({ message: "Cart not found" });
    });

    it("removes the item when the quantity drops below zero", async () => {
      const cart = buildCart([
        { product: { toString: () => PRODUCT_ID }, size: "M", quantity: 2 },
      ]);
      mockedCartFindOne
        .mockResolvedValueOnce(cart)
        .mockReturnValueOnce(populatedCartQuery(cart));

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: -1 },
      });
      const res = createMockResponse();

      await cartController.updateCartItem(req, res, jest.fn());

      expect(cart.products).toHaveLength(0);
      expect(cart.save).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("rejects a quantity of 0 because the payload is treated as incomplete", async () => {
      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: 0 },
      });
      const res = createMockResponse();

      await cartController.updateCartItem(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockedCartFindOne).not.toHaveBeenCalled();
    });

    it("updates the quantity when stock allows it", async () => {
      const cart = buildCart([
        { product: { toString: () => PRODUCT_ID }, size: "M", quantity: 2 },
      ]);
      mockedCartFindOne
        .mockResolvedValueOnce(cart)
        .mockReturnValueOnce(populatedCartQuery(cart));
      mockedProductFindById.mockResolvedValue(buildProduct());

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: 5 },
      });
      const res = createMockResponse();

      await cartController.updateCartItem(req, res, jest.fn());

      expect(cart.products[0].quantity).toBe(5);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("responds 400 when the requested quantity exceeds the stock", async () => {
      const cart = buildCart([
        { product: { toString: () => PRODUCT_ID }, size: "M", quantity: 2 },
      ]);
      mockedCartFindOne.mockResolvedValue(cart);
      mockedProductFindById.mockResolvedValue(buildProduct());

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { productId: PRODUCT_ID, size: "M", quantity: 50 },
      });
      const res = createMockResponse();

      await cartController.updateCartItem(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Not enough quantity available",
      });
    });
  });

  describe("removeFromCart", () => {
    it("responds 400 when the size param is missing", async () => {
      const req = createMockRequest({
        user: { _id: USER_ID },
        params: { productId: PRODUCT_ID },
      });
      const res = createMockResponse();

      await cartController.removeFromCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("responds 404 when the item is not inside the cart", async () => {
      const cart = buildCart();
      mockedCartFindOne.mockResolvedValue(cart);

      const req = createMockRequest({
        user: { _id: USER_ID },
        params: { productId: PRODUCT_ID, size: "M" },
      });
      const res = createMockResponse();

      await cartController.removeFromCart(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Product not found in cart",
      });
    });

    it("removes the item and returns the refreshed cart", async () => {
      const cart = buildCart([
        { product: { toString: () => PRODUCT_ID }, size: "M", quantity: 2 },
      ]);
      mockedCartFindOne
        .mockResolvedValueOnce(cart)
        .mockReturnValueOnce(populatedCartQuery(cart));

      const req = createMockRequest({
        user: { _id: USER_ID },
        params: { productId: PRODUCT_ID, size: "M" },
      });
      const res = createMockResponse();

      await cartController.removeFromCart(req, res, jest.fn());

      expect(cart.products).toHaveLength(0);
      expect(cart.save).toHaveBeenCalledTimes(1);
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        message: "Product removed from cart",
      });
    });
  });
});
