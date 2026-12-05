const errorResponse = (description: string) => ({
  description,
  content: {
    "application/json": {
      schema: { $ref: "#/components/schemas/Error" },
    },
  },
});

const jsonResponse = (description: string, schema: object) => ({
  description,
  content: {
    "application/json": { schema },
  },
});

const authRefs = [{ cookieAuth: [] }];
const noAuth: object[] = [];

export const swaggerSpec = {
  openapi: "3.0.3",
  info: {
    title: "Rupaka API",
    version: "1.0.0",
    description:
      "REST API for the Rupaka e-commerce store. Authentication uses the `token` and `refreshToken` cookies set on login.",
  },
  servers: [{ url: "/api/v1", description: "Current server" }],
  tags: [
    { name: "Users" },
    { name: "Products" },
    { name: "Cart" },
    { name: "Orders" },
  ],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "token",
        description: "Falls back to the `refreshToken` cookie when `token` is expired.",
      },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          message: { type: "string" },
          error: { type: "string", description: "Raw exception message (5xx only)" },
        },
      },
      Role: { type: "string", enum: ["user", "admin"] },
      OrderStatus: {
        type: "string",
        enum: [
          "Unpaid",
          "Placed",
          "Processing",
          "Shipped",
          "Delivered",
          "Cancelled",
          "Returned",
        ],
      },
      PaymentMethod: { type: "string", enum: ["cod", "online"] },
      User: {
        type: "object",
        properties: {
          _id: { type: "string" },
          name: { type: "string" },
          email: { type: "string", format: "email" },
          role: { $ref: "#/components/schemas/Role" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      Image: {
        type: "object",
        properties: {
          public_id: { type: "string" },
          url: { type: "string", format: "uri" },
        },
      },
      SizeStock: {
        type: "object",
        properties: {
          size: { type: "string", example: "M" },
          quantity: { type: "integer", example: 10 },
        },
      },
      ProductSummary: {
        type: "object",
        properties: {
          _id: { type: "string" },
          name: { type: "string" },
          description: { type: "string" },
          price: { type: "number" },
          image: { type: "array", items: { $ref: "#/components/schemas/Image" } },
          sold: { type: "integer" },
          category: { type: "string" },
          subCategory: { type: "string" },
        },
      },
      Product: {
        type: "object",
        properties: {
          _id: { type: "string" },
          name: { type: "string" },
          description: { type: "string" },
          price: { type: "number" },
          image: {
            type: "array",
            items: {
              type: "object",
              properties: { url: { type: "string", format: "uri" } },
            },
          },
          category: { type: "string" },
          subCategory: { type: "string" },
          sizes: { type: "array", items: { $ref: "#/components/schemas/SizeStock" } },
          sold: { type: "integer" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      Pagination: {
        type: "object",
        properties: {
          currentPage: { type: "integer" },
          totalPages: { type: "integer" },
          totalProducts: { type: "integer" },
          limit: { type: "integer" },
        },
      },
      CartItem: {
        type: "object",
        properties: {
          product: {
            type: "object",
            properties: {
              _id: { type: "string" },
              name: { type: "string" },
              price: { type: "number" },
              image: { type: "array", items: { $ref: "#/components/schemas/Image" } },
              category: { type: "string" },
              subCategory: { type: "string" },
            },
          },
          size: { type: "string" },
          quantity: { type: "integer" },
        },
      },
      Cart: {
        type: "object",
        properties: {
          _id: { type: "string" },
          user: { type: "string" },
          products: { type: "array", items: { $ref: "#/components/schemas/CartItem" } },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      OrderLineItem: {
        type: "object",
        properties: {
          product: { type: "string", description: "Product ObjectId" },
          quantity: { type: "integer" },
          size: { type: "string" },
        },
      },
      DeliveryData: {
        type: "object",
        required: ["fullName", "phone", "email", "city", "state"],
        properties: {
          fullName: { type: "string" },
          phone: { type: "string", example: "+6281234567890" },
          email: { type: "string", format: "email" },
          street: { type: "string" },
          city: { type: "string" },
          state: { type: "string" },
          zipCode: { type: "string" },
          country: { type: "string" },
        },
      },
      OrderCreateRequest: {
        type: "object",
        required: ["paymentMethod", "products", "amount", "deliveryFee", "totalAmount", "deliveryData"],
        properties: {
          paymentMethod: { $ref: "#/components/schemas/PaymentMethod" },
          products: { type: "array", items: { $ref: "#/components/schemas/OrderLineItem" } },
          amount: { type: "number", description: "Subtotal of all line items" },
          deliveryFee: { type: "number" },
          totalAmount: { type: "number", description: "amount + deliveryFee" },
          deliveryData: { $ref: "#/components/schemas/DeliveryData" },
        },
      },
      Order: {
        type: "object",
        properties: {
          _id: { type: "string" },
          user: { type: "string" },
          products: { type: "array", items: { $ref: "#/components/schemas/OrderLineItem" } },
          amount: { type: "number" },
          deliveryFee: { type: "number" },
          totalAmount: { type: "number" },
          deliveryData: { $ref: "#/components/schemas/DeliveryData" },
          paymentMethod: { $ref: "#/components/schemas/PaymentMethod" },
          status: { $ref: "#/components/schemas/OrderStatus" },
          payment: { type: "boolean" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
  paths: {
    "/users/register": {
      post: {
        tags: ["Users"],
        summary: "Create an account",
        security: noAuth,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "email", "password"],
                properties: {
                  name: { type: "string", example: "Budi Santoso" },
                  email: { type: "string", format: "email", example: "budi@example.com" },
                  password: { type: "string", minLength: 8, example: "password123" },
                },
              },
            },
          },
        },
        responses: {
          "201": jsonResponse("User registered", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Register successful" },
              user: { $ref: "#/components/schemas/User" },
            },
          }),
          "400": errorResponse("Duplicate email, invalid email, or password shorter than 8 characters"),
          "500": errorResponse("Register failed"),
        },
      },
    },
    "/users/login": {
      post: {
        tags: ["Users"],
        summary: "Authenticate and set auth cookies",
        security: noAuth,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": jsonResponse("Login successful; `token` and `refreshToken` cookies are set", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Login successful" },
              user: { $ref: "#/components/schemas/User" },
            },
          }),
          "400": errorResponse("Invalid email or password"),
          "500": errorResponse("Login failed"),
        },
      },
    },
    "/users/me": {
      get: {
        tags: ["Users"],
        summary: "Get the current user's profile",
        security: authRefs,
        responses: {
          "200": jsonResponse("Profile", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              user: { $ref: "#/components/schemas/User" },
            },
          }),
          "400": errorResponse("User not found"),
          "401": errorResponse("Unauthorized"),
          "403": errorResponse("Invalid token"),
        },
      },
    },
    "/users/profile": {
      put: {
        tags: ["Users"],
        summary: "Update own profile",
        description: "All fields are optional. Sending no recognised field returns 400.",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  email: { type: "string", format: "email" },
                  password: { type: "string", minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          "200": jsonResponse("User updated", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "User updated successfully" },
              user: { $ref: "#/components/schemas/User" },
            },
          }),
          "400": errorResponse("Validation failure or no update data"),
          "404": errorResponse("User not found"),
          "500": errorResponse("Update user failed"),
        },
      },
    },
    "/users/logout": {
      delete: {
        tags: ["Users"],
        summary: "Clear auth cookies",
        security: authRefs,
        responses: {
          "200": jsonResponse("Logout successful", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Logout successful" },
            },
          }),
          "401": errorResponse("Unauthorized"),
        },
      },
    },
    "/products": {
      get: {
        tags: ["Products"],
        summary: "List products",
        security: noAuth,
        parameters: [
          { name: "search", in: "query", schema: { type: "string" }, description: "Case-insensitive match on name and description" },
          {
            name: "category",
            in: "query",
            schema: { type: "array", items: { type: "string" } },
            style: "form",
            explode: true,
            description: "Repeatable; e.g. `?category=Men&category=Women`",
          },
          {
            name: "subCategory",
            in: "query",
            schema: { type: "array", items: { type: "string" } },
            style: "form",
            explode: true,
            description: "Repeatable",
          },
          {
            name: "sortBy",
            in: "query",
            schema: { type: "string", enum: ["price", "sold", "createdAt"], default: "createdAt" },
          },
          {
            name: "sortOrder",
            in: "query",
            schema: { type: "string", enum: ["asc", "desc"], default: "desc" },
          },
          { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, default: 40 } },
        ],
        responses: {
          "200": jsonResponse("Product list", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              products: { type: "array", items: { $ref: "#/components/schemas/ProductSummary" } },
              pagination: { $ref: "#/components/schemas/Pagination" },
            },
          }),
          "500": errorResponse("Failed to get all products"),
        },
      },
      post: {
        tags: ["Products"],
        summary: "Create a product (admin)",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["name", "description", "price", "category", "subCategory", "sizes", "images"],
                properties: {
                  name: { type: "string" },
                  description: { type: "string" },
                  price: { type: "string", description: "Numeric value sent as text" },
                  category: { type: "string", example: "Men" },
                  subCategory: { type: "string", example: "Topwear" },
                  sizes: {
                    type: "string",
                    description: "JSON array string",
                    example: '[{"size":"M","quantity":5}]',
                  },
                  images: {
                    type: "array",
                    maxItems: 5,
                    items: { type: "string", format: "binary" },
                    description: "Image files (`image/*`, max 5 MB each)",
                  },
                },
              },
            },
          },
        },
        responses: {
          "201": jsonResponse("Product created", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Product added" },
              product: { $ref: "#/components/schemas/Product" },
            },
          }),
          "400": errorResponse("Image is required"),
          "401": errorResponse("Unauthorized"),
          "403": errorResponse("Invalid token or insufficient role"),
          "500": errorResponse("Add product failed"),
        },
      },
    },
    "/products/{id}": {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      get: {
        tags: ["Products"],
        summary: "Get product details",
        security: noAuth,
        responses: {
          "200": jsonResponse("Product found", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Product found" },
              product: { $ref: "#/components/schemas/Product" },
            },
          }),
          "404": errorResponse("Product not found"),
          "500": errorResponse("Server error (also returned for a malformed ObjectId)"),
        },
      },
      put: {
        tags: ["Products"],
        summary: "Update a product (admin)",
        description:
          "All text fields are optional. `existingImages` lists `public_id`s to keep; omitting it deletes all existing images.",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  description: { type: "string" },
                  price: { type: "string" },
                  category: { type: "string" },
                  subCategory: { type: "string" },
                  sizes: { type: "string", description: "JSON array string" },
                  existingImages: {
                    type: "array",
                    items: { type: "string" },
                    description: "`public_id` values of images to keep",
                  },
                  images: {
                    type: "array",
                    maxItems: 5,
                    items: { type: "string", format: "binary" },
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": jsonResponse("Product updated (response has no `success` flag)", {
            type: "object",
            properties: {
              message: { type: "string", example: "Product updated" },
              product: { type: "object" },
            },
          }),
          "401": errorResponse("Unauthorized"),
          "403": errorResponse("Invalid token or insufficient role"),
          "404": errorResponse("Product not found"),
          "500": errorResponse("Update product failed"),
        },
      },
      delete: {
        tags: ["Products"],
        summary: "Delete a product (admin)",
        description: "Also deletes every referenced Cloudinary asset.",
        security: authRefs,
        responses: {
          "200": jsonResponse("Product deleted", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Product deleted" },
              product: { $ref: "#/components/schemas/Product" },
            },
          }),
          "401": errorResponse("Unauthorized"),
          "403": errorResponse("Invalid token or insufficient role"),
          "404": errorResponse("Product not found"),
          "500": errorResponse("Delete product failed"),
        },
      },
    },
    "/cart": {
      get: {
        tags: ["Cart"],
        summary: "Get the current user's cart",
        security: authRefs,
        responses: {
          "200": jsonResponse("Cart (`cart.products` is empty when no cart exists yet)", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              cart: { $ref: "#/components/schemas/Cart" },
            },
          }),
          "401": errorResponse("Unauthorized"),
          "500": errorResponse("Get cart failed"),
        },
      },
    },
    "/cart/add": {
      post: {
        tags: ["Cart"],
        summary: "Add one item to the cart",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["productId", "size", "quantity"],
                properties: {
                  productId: { type: "string" },
                  size: { type: "string", example: "M" },
                  quantity: { type: "integer", example: 2 },
                },
              },
            },
          },
        },
        responses: {
          "200": jsonResponse("Product added to cart", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Product added to cart" },
              cart: { $ref: "#/components/schemas/Cart" },
            },
          }),
          "400": errorResponse("Missing fields, size not available, or not enough stock"),
          "401": errorResponse("Unauthorized"),
          "404": errorResponse("Product not found"),
          "500": errorResponse("Failed add to cart"),
        },
      },
    },
    "/cart/bulk-add": {
      post: {
        tags: ["Cart"],
        summary: "Merge several items into the cart",
        description:
          "Invalid entries (deleted product, missing size, insufficient stock) are skipped silently. `name` is ignored by the server.",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["products"],
                properties: {
                  products: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["productId", "size", "quantity"],
                      properties: {
                        productId: { type: "string" },
                        name: { type: "string" },
                        size: { type: "string" },
                        quantity: { type: "integer" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": jsonResponse("Products merged", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Products added to cart" },
              cart: { $ref: "#/components/schemas/Cart" },
            },
          }),
          "400": errorResponse("Products array is required"),
          "401": errorResponse("Unauthorized"),
          "500": errorResponse("Failed to add products to cart"),
        },
      },
    },
    "/cart/update": {
      put: {
        tags: ["Cart"],
        summary: "Set a line item's quantity",
        description:
          "`quantity` must be greater than 0. To remove a line, use `DELETE /cart/remove/{productId}/{size}`.",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["productId", "size", "quantity"],
                properties: {
                  productId: { type: "string" },
                  size: { type: "string" },
                  quantity: { type: "integer", minimum: 1 },
                },
              },
            },
          },
        },
        responses: {
          "200": jsonResponse("Cart updated", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Cart updated" },
              cart: { $ref: "#/components/schemas/Cart" },
            },
          }),
          "400": errorResponse("Missing fields or not enough stock"),
          "401": errorResponse("Unauthorized"),
          "404": errorResponse("Cart, product, or cart line not found"),
          "500": errorResponse("Failed to update cart"),
        },
      },
    },
    "/cart/remove/{productId}/{size}": {
      delete: {
        tags: ["Cart"],
        summary: "Remove one line item from the cart",
        security: authRefs,
        parameters: [
          { name: "productId", in: "path", required: true, schema: { type: "string" } },
          { name: "size", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": jsonResponse("Product removed from cart", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Product removed from cart" },
              cart: { $ref: "#/components/schemas/Cart" },
            },
          }),
          "400": errorResponse("Product ID and size are required"),
          "401": errorResponse("Unauthorized"),
          "404": errorResponse("Cart or cart line not found"),
        },
      },
    },
    "/order/cod": {
      post: {
        tags: ["Orders"],
        summary: "Place a Cash on Delivery order",
        description:
          "Requires `paymentMethod: \"cod\"`. Decrements stock, increments `sold`, creates the order as `Placed`, and empties the cart.",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/OrderCreateRequest" } },
          },
        },
        responses: {
          "201": jsonResponse("Order created", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Order created successfully" },
              order: { $ref: "#/components/schemas/Order" },
            },
          }),
          "400": errorResponse("Wrong payment method, no products, or unavailable products"),
          "401": errorResponse("Unauthorized"),
          "500": errorResponse("Create order failed"),
        },
      },
    },
    "/order/stripe": {
      post: {
        tags: ["Orders"],
        summary: "Create a Stripe Checkout session for an online payment",
        description:
          "Requires `paymentMethod: \"online\"`. Creates the order as `Unpaid` and returns the hosted Stripe checkout URL. Stock is not decremented on this path.",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/OrderCreateRequest" } },
          },
        },
        responses: {
          "200": jsonResponse("Checkout session created", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Stripe checkout session created" },
              url: { type: "string", format: "uri" },
            },
          }),
          "400": errorResponse("Wrong payment method, no products, or unavailable products"),
          "401": errorResponse("Unauthorized"),
        },
      },
    },
    "/order/verify-stripe": {
      post: {
        tags: ["Orders"],
        summary: "Confirm a Stripe payment",
        description:
          "Called by the frontend success page. Marks the order `Placed` with `payment: true` and clears the cart once Stripe reports the session as paid.",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["orderId", "session_id"],
                properties: {
                  orderId: { type: "string" },
                  session_id: { type: "string", example: "cs_test_a1..." },
                },
              },
            },
          },
        },
        responses: {
          "200": jsonResponse("Payment verified", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Payment Verified" },
              order: { $ref: "#/components/schemas/Order" },
            },
          }),
          "400": errorResponse("Payment not completed or failed"),
          "401": errorResponse("Unauthorized"),
          "404": errorResponse("Order not found"),
          "500": errorResponse("Stripe verify failed"),
        },
      },
    },
    "/order/user-orders": {
      get: {
        tags: ["Orders"],
        summary: "List the current user's orders",
        description: "Newest first, with products populated.",
        security: authRefs,
        responses: {
          "200": jsonResponse("Orders (may be empty)", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              count: { type: "integer" },
              orders: { type: "array", items: { $ref: "#/components/schemas/Order" } },
            },
          }),
          "401": errorResponse("Unauthorized"),
          "500": errorResponse("Failed to retrieve orders"),
        },
      },
    },
    "/order": {
      get: {
        tags: ["Orders"],
        summary: "List all orders (admin listing)",
        security: authRefs,
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 10 } },
          { name: "status", in: "query", schema: { $ref: "#/components/schemas/OrderStatus" } },
          { name: "paymentMethod", in: "query", schema: { $ref: "#/components/schemas/PaymentMethod" } },
          { name: "payment", in: "query", schema: { type: "string", enum: ["true", "false"] } },
          { name: "userId", in: "query", schema: { type: "string" }, description: "Buyer ObjectId" },
          { name: "sortBy", in: "query", schema: { type: "string", default: "createdAt" } },
          { name: "sortOrder", in: "query", schema: { type: "string", enum: ["asc", "desc"], default: "desc" } },
        ],
        responses: {
          "200": jsonResponse("Orders page", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              total: { type: "integer" },
              page: { type: "integer" },
              pages: { type: "integer" },
              limit: { type: "integer" },
              count: { type: "integer" },
              orders: { type: "array", items: { $ref: "#/components/schemas/Order" } },
            },
          }),
          "401": errorResponse("Unauthorized"),
          "500": errorResponse("Failed to retrieve orders"),
        },
      },
    },
    "/order/{orderId}": {
      parameters: [{ name: "orderId", in: "path", required: true, schema: { type: "string" } }],
      get: {
        tags: ["Orders"],
        summary: "Get a single order",
        security: authRefs,
        responses: {
          "200": jsonResponse("Order", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              order: { $ref: "#/components/schemas/Order" },
            },
          }),
          "401": errorResponse("Unauthorized"),
          "404": errorResponse("Order not found"),
          "500": errorResponse("Failed to retrieve order"),
        },
      },
      put: {
        tags: ["Orders"],
        summary: "Update an order's status",
        security: authRefs,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["status"],
                properties: { status: { $ref: "#/components/schemas/OrderStatus" } },
              },
            },
          },
        },
        responses: {
          "200": jsonResponse("Status updated", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string", example: "Order status updated successfully" },
              order: { $ref: "#/components/schemas/Order" },
            },
          }),
          "400": errorResponse("Invalid status"),
          "401": errorResponse("Unauthorized"),
          "404": errorResponse("Order not found"),
          "500": errorResponse("Failed to update order status"),
        },
      },
    },
  },
};

export default swaggerSpec;
