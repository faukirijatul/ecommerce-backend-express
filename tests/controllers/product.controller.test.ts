import * as productController from "../../src/controllers/product.controller.js";
import {
  createMockRequest,
  createMockResponse,
  getLastJsonBody,
} from "../helpers/mockExpress.js";

jest.mock("../../src/models/product.model.js", () => {
  const save = jest.fn().mockResolvedValue(undefined);
  const deleteOne = jest.fn().mockResolvedValue(undefined);
  const ctor = jest
    .fn()
    .mockImplementation((doc: Record<string, unknown>) => ({
      ...doc,
      save,
      deleteOne,
    }));

  return {
    __esModule: true,
    default: Object.assign(ctor, {
      find: jest.fn(),
      countDocuments: jest.fn(),
      findById: jest.fn(),
    }),
  };
});

jest.mock("../../src/config/cloudinary.js", () => ({
  __esModule: true,
  uploadImage: jest.fn(),
  deleteImage: jest.fn(),
}));

// eslint-disable-next-line import/first
import Product from "../../src/models/product.model.js";
// eslint-disable-next-line import/first
import { uploadImage, deleteImage } from "../../src/config/cloudinary.js";

const mockedFind = Product.find as unknown as jest.Mock;
const mockedCountDocuments = Product.countDocuments as unknown as jest.Mock;
const mockedFindById = Product.findById as unknown as jest.Mock;
const mockedUploadImage = uploadImage as unknown as jest.Mock;
const mockedDeleteImage = deleteImage as unknown as jest.Mock;

const buildQueryChain = (result: unknown) => ({
  sort: jest.fn().mockReturnThis(),
  skip: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  select: jest.fn().mockResolvedValue(result),
});

const buildProduct = (overrides: Record<string, unknown> = {}) => ({
  _id: "product-1",
  name: "Kaos Polos",
  description: "Kaos katun",
  price: 100000,
  image: [{ public_id: "img-1", url: "https://cdn.test/img-1.png" }],
  category: "Men",
  subCategory: "Topwear",
  sizes: [{ size: "M", quantity: 5 }],
  sold: 2,
  save: jest.fn().mockResolvedValue(undefined),
  deleteOne: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

describe("controllers/product.controller", () => {
  describe("getAllProducts", () => {
    it("returns products with pagination metadata", async () => {
      const products = [{ _id: "product-1", name: "Kaos Polos" }];
      const chain = buildQueryChain(products);
      mockedFind.mockReturnValue(chain);
      mockedCountDocuments.mockResolvedValue(3);

      const req = createMockRequest({ query: { page: "2", limit: "2" } });
      const res = createMockResponse();

      await productController.getAllProducts(req, res, jest.fn());

      expect(chain.skip).toHaveBeenCalledWith(2);
      expect(chain.limit).toHaveBeenCalledWith(2);
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        products,
        pagination: {
          currentPage: 2,
          totalPages: 2,
          totalProducts: 3,
          limit: 2,
        },
      });
    });

    it("builds a case-insensitive search query and sanitizes sort fields", async () => {
      const chain = buildQueryChain([]);
      mockedFind.mockReturnValue(chain);
      mockedCountDocuments.mockResolvedValue(0);

      const req = createMockRequest({
        query: {
          search: "kaos",
          category: "Men",
          subCategory: ["Topwear", "Bottomwear"],
          sortBy: "hackerField",
          sortOrder: "asc",
        },
      });
      const res = createMockResponse();

      await productController.getAllProducts(req, res, jest.fn());

      expect(mockedFind).toHaveBeenCalledWith({
        $or: [
          { name: { $regex: "kaos", $options: "i" } },
          { description: { $regex: "kaos", $options: "i" } },
        ],
        category: "Men",
        subCategory: { $in: ["Topwear", "Bottomwear"] },
      });
      // Unknown sort fields fall back to createdAt, asc order.
      expect(chain.sort).toHaveBeenCalledWith({ createdAt: 1 });
    });

    it("responds 500 when the query fails", async () => {
      mockedFind.mockImplementation(() => {
        throw new Error("db down");
      });

      const req = createMockRequest();
      const res = createMockResponse();

      await productController.getAllProducts(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
      expect(getLastJsonBody(res)).toMatchObject({
        success: false,
        message: "Failed to get all products",
        error: "db down",
      });
    });
  });

  describe("getProductById", () => {
    it("responds 404 when the product does not exist", async () => {
      mockedFindById.mockResolvedValue(null);

      const req = createMockRequest({ params: { id: "missing" } });
      const res = createMockResponse();

      await productController.getProductById(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
      expect(getLastJsonBody(res)).toEqual({
        success: false,
        message: "Product not found",
      });
    });

    it("returns the stripped down product shape", async () => {
      mockedFindById.mockResolvedValue(buildProduct());

      const req = createMockRequest({ params: { id: "product-1" } });
      const res = createMockResponse();

      await productController.getProductById(req, res, jest.fn());

      const body = getLastJsonBody<{ product: Record<string, unknown> }>(res);
      expect(body.product.image).toEqual([{ url: "https://cdn.test/img-1.png" }]);
      expect(body.product.sizes).toEqual([{ size: "M", quantity: 5 }]);
      expect(body.product).not.toHaveProperty("save");
    });
  });

  describe("addProduct", () => {
    it("responds 400 when no image is uploaded", async () => {
      const req = createMockRequest({ files: [], body: {} });
      const res = createMockResponse();

      await productController.addProduct(req, res, jest.fn());

      expect(mockedUploadImage).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toEqual({
        success: false,
        message: "Image is required",
      });
    });

    it("uploads the images and creates the product", async () => {
      mockedUploadImage.mockResolvedValue({
        public_id: "cloud-1",
        secure_url: "https://cdn.test/cloud-1.png",
      });

      const req = createMockRequest({
        files: [{ originalname: "a.png" }],
        body: {
          name: "Kaos",
          description: "Katun",
          price: "150000",
          category: "Men",
          subCategory: "Topwear",
          sizes: JSON.stringify([{ size: "L", quantity: 3 }]),
        },
      });
      const res = createMockResponse();

      await productController.addProduct(req, res, jest.fn());

      expect(mockedUploadImage).toHaveBeenCalledWith(
        { originalname: "a.png" },
        "rupaka/products"
      );
      expect(res.status).toHaveBeenCalledWith(201);

      const body = getLastJsonBody<{ product: Record<string, unknown> }>(res);
      expect(body.product).toMatchObject({
        name: "Kaos",
        price: 150000,
        sizes: [{ size: "L", quantity: 3 }],
        image: [
          {
            public_id: "cloud-1",
            url: "https://cdn.test/cloud-1.png",
          },
        ],
      });
    });

    it("rolls back uploaded images when the product cannot be saved", async () => {
      mockedUploadImage.mockResolvedValue({
        public_id: "cloud-1",
        secure_url: "https://cdn.test/cloud-1.png",
      });

      const req = createMockRequest({
        files: [{ originalname: "a.png" }],
        body: {
          name: "Kaos",
          description: "Katun",
          price: "150000",
          category: "Men",
          subCategory: "Topwear",
          // invalid JSON makes the controller throw after the upload
          sizes: "not-json",
        },
      });
      const res = createMockResponse();

      await productController.addProduct(req, res, jest.fn());

      expect(mockedDeleteImage).toHaveBeenCalledWith("cloud-1");
      expect(res.status).toHaveBeenCalledWith(500);
      expect(getLastJsonBody(res)).toMatchObject({
        success: false,
        message: "Add Product Failed",
      });
    });
  });

  describe("updateProduct", () => {
    it("responds 404 when the product does not exist", async () => {
      mockedFindById.mockResolvedValue(null);

      const req = createMockRequest({ params: { id: "missing" }, body: {} });
      const res = createMockResponse();

      await productController.updateProduct(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("keeps existing images, deletes removed ones and saves", async () => {
      const product = buildProduct({
        image: [
          { public_id: "keep", url: "https://cdn.test/keep.png" },
          { public_id: "drop", url: "https://cdn.test/drop.png" },
        ],
      });
      mockedFindById.mockResolvedValue(product);

      const req = createMockRequest({
        params: { id: "product-1" },
        files: [],
        body: { name: "Kaos Baru", existingImages: ["keep"] },
      });
      const res = createMockResponse();

      await productController.updateProduct(req, res, jest.fn());

      expect(mockedDeleteImage).toHaveBeenCalledWith("drop");
      expect(mockedDeleteImage).toHaveBeenCalledTimes(1);
      expect(product.save).toHaveBeenCalledTimes(1);
      expect(product.name).toBe("Kaos Baru");
      expect(product.image).toEqual([
        { public_id: "keep", url: "https://cdn.test/keep.png" },
      ]);
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe("deleteProduct", () => {
    it("responds 404 when the product does not exist", async () => {
      mockedFindById.mockResolvedValue(null);

      const req = createMockRequest({ params: { id: "missing" } });
      const res = createMockResponse();

      await productController.deleteProduct(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("removes the cloudinary images and deletes the document", async () => {
      const product = buildProduct({
        image: [
          { public_id: "img-1", url: "https://cdn.test/img-1.png" },
          { public_id: "img-2", url: "https://cdn.test/img-2.png" },
        ],
      });
      mockedFindById.mockResolvedValue(product);

      const req = createMockRequest({ params: { id: "product-1" } });
      const res = createMockResponse();

      await productController.deleteProduct(req, res, jest.fn());

      expect(mockedDeleteImage).toHaveBeenCalledWith("img-1");
      expect(mockedDeleteImage).toHaveBeenCalledWith("img-2");
      expect(product.deleteOne).toHaveBeenCalledTimes(1);
      expect(getLastJsonBody(res)).toMatchObject({
        success: true,
        message: "Product deleted",
      });
    });
  });
});
