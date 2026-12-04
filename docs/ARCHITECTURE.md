# Architecture

This document explains how the Rupaka API is structured, how a request travels through it, and how
the non-trivial flows (session refresh, cart merging, checkout, image upload) behave.

- [Principles](#principles)
- [Layer responsibilities](#layer-responsibilities)
- [Request lifecycle](#request-lifecycle)
- [Authentication and session lifecycle](#authentication-and-session-lifecycle)
- [Cart lifecycle](#cart-lifecycle)
- [Checkout flows](#checkout-flows)
- [Inventory and consistency](#inventory-and-consistency)
- [Image upload pipeline](#image-upload-pipeline)
- [Configuration loading](#configuration-loading)
- [Error handling strategy](#error-handling-strategy)
- [Testing seams](#testing-seams)
- [Extending the API](#extending-the-api)

---

## Principles

1. **One direction of dependency.** `routes → controllers → (models | config | utils)`. Models and
   utilities never import controllers, and routes never contain business logic.
2. **Thin routes, fat controllers.** A route file is a declarative list of `path + guard + handler`.
   All validation, database access and response shaping lives in the controller.
3. **Cookies are the session.** No token is ever returned in a JSON body, so the browser cannot leak
   credentials to JavaScript in production.
4. **Fail explicitly.** Business-rule violations return `4xx` with a readable `message`; only truly
   unexpected exceptions become `500` with an `error` string.
5. **The product document is the source of truth.** Prices, names and stock in a cart or an order
   are always re-read from MongoDB or populated from it, never trusted from the client payload.

---

## Layer responsibilities

| Layer | Files | Owns | Must not |
|---|---|---|---|
| **Bootstrap** | `src/index.ts`, `src/app.ts` | Port binding, middleware order, CORS, route mounting, DB connection | Contain business logic |
| **Routing** | `src/routes/*.route.ts` | URL shape, HTTP verbs, guard composition, multer wiring | Query the database |
| **Middleware** | `src/middleware/*.ts` | Auth/role enforcement, upload parsing and validation | Write responses other than auth failures |
| **Controllers** | `src/controllers/*.controller.ts` | Input validation, orchestration, persistence, response envelope | Know about URLs or Express routers |
| **Models** | `src/models/*.model.ts` | Schema shape, enums, defaults, indexes, timestamps | Perform HTTP or Cloudinary calls |
| **Config** | `src/config/*.ts` | Database connection, Cloudinary client, upload/delete helpers | Know about request/response |
| **Utilities** | `src/utils/jwt.ts` | Token signing and cookie issuance/removal | Read the database |
| **Types** | `src/types/*.ts` | Domain interfaces, request bodies, `Request.user` augmentation | Contain runtime logic |

---

## Request lifecycle

```text
1. Node receives the request (src/index.ts → express app); `X-Powered-By` is disabled
2. express.json({ limit: "1mb" }) / express.urlencoded({ extended: true })   → req.body
3. cookieParser()                                            → req.cookies
4. morgan("dev" | "combined")                                → access log (skipped when NODE_ENV=test)
5. cors({ origin: allow-list, credentials: true, maxAge })    → preflight (cached 24 h) or pass-through
6. Cache-Control tagging for `GET /api/v1/products*`          → public, s-maxage=60, swr=300
7. Router match on /api/v1/<group><path>
8. Guards in declaration order:
      checkAuth          → 401/403 or req.user + optional token refresh
      checkRole("admin") → 403 when the role mismatches
      upload.array(...)  → parses multipart into req.files (memory storage)
9. Controller:
      a. read req.user / req.body / req.params / req.query / req.files
      b. validate, short-circuiting with 4xx
      c. query or mutate Mongoose models
      d. call Cloudinary / Stripe when required
      e. res.status(...).json({ success, message, ...payload })
10. catch block → res.status(500).json({ success: false, message, error })
```

### Middleware order matters

- Body parsers run before `cookieParser`/`cors` so error responses can carry JSON.
- `cors` runs before routers, so `401`/`403` responses reach the browser with the right headers.
- The cache-header middleware sits between `cors` and the routers: it only tags `GET /api/v1/products*`
  with `Cache-Control`, leaving authenticated and mutating routes uncacheable.
- `checkAuth` runs before `checkRole`, because the role guard reads `req.user`.
- `upload.array("images", 5)` runs **after** the guards, so unauthenticated requests are rejected
  before any file is buffered in memory.

```ts
// src/routes/product.route.ts
router.post(
  "/",
  checkAuth,
  checkRole("admin"),
  upload.array("images", 5),
  productController.addProduct
);
```

## Authentication and session lifecycle

Two JWTs are issued on login, both carrying only `{ id }`:

| Token | Cookie | Lifetime | Secret |
|---|---|---|---|
| Access | `token` | 5 minutes | `JWT_SECRET` |
| Refresh | `refreshToken` | 30 days | `JWT_REFRESH_TOKEN_SECRET` |

Cookie options (`src/utils/jwt.ts`):

```ts
const isProduction = process.env.NODE_ENV === "production";

const baseCookieOptions = {
  httpOnly: isProduction,          // readable in dev to simplify local debugging
  secure: isProduction,            // HTTPS-only in production
  sameSite: isProduction ? "none" : "lax",
  path: "/",
};
```

### Silent refresh

```text
Browser                     checkAuth                         MongoDB
   │  request (cookies)         │                                │
   ├───────────────────────────►│                                │
   │                            │ token cookie?                  │
   │                            │   yes ─► verify JWT ──────────► User.findById
   │                            │            ├─ valid ─► req.user = user, next()
   │                            │            └─ invalid ─► 403 "Invalid token"
   │                            │   no  ─► refreshToken? ── yes ─► verify JWT
   │                            │            ├─ valid ─► User.findById
   │                            │            │            createToken(user, res)
   │                            │            │            (new `token` cookie)
   │                            │            └─ invalid ─► 403 "Invalid token"
   │                            └─ neither ─► 401 "Unauthorized"
```

Because the `token` cookie's `maxAge` equals the JWT `expiresIn`, an expired access token normally
disappears from the browser and the request arrives with only `refreshToken` — exactly the path that
renews it. A token that is present but invalid (tampered, wrong secret) produces `403` instead of a
silent refresh.

### Role enforcement

```ts
export const checkRole = (role: Role): RequestHandler => (req, res, next) => {
  if (!req.user || req.user.role !== role) {
    return res.status(403).json({ success: false, message: "Unauthorized" });
  }
  next();
};
```

`checkAuth` attaches the full Mongoose document, so controllers can read `req.user._id`,
`req.user.role`, etc. without a second query. Only product write routes use `checkRole("admin")`
today; see [Known limitations](../README.md#known-limitations) for the order routes.

---

## Cart lifecycle

```text
Guest (frontend)                     API                              MongoDB
────────────────                     ───                              ───────
addToLocalCart                (no request; persisted in localStorage)
        │
        │ login succeeds
        ▼
ShopeContextProvider
  reads localStorage["cartItems"]
  POST /cart/bulk-add  ─────────────► bulkAddToCart
                                       for each item:
                                         Product.findById ──────────► products
                                         skip if missing/size/stock
                                         merge on (product, size)
                                       cart.save() ────────────────► carts
  ◄──────── { cart (populated) }
  clear localStorage
  GET /cart ────────────────────────► getCart ─────────────────────► carts
  ◄──────── { cart }
        │
add / update / remove ──────────────► addToCart | updateCartItem | removeFromCart
  ◄──────── { cart (populated) }        state.items = cart.products
```

Backend rules:

- The cart is created lazily on the first successful `POST /cart/add` (or `POST /cart/bulk-add`).
- Line items are deduplicated by `(product, size)`, so the same product in `M` and `L` are two lines.
- Every mutating response returns the *entire* populated cart, which lets the frontend replace its
  Redux slice wholesale instead of reconciling locally.
- `GET /cart` never `404`s: a missing cart is reported as `{ success: true, cart: { products: [] } }`.

Known subtlety: `bulkAddToCart` validates each item inside a loop and `continue`s on failure, so a
partially valid payload succeeds. This is intentional — a stale `localStorage` cart that references a
deleted product should not block the rest of the merge.

---

## Checkout flows

### Cash on Delivery

```text
POST /api/v1/order/cod
  1. paymentMethod !== "cod"            → 400
  2. products empty                     → 400
  3. checkProductsAvailability(products)
        Product.findById per item
        missing product / missing size / insufficient stock →
            { available: false, productId, name, size, message }
  4. any unavailable                    → 400 { unavailableProducts }
  5. Product.findByIdAndUpdate per item
        $inc: { "sizes.$[size].quantity": -qty, sold: +qty }
        arrayFilters: [{ "size.size": size }]
  6. Order.create({ status: "Placed", payment: false })
  7. Cart.updateOne({ user }, { $set: { products: [] } })
  8. 201 { order }
```

Step 5 uses an array filter so the decrement targets only the purchased size, and the stock decrement
plus `sold` increment happen in one atomic update per product.

### Stripe Checkout

```text
POST /api/v1/order/stripe
  1. paymentMethod !== "online"          → 400
  2. products empty                      → 400
  3. stock validation (same helper as COD)
  4. Order.create({ status: "Unpaid", payment: false })
  5. stripe.checkout.sessions.create({
        mode: "payment",
        payment_method_types: ["card"],
        line_items: products (idr, unit_amount = price * 100)
                    + delivery fee line when deliveryFee > 0,
        success_url: `${ORIGIN}/success?orderId=<id>&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url:  `${ORIGIN}/cart`,
        metadata: { userId, totalAmount },
     })
  6. 200 { url: session.url }        → frontend does window.location.replace(url)

Stripe-hosted page → user pays → redirect to /success?orderId=...&session_id=...

POST /api/v1/order/verify-stripe
  1. Order.findById(orderId)             → 404 when missing
  2. stripe.checkout.sessions.retrieve(session_id)
  3. session.payment_status !== "paid"   → 400 "Payment not completed or failed"
  4. Order.findByIdAndUpdate(orderId, { status: "Placed", payment: true })
  5. Cart.updateOne({ user }, { $set: { products: [] } })
  6. 200 { order }
```

Step 4 of `/stripe` deliberately does **not** touch inventory: the customer may abandon the hosted
checkout page, and stock would then be reserved forever. The trade-off is that paid online orders do
not reduce `sizes[].quantity`/`sold` — documented as a known limitation.

There is no webhook handler; confirmation relies on the browser returning to `/success`. If the user
closes the browser after paying, the order stays `Unpaid` until an admin changes the status.

---

## Inventory and consistency

| Concern | Implementation | Notes |
|---|---|---|
| Stock read | `product.sizes.find(s => s.size === size)` | Missing size ⇒ not purchasable |
| Stock check (cart) | `sizeObj.quantity < quantity` → `400` | Checked before every add/update |
| Stock check (checkout) | `checkProductsAvailability()` returns per-item results | All items validated before any write |
| Stock decrement | `$inc: { "sizes.$[size].quantity": -qty, sold: +qty }` with `arrayFilters` | One atomic update per product; COD only |
| Cart clearing | `Cart.findOneAndUpdate({ user }, { $set: { products: [] } })` | Runs after the order is persisted |
| Sold counter | `sold` incremented alongside the stock decrement | Drives the "Best Sellers" query |

Limitations worth knowing:

- There is no transaction spanning *stock decrement → order insert → cart clear*. A failure between
  steps leaves partial state (for example stock reduced without an order). MongoDB multi-document
  transactions would be the upgrade path.
- Product writes are not idempotent; retrying `POST /products` creates duplicates.
- `sold` is monotonically incremented and never recomputed from orders.

---

## Image upload pipeline

```text
multipart/form-data
  images[] (≤5 files, ≤5 MB each, image/* only)
        │
        ▼
Multer memoryStorage            src/middleware/multer.ts
  fileFilter: mimetype.startsWith("image/")   → otherwise Error("Only image files are allowed")
  limits.fileSize: 5 * 1024 * 1024
        │  req.files
        ▼
uploadImage(file, folder)       src/config/cloudinary.ts
  base64 = file.buffer.toString("base64")
  format = file.mimetype.split("/")[1]
  cloudinary.uploader.upload(`data:image/${format};base64,${base64}`, {
    folder,
    transformation: [
      { width: 500, height: 500, crop: "pad", background: "white" },
      { quality: "auto" },
      { fetch_format: "auto" },
    ],
  })
        │  [{ public_id, secure_url }]
        ▼
Product.image = images.map(u => ({ public_id: u.public_id, url: u.secure_url }))
```

- **Rollback on failure** — `addProduct` keeps the uploaded `UploadApiResponse[]` in a local variable
  and, inside the `catch`, calls `deleteImage(public_id)` for each one before returning `500`.
- **Update semantics** — `updateProduct` uploads new files first, deletes the assets whose
  `public_id` is not listed in `existingImages`, then saves
  `image = [...keptImages, ...newImages]`.
- **Deletion** — `deleteProduct` removes every Cloudinary asset before deleting the document.
- **Transformation** — every product image is normalised to 500×500, white-padded, auto-quality and
  auto-format, so list and detail views rely on a consistent aspect ratio.

---



---

## Configuration loading

```text
src/index.ts  →  import "dotenv/config"        (loads .env into process.env)
                    │
                    ├── src/app.ts → import "dotenv/config" → connectDb()
                    ├── src/config/cloudinary.ts → cloudinary.config({ ... })
                    ├── src/utils/jwt.ts → reads NODE_ENV at module load
                    └── src/controllers/order.controller.ts → new Stripe(process.env.STRIPE_SECRET_KEY)
```

Implications:

- `NODE_ENV` is read **once** when `src/utils/jwt.ts` is evaluated; changing it at runtime does not
  change cookie flags.
- `new Stripe(undefined)` throws at import time if `STRIPE_SECRET_KEY` is missing, so the variable is
  mandatory even if only catalog endpoints are used.
- `allowedOrigins` is computed once at startup from `CLIENT_URL`; rotating the allow-list requires a
  restart.
- Tests inject deterministic values through `tests/setupEnv.ts`, which runs before any module import.

---

## Error handling strategy

```ts
try {
  const product = await Product.findById(id);
  if (!product) {
    return res.status(404).json({ success: false, message: "Product not found" });
  }
  /* ... */
  return res.status(200).json({ success: true, message: "Product updated", product });
} catch (error) {
  console.error(error);
  return res
    .status(500)
    .json({ success: false, message: "Update Product Failed", error: (error as Error).message });
}
```

- Expected failures use early `return res.status(...)`, keeping the happy path linear.
- `catch` blocks are per controller; there is no Express error middleware, so the raw message is
  included in the response body for debuggability.
- `checkAuth` deliberately distinguishes `401` (no credentials) from `403` (bad credentials), which
  the frontend uses to decide between redirecting to `/login` and surfacing an error.

---

## Testing seams

The design keeps controllers testable without a database or network:

| Dependency | How it is swapped in tests |
|---|---|
| `User`, `Product`, `Cart`, `Order` | `jest.mock("../../src/models/*.model.js")` with chained query mocks |
| `src/config/cloudinary.js` | `jest.mock` returning `uploadImage` / `deleteImage` mocks |
| `stripe` package | `jest.mock("stripe")` exposing `checkout.sessions.create/retrieve` |
| `jsonwebtoken` | Real implementation in middleware tests; `jwt.verify` spied where needed |
| Express `req`/`res` | `tests/helpers/mockExpress.ts` chainable mocks |

See [`TESTING.md`](TESTING.md) for concrete examples.

---

## Extending the API

Adding a new authenticated resource (for example reviews) follows this recipe:

1. **Types** — add the domain interface and request body to `src/types/index.ts`.
2. **Model** — create `src/models/review.model.ts` following the existing schema style
   (`{ timestamps: true }`, explicit enums, `{ _id: false }` on embedded subdocuments).
3. **Controller** — create `src/controllers/review.controller.ts` with `RequestHandler` exports that
   validate input, use `req.user!._id`, and always return `{ success, message?, ...payload }`.
4. **Routes** — create `src/routes/review.route.ts`, compose the guards
   (`checkAuth`, `checkRole("admin")`, `upload.array(...)` when needed) and export the router.
5. **Mount** — register it in `src/app.ts` under `${apiVersion}/reviews`.
6. **Tests** — add `tests/controllers/review.controller.test.ts` using the existing mocks; add a
   middleware test only if you introduce a new guard.
7. **Docs** — update [`API.md`](API.md), this file, and the endpoint table in the README.



---
