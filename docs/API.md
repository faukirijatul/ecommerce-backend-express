# API Reference

Complete reference for the Rupaka REST API.

- [Conventions](#conventions)
- [Authentication](#authentication)
- [Users](#users) — register, login, profile, logout
- [Products](#products) — catalog CRUD, search, pagination
- [Cart](#cart) — add, bulk add, read, update, remove
- [Orders](#orders) — COD, Stripe, verification, history, admin listing, status updates
- [Enumerations](#enumerations)
- [Status code summary](#status-code-summary)

---

## Conventions

| Item | Value |
|---|---|
| Base URL (local) | `http://localhost:8500` |
| Base path | `/api/v1` |
| Interactive docs (Swagger UI) | `/api-docs` |
| Request body | `application/json` (products use `multipart/form-data`) |
| Auth transport | Cookies: `token` (5 min) and `refreshToken` (30 days) |
| Credentials | Frontend must send `withCredentials: true` / `credentials: "include"` |
| CORS | Only origins listed in `CLIENT_URL` (comma-separated) are allowed; preflights are cached for 24 h |
| Caching | `GET /products*` sends `Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300` plus an `ETag`, so repeat reads are cheap while edits still propagate within a minute |
| Server header | `X-Powered-By` is disabled |

### Response envelope

Successful responses always include `"success": true`. Most also include a human-readable
`message` and the relevant resource:

```jsonc
{
  "success": true,
  "message": "Product found",
  "product": { /* ... */ }
}
```

Error responses use `"success": false`:

```jsonc
{ "success": false, "message": "Product not found" }
```

`5xx` responses additionally carry an `error` string with the raw exception message.

### Access levels

| Symbol | Meaning |
|---|---|
| 🟢 Public | No cookie required. |
| 🔐 Auth | Valid `token` cookie, or a valid `refreshToken` cookie (which refreshes the `token`). |
| 🛡️ Admin | 🔐 Auth **and** `req.user.role === "admin"`. |

### Pagination

Endpoints that paginate return their paging metadata in one of two shapes:

```jsonc
// Products
"pagination": { "currentPage": 1, "totalPages": 3, "totalProducts": 24, "limit": 10 }

// Orders
"total": 24, "page": 1, "pages": 3, "limit": 10, "count": 10
```

---

## Authentication

### Cookies issued on login

| Cookie | Lifetime | Payload | Flags (development) | Flags (production) |
|---|---|---|---|---|
| `token` | 5 minutes | `{ id: <userId> }` | `sameSite=lax`, `secure=false` | `httpOnly`, `secure`, `sameSite=none` |
| `refreshToken` | 30 days | `{ id: <userId> }` | `sameSite=lax`, `secure=false` | `httpOnly`, `secure`, `sameSite=none` |

`checkAuth` behaviour:

1. No `token` and no `refreshToken` → `401 { success: false, message: "Unauthorized" }`.
2. `token` present and valid → loads the user, sets `req.user`, continues.
3. `token` present but invalid/expired → `403 { success: false, message: "Invalid token", error }`.
4. Only `refreshToken`, valid → loads the user, issues a new `token` cookie, continues.
5. Only `refreshToken`, invalid/expired → `403 { success: false, message: "Invalid token", error }`.
6. User referenced by a valid token no longer exists → `401 Unauthorized`.

---

## Users

Base path: `/api/v1/users`

### POST `/register` — create an account 🟢

```jsonc
{
  "name": "Budi Santoso",
  "email": "budi@example.com",
  "password": "password123"
}
```

Validation order: duplicate email → email format → password length (min 8). The password is hashed
with bcrypt (cost 10) and never returned.

| Status | Body |
|---|---|
| `201` | `{ "success": true, "user": { "_id", "name", "email", "role", "createdAt", "updatedAt" }, "message": "Register successful" }` |
| `400` | `{ "success": false, "message": "User already exists" }` |
| `400` | `{ "success": false, "message": "Invalid email address" }` |
| `400` | `{ "success": false, "message": "Password must be at least 8 characters" }` |
| `500` | `{ "success": false, "message": "Register Failed", "error": "..." }` |

### POST `/login` — authenticate 🟢

```jsonc
{ "email": "budi@example.com", "password": "password123" }
```

On success the response sets both auth cookies.

| Status | Body |
|---|---|
| `200` | `{ "success": true, "user": { /* without password */ }, "message": "Login successful" }` |
| `400` | `{ "success": false, "message": "Invalid email or password" }` (unknown email or wrong password) |
| `400` | `{ "success": false, "message": "Invalid email address" }` |
| `500` | `{ "success": false, "message": "Login Failed", "error": "..." }` |

### GET `/me` — current profile 🔐

Returns the authenticated user without the password field.

| Status | Body |
|---|---|
| `200` | `{ "success": true, "user": { ... }, "message": "Get user profile successful" }` |
| `400` | `{ "success": false, "message": "User not found" }` |
| `401` | `{ "success": false, "message": "Unauthorized" }` |

### PUT `/profile` — update own profile 🔐

All fields optional; only changed fields are written. Sending no recognised field returns `400`.

```jsonc
{ "name": "Budi S.", "email": "budi.s@example.com", "password": "newPassword123" }
```

| Status | Body |
|---|---|
| `200` | `{ "success": true, "user": { ... }, "message": "User updated successfully" }` |
| `400` | `"Name cannot be empty"` / `"Invalid email address"` / `"Email already in use"` / `"Password must be at least 8 characters"` / `"No update data provided"` |
| `404` | `{ "success": false, "message": "User not found" }` |
| `500` | `{ "success": false, "message": "Update user failed", "error": "..." }` |

### DELETE `/logout` — clear auth cookies 🔐

| Status | Body |
|---|---|
| `200` | `{ "success": true, "message": "Logout successful" }` |

---

## Products

Base path: `/api/v1/products`

### POST `/` — create a product 🛡️ Admin

`Content-Type: multipart/form-data`

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | text | yes | |
| `description` | text | yes | |
| `price` | text (numeric) | yes | Converted with `Number()` |
| `category` | text | yes | e.g. `Men`, `Women`, `Kids` |
| `subCategory` | text | yes | e.g. `Topwear`, `Bottomwear`, `Dresses`, `Accessories` |
| `sizes` | text (JSON) | yes | `[{"size":"M","quantity":5}]` — parsed with `JSON.parse` |
| `images` | file (repeatable) | yes | Field name **`images`**, max 5, `image/*`, 5 MB each |

Images are streamed to Cloudinary (`rupaka/products` folder) with a 500×500 white-padded
transformation, `quality=auto` and `fetch_format=auto`. If the database write fails, every uploaded
image is deleted again.

| Status | Body |
|---|---|
| `201` | `{ "success": true, "message": "Product added", "product": { ... } }` |
| `400` | `{ "success": false, "message": "Image is required" }` |
| `401`/`403` | Auth failures from `checkAuth` / `checkRole("admin")` |
| `500` | `{ "success": false, "message": "Add Product Failed", "error": "..." }` |

```bash
curl -b cookies.txt -X POST http://localhost:8500/api/v1/products \
  -F "name=Classic Tee" \
  -F "description=100% cotton" \
  -F "price=149000" \
  -F "category=Men" \
  -F "subCategory=Topwear" \
  -F 'sizes=[{"size":"M","quantity":10},{"size":"L","quantity":4}]' \
  -F "images=@tee-front.jpg" \
  -F "images=@tee-back.jpg"
```

### GET `/` — list products 🟢

| Query | Type | Default | Notes |
|---|---|---|---|
| `search` | string | `""` | Case-insensitive regex over `name` and `description` |
| `category` | string \| string[] | — | `?category=Men&category=Women` becomes `$in` |
| `subCategory` | string \| string[] | — | Same multi-value behaviour |
| `sortBy` | `price` \| `sold` \| `createdAt` | `createdAt` | Any other value silently falls back to `createdAt` |
| `sortOrder` | `asc` \| `desc` | `desc` | Anything other than `asc` sorts descending |
| `page` | number | `1` | Clamped to a minimum of `1` |
| `limit` | number | `40` | Clamped to a minimum of `1` |

The projection returns `name`, `description`, `price`, `image` (**first image only**), `sold`,
`category`, `subCategory` — `sizes` is intentionally omitted from list responses.

```jsonc
{
  "success": true,
  "message": "Get all products successful",
  "products": [
    {
      "_id": "6617...",
      "name": "Classic Tee",
      "description": "100% cotton",
      "price": 149000,
      "image": [{ "public_id": "rupaka/products/abc", "url": "https://res.cloudinary.com/..." }],
      "sold": 12,
      "category": "Men",
      "subCategory": "Topwear"
    }
  ],
  "pagination": { "currentPage": 1, "totalPages": 3, "totalProducts": 24, "limit": 10 }
}
```

| Status | Body |
|---|---|
| `200` | As above |
| `500` | `{ "success": false, "message": "Failed to get all products", "error": "..." }` |

### GET `/:id` — product detail 🟢

Unlike the list endpoint, the detail payload includes every image (`{ url }` only, `public_id`
stripped) and the full `sizes` array.

```jsonc
{
  "success": true,
  "message": "Product found",
  "product": {
    "_id": "6617...",
    "name": "Classic Tee",
    "description": "100% cotton",
    "price": 149000,
    "image": [{ "url": "https://res.cloudinary.com/..." }],
    "category": "Men",
    "subCategory": "Topwear",
    "sizes": [{ "size": "M", "quantity": 10 }],
    "sold": 12,
    "createdAt": "...",
    "updatedAt": "..."
  }
}
```

| Status | Body |
|---|---|
| `200` | As above |
| `404` | `{ "success": false, "message": "Product not found" }` |
| `500` | `{ "success": false, "message": "Server Error", "error": "..." }` — also returned for a malformed ObjectId |

### PUT `/:id` — update a product 🛡️ Admin

`Content-Type: multipart/form-data`. Every text field is optional; omitted fields keep their current
value.

| Field | Notes |
|---|---|
| `name`, `description`, `category`, `subCategory` | Replaced when truthy |
| `price` | Replaced when truthy (converted with `Number()`) |
| `sizes` | JSON string, parsed and replaces the array when provided |
| `existingImages` | Array of `public_id` values to **keep**. Omitted ⇒ treated as `[]` ⇒ all existing images are deleted from Cloudinary |
| `images` | New files to append (max 5, `image/*`, 5 MB) |

| Status | Body |
|---|---|
| `200` | `{ "message": "Product updated", "product": { name, description, price, image: [{ url }], category, subCategory, sizes, sold, createdAt, updatedAt } }` |
| `404` | `{ "success": false, "message": "Product not found" }` |
| `500` | `{ "success": false, "message": "Update Product Failed", "error": "..." }` |

> The update response has **no `success` flag and no `_id`** — see
> [Known limitations](../README.md#known-limitations).

### DELETE `/:id` — delete a product 🛡️ Admin

Deletes every Cloudinary asset referenced by the product, then removes the document. The deleted
product is echoed back in the response.

| Status | Body |
|---|---|
| `200` | `{ "success": true, "message": "Product deleted", "product": { ... } }` |
| `404` | `{ "success": false, "message": "Product not found" }` |
| `500` | `{ "success": false, "message": "Delete Product Failed", "error": "..." }` |

---

## Cart

Base path: `/api/v1/cart` — every route requires 🔐 auth.

A user owns at most one cart, created lazily on the first successful add. Line items are keyed by
`(product, size)`: adding the same product in the same size increases `quantity` instead of creating
a second line. Cart responses populate `products[].product` with `name`, `price`, `image`,
`category` and `subCategory` only.

### POST `/add` — add one item 🔐

```jsonc
{ "productId": "6617...", "size": "M", "quantity": 2 }
```

Steps: validate body → load product (`404` if missing) → verify the size exists → verify stock →
create or mutate the cart → save → return the populated cart.

| Status | Body |
|---|---|
| `200` | `{ "success": true, "message": "Product added to cart", "cart": { user, products: [{ product, size, quantity }] } }` |
| `400` | `"Product ID, size and quantity are required"` |
| `400` | `"Size not available for this product"` |
| `400` | `"Not enough quantity available"` |
| `404` | `"Product not found"` |
| `500` | `{ "success": false, "message": "Failed add to cart", "error": "..." }` |

### POST `/bulk-add` — merge several items 🔐

Used by the frontend after login to push a guest's `localStorage` cart to the server. Invalid entries
(product deleted, size missing, insufficient stock) are **skipped silently**; the request still
returns `200`.

```jsonc
{
  "products": [
    { "productId": "6617...", "name": "Classic Tee", "size": "M", "quantity": 2 },
    { "productId": "6618...", "name": "Denim Jacket", "size": "L", "quantity": 1 }
  ]
}
```

> `name` is accepted but ignored by the backend — the product document is always the source of truth.

| Status | Body |
|---|---|
| `200` | `{ "success": true, "message": "Products added to cart", "cart": { ... } }` |
| `400` | `{ "success": false, "message": "Products array is required" }` |
| `500` | `{ "success": false, "message": "Failed to add products to cart", "error": "..." }` |

### GET `/` — read the cart 🔐

| Status | Body |
|---|---|
| `200` | `{ "success": true, "cart": { _id, user, products: [...], createdAt, updatedAt } }` |
| `200` | `{ "success": true, "cart": { "products": [] } }` when the user has no cart yet |
| `500` | `{ "success": false, "message": "Get Cart Failed", "error": "..." }` |

### PUT `/update` — set a line-item quantity 🔐

```jsonc
{ "productId": "6617...", "size": "M", "quantity": 3 }
```

- `quantity > 0` → validated against the product's stock and written.
- `quantity <= 0` → the controller intends to remove the line item, but the earlier
  `!quantity` check rejects `0` first, so removal must go through `DELETE /remove/...`.

| Status | Body |
|---|---|
| `200` | `{ "success": true, "message": "Cart updated", "cart": { ... } }` |
| `400` | `"Product ID, size and quantity are required"` / `"Not enough quantity available"` |
| `404` | `"Cart not found"` / `"Product not found in cart"` / `"Product not found"` |
| `500` | `{ "success": false, "message": "Failed to update cart", "error": "..." }` |

### DELETE `/remove/:productId/:size` — remove one line 🔐

```bash
curl -b cookies.txt -X DELETE http://localhost:8500/api/v1/cart/remove/6617abcd.../M
```

| Status | Body |
|---|---|
| `200` | `{ "success": true, "message": "Product removed from cart", "cart": { ... } }` |
| `400` | `{ "success": false, "message": "Product ID and size are required" }` |
| `404` | `"Cart not found"` / `"Product not found in cart"` |
## Orders

Base path: `/api/v1/order` — every route requires 🔐 auth.

> Route order matters: `GET /user-orders` is registered before `GET /:orderId`, so `user-orders` is
> not swallowed by the parameterised route.

### Order creation payload

```jsonc
{
  "paymentMethod": "cod",            // "online" for /stripe
  "products": [
    { "product": "6617...", "quantity": 2, "size": "M" }
  ],
  "amount": 298000,                  // subtotal of all line items
  "deliveryFee": 10000,
  "totalAmount": 308000,             // amount + deliveryFee
  "deliveryData": {
    "fullName": "Budi Santoso",
    "phone": "+6281234567890",
    "email": "budi@example.com",
    "street": "Jl. Merdeka 1",
    "city": "Bandung",
    "state": "Jawa Barat",
    "zipCode": "40111",
    "country": "Indonesia"
  }
}
```

`street`, `zipCode` and `country` are optional in the schema; `fullName`, `phone`, `email`, `city`
and `state` are required.

### POST `/cod` — Cash on Delivery 🔐

1. Rejects anything but `paymentMethod: "cod"`.
2. Rejects an empty `products` array.
3. Validates every line item against current stock.
4. Atomically decrements `sizes.$[size].quantity` and increments `sold` per product.
5. Creates the order with `status: "Placed"` and `payment: false`.
6. Empties the user's cart.

| Status | Body |
|---|---|
| `201` | `{ "success": true, "message": "Order created successfully", "order": { ... } }` |
| `400` | `{ "success": false, "message": "This endpoint is only for COD orders. Please use the appropriate endpoint for other payment methods." }` |
| `400` | `{ "success": false, "message": "No products found" }` |
| `400` | `{ "success": false, "message": "Some products are not available", "unavailableProducts": [{ "available": false, "productId": "...", "name": "...", "size": "M", "message": "Only 2 items available for Classic Tee in size M, requested 5" }] }` |
| `500` | `{ "success": false, "message": "Create Order Failed", "error": "..." }` |

### POST `/stripe` — online payment 🔐

1. Rejects anything but `paymentMethod: "online"`.
2. Validates stock (read-only — inventory is **not** decremented on this path).
3. Creates the order with `status: "Unpaid"` and `payment: false`.
4. Creates a Stripe Checkout Session (`mode: "payment"`, `payment_method_types: ["card"]`,
   currency `idr`, `unit_amount = price * 100`), adding a "Delivery Fee" line when
   `deliveryFee > 0`.
5. Returns the hosted checkout URL; the frontend redirects the browser to it.

Redirect URLs:

```text
success_url = ${ORIGIN}/success?orderId=<orderId>&session_id={CHECKOUT_SESSION_ID}
cancel_url  = ${ORIGIN}/cart
```

| Status | Body |
|---|---|
| `200` | `{ "success": true, "message": "Stripe checkout session created", "url": "https://checkout.stripe.com/c/pay/..." }` |
| `400` | `"This endpoint is only for Online payments. ..."` / `"No products found"` / `"Some products are not available"` |
### POST `/verify-stripe` — confirm a payment 🔐

Called by the frontend `/success` page with the query parameters Stripe appended to the success URL.

```jsonc
{ "orderId": "6617...", "session_id": "cs_test_a1..." }
```

Behaviour: load the order (`404` if missing) → retrieve the Stripe session → require
`payment_status === "paid"` → set `status: "Placed"` and `payment: true` → clear the cart.

| Status | Body |
|---|---|
| `200` | `{ "success": true, "message": "Payment Verified", "order": { ... } }` |
| `400` | `{ "success": false, "message": "Payment not completed or failed" }` |
| `404` | `{ "success": false, "message": "Order not found" }` |
| `500` | `{ "success": false, "message": "Strype Verify Failed", "error": "..." }` |

### GET `/user-orders` — current user's history 🔐

Returns the authenticated user's orders, newest first, with each line item's product populated
(`name`, `price`, first `image`).

| Status | Body |
|---|---|
| `200` | `{ "success": true, "count": 2, "orders": [ ... ] }` |
| `200` | `{ "success": true, "message": "No orders found for this user", "orders": [] }` |
| `500` | `{ "success": false, "message": "Failed to retrieve orders", "error": "..." }` |

### GET `/` — all orders (admin listing) 🔐

| Query | Type | Default | Notes |
|---|---|---|---|
| `page` | number | `1` | |
| `limit` | number | `10` | |
| `status` | order status | — | Exact match |
| `paymentMethod` | `cod` \| `online` | — | Exact match |
| `payment` | `"true"` \| `"false"` | — | Parsed as `payment === "true"` |
| `userId` | ObjectId string | — | Filters by buyer |
| `sortBy` | field name | `createdAt` | Not whitelisted server-side |
| `sortOrder` | `asc` \| `desc` | `desc` | |

Each order populates its products (`name`, `price`, first image) and its user (`email`, `fullName`).

```jsonc
{
  "success": true,
  "total": 42,
  "page": 1,
  "pages": 5,
  "limit": 10,
  "count": 10,
  "orders": [ /* ... */ ]
}
```

| Status | Body |
|---|---|
| `200` | As above |
| `500` | `{ "success": false, "message": "Failed to retrieve orders", "error": "..." }` |

### GET `/:orderId` — single order 🔐

| Status | Body |
|---|---|
| `200` | `{ "success": true, "order": { ... } }` (products and user populated) |
| `404` | `{ "success": false, "message": "Order not found" }` |
| `500` | `{ "success": false, "message": "Failed to retrieve order", "error": "..." }` |

### PUT `/:orderId` — update status 🔐

```jsonc
{ "status": "Shipped" }
```

The status must be one of the enumerated values; anything else is rejected with the allowed list.

| Status | Body |
|---|---|
| `200` | `{ "success": true, "message": "Order status updated successfully", "order": { ... } }` |
| `400` | `{ "success": false, "message": "Order ID is required" }` |
| `400` | `{ "success": false, "message": "Status must be one of: Unpaid, Placed, Processing, Shipped, Delivered, Cancelled, Returned" }` |
| `404` | `{ "success": false, "message": "Order not found" }` |
| `500` | `{ "success": false, "message": "Failed to update order status", "error": "..." }` |

---

## Enumerations

```ts
type Role = "user" | "admin";

type OrderStatus =
  | "Unpaid" | "Placed" | "Processing" | "Shipped"
  | "Delivered" | "Cancelled" | "Returned";

type PaymentMethod = "cod" | "online";
```

---

## Status code summary

| Code | Typical cause |
|---|---|
| `200` | OK |
| `201` | Resource created (user, product, COD order) |
| `400` | Validation failure or business-rule rejection |
| `401` | Not authenticated (no cookies / deleted user) |
| `403` | Invalid token or insufficient role |
| `404` | Resource not found |
| `500` | Unhandled exception |
