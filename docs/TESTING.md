# Testing Guide

The API is tested with **Jest 29** and **ts-jest**, focusing on controller behaviour, middleware
guards and the JWT cookie helpers. No real MongoDB, Cloudinary or Stripe connections are made.

- [Running the suite](#running-the-suite)
- [Configuration](#configuration)
- [Test layout](#test-layout)
- [Shared helpers](#shared-helpers)
- [Mocking strategy](#mocking-strategy)
- [Writing a controller test](#writing-a-controller-test)
- [Writing a middleware test](#writing-a-middleware-test)
- [Common pitfalls](#common-pitfalls)
- [Coverage](#coverage)
- [Current status](#current-status)

---

## Running the suite

```bash
npm test                  # single run
npm run test:coverage     # single run + coverage table
npm run typecheck:tests   # type-check src/ and tests/
```

Both scripts run through `cross-env NODE_ENV=test`, which is also re-asserted by
`tests/setupEnv.ts`. Individual files:

```bash
npx jest tests/controllers/cart.controller.test.ts
npx jest -t "addToCart"          # filter by test name
```

---

## Configuration

`jest.config.mjs`:

```js
export default {
  testEnvironment: "node",
  roots: ["<rootDir>/tests"],
  testMatch: ["**/*.test.ts"],
  setupFiles: ["<rootDir>/tests/setupEnv.ts"],
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.jest.json", isolatedModules: true, diagnostics: false }],
  },
  collectCoverageFrom: ["src/**/*.ts", "!src/index.ts", "!src/types/**"],
  clearMocks: true,
};
```

Why each setting exists:

| Setting | Reason |
|---|---|
| `roots: tests` | Only files under `tests/` are discovered, so `src/` stays free of test code. |
| `setupFiles` (not `setupFilesAfterEach`) | Environment variables must exist **before** modules evaluate (`jwt.ts`, `stripe`, `cloudinary` read `process.env` at import time). |
| `moduleNameMapper` | Source files use ESM-style `./x.js` specifiers; Jest resolves CommonJS, so the extension is stripped. |
| `isolatedModules: true` | Faster transforms, no cross-file type information. |
| `diagnostics: false` | Type errors are reported by `npm run typecheck:tests`, not by the test runner. |
| `clearMocks` | Call history and implementations are cleared between tests; explicit `mockReset()` is still needed for queued `*Once` values (see pitfalls). |
| `testEnvironment: node` | No DOM is required. |

`tsconfig.jest.json` extends the application config but switches to `module: CommonJS`,
`moduleResolution: Node`, adds the `jest` types and includes `tests/**/*.ts`.

---

## Test layout

```text
tests/
├── controllers/
│   ├── user.controller.test.ts
│   ├── product.controller.test.ts
│   ├── cart.controller.test.ts
│   └── order.controller.test.ts
├── middleware/
│   ├── check-auth.test.ts
│   └── check-role.test.ts
├── utils/
│   └── jwt.test.ts
├── helpers/
│   └── mockExpress.ts
└── setupEnv.ts
```

`tests/setupEnv.ts` supplies deterministic values for every variable the app reads:

```ts
process.env.NODE_ENV = "test";
process.env.PORT = "8500";
process.env.DATABASE_URI = "mongodb://127.0.0.1:27017/rupaka_test";
process.env.JWT_SECRET = "test-jwt-secret";
process.env.JWT_REFRESH_TOKEN_SECRET = "test-jwt-refresh-secret";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.ORIGIN = "http://localhost:5173";
process.env.STRIPE_SECRET_KEY = "sk_test_dummy_key";
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";
```

---

## Shared helpers

`tests/helpers/mockExpress.ts` provides a chainable response mock so calls like
`res.status(400).json({})` work naturally:

```ts
export interface MockResponse extends Response {
  status: jest.Mock;
  json: jest.Mock;
  send: jest.Mock;
  cookie: jest.Mock;
  clearCookie: jest.Mock;
}

export const createMockResponse = (): MockResponse => {
  const res = {} as MockResponse;
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  res.cookie = jest.fn().mockReturnValue(res);
  res.clearCookie = jest.fn().mockReturnValue(res);
  return res;
};

export const createMockRequest = (overrides: Record<string, unknown> = {}): Request =>
  ({ cookies: {}, body: {}, params: {}, query: {}, ...overrides } as unknown as Request);

export const getLastJsonBody = <T = Record<string, unknown>>(res: MockResponse): T =>
  res.json.mock.calls[res.json.mock.calls.length - 1][0] as T;
```

Typical assertions:

```ts
expect(res.status).toHaveBeenCalledWith(400);
expect(getLastJsonBody(res)).toEqual({ success: false, message: "Product not found" });
```

---

## Mocking strategy

### Models

Models are replaced module-by-module with `jest.mock`. Query builders are mocked as plain objects so
the chain (`Product.find(...).sort(...).skip(...).limit(...).select(...)`) can be reproduced.

```ts
jest.mock("../../src/models/product.model.js", () => ({
  __esModule: true,
  default: { findById: jest.fn(), findByIdAndUpdate: jest.fn() },
}));

jest.mock("../../src/models/cart.model.js", () => {
  const save = jest.fn().mockResolvedValue(undefined);
  const ctor = jest.fn().mockImplementation((doc) => ({ ...doc, save }));

  return {
    __esModule: true,
    default: Object.assign(ctor, { findOne: jest.fn(), findOneAndUpdate: jest.fn() }),
  };
});

// eslint-disable-next-line import/first
import Cart from "../../src/models/cart.model.js";
// eslint-disable-next-line import/first
import Product from "../../src/models/product.model.js";

const mockedProductFindById = Product.findById as unknown as jest.Mock;
```

Because `jest.mock` is hoisted, the `import` of the mocked module must appear **after** the factory
(the `import/first` disable comment is expected here).

Chainable query stubs:

```ts
const populatedCartQuery = (result: unknown) => ({
  populate: jest.fn().mockResolvedValue(result),
});

const findQuery = (products: unknown[]) => ({
  sort: jest.fn().mockReturnThis(),
  skip: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  select: jest.fn().mockResolvedValue(products),
});
```

### Cloudinary

```ts
jest.mock("../../src/config/cloudinary.js", () => ({
  __esModule: true,
  uploadImage: jest.fn(),
  deleteImage: jest.fn(),
}));

import { uploadImage, deleteImage } from "../../src/config/cloudinary.js";
const mockedUpload = uploadImage as jest.Mock;
```

Use this to assert the rollback path: make the model throw, then expect `deleteImage` to have been
called with each uploaded `public_id`.

### Stripe

```ts
jest.mock("stripe", () => {
  const create = jest.fn();
  const retrieve = jest.fn();
  return jest.fn().mockImplementation(() => ({
    checkout: { sessions: { create, retrieve } },
  }));
});
```

The order controller instantiates `new Stripe(process.env.STRIPE_SECRET_KEY)` at module load, so the
mock factory must itself be callable.

### Time-sensitive token tests

`check-auth.test.ts` signs real tokens with the test secrets, which keeps the middleware test close to
production behaviour:

```ts
const signAccessToken = (id = USER_ID) =>
  jwt.sign({ id }, process.env.JWT_SECRET as string, { expiresIn: "5m" });

const signRefreshToken = (id = USER_ID) =>
  jwt.sign({ id }, process.env.JWT_REFRESH_TOKEN_SECRET as string, { expiresIn: "30d" });
```

---

## Writing a controller test

```ts
import * as cartController from "../../src/controllers/cart.controller.js";
import {
  createMockRequest,
  createMockResponse,
  getLastJsonBody,
} from "../helpers/mockExpress.js";

jest.mock("../../src/models/product.model.js", () => ({
  __esModule: true,
  default: { findById: jest.fn() },
}));

// eslint-disable-next-line import/first
import Product from "../../src/models/product.model.js";

const mockedProductFindById = Product.findById as unknown as jest.Mock;

beforeEach(() => {
  mockedProductFindById.mockReset(); // drop queued mockResolvedValueOnce implementations
});

describe("addToCart", () => {
  it("responds 400 when the requested size is not sold", async () => {
    mockedProductFindById.mockResolvedValue({
      _id: "p1",
      sizes: [{ size: "S", quantity: 3 }],
    });

    const req = createMockRequest({
      user: { _id: "u1" },
      body: { productId: "p1", size: "XL", quantity: 1 },
    });
    const res = createMockResponse();

    await cartController.addToCart(req, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(getLastJsonBody(res)).toEqual({
      success: false,
      message: "Size not available for this product",
    });
  });
});
```

Guidelines:

1. **One behaviour per test.** Validation, not-found and success paths get separate `it` blocks.
2. **Arrange → Act → Assert.** Build mocks, invoke the handler directly, assert on `res.status`,
   `res.json` and model calls.
3. **Always pass `jest.fn()` as `next`**, even when the handler never calls it, so the signature stays
   honest and guarded flows can assert `not.toHaveBeenCalled()`.
4. **Reset in `beforeEach`.** `clearMocks` clears call history but not implementations.
5. **Assert side effects, not just responses** (for example `expect(cart.save).toHaveBeenCalled()`).

---

## Writing a middleware test

```ts
import { checkRole } from "../../src/middleware/check-role.js";
import {
  createMockRequest,
  createMockResponse,
  getLastJsonBody,
} from "../helpers/mockExpress.js";

describe("checkRole", () => {
  it("blocks a non-admin user", () => {
    const req = createMockRequest({ user: { role: "user" } });
    const res = createMockResponse();
    const next = jest.fn();

    checkRole("admin")(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(getLastJsonBody(res)).toEqual({ success: false, message: "Unauthorized" });
  });
});
```

For `checkAuth`, cover all six branches documented in
[ARCHITECTURE.md → Authentication and session lifecycle](ARCHITECTURE.md#authentication-and-session-lifecycle):

1. no cookies → `401`
2. valid access token → `req.user` set, `next()`
3. invalid access token → `403`
4. valid refresh token → new cookie issued, `next()`
5. invalid refresh token → `403`
6. valid token for a deleted user → `401`

---

## Common pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| A later test receives a value queued by an earlier test | `clearMocks` does not clear `mockResolvedValueOnce` queues | `mockFn.mockReset()` in `beforeEach` |
| `Cannot find module '../../src/x.js'` | ESM specifier under CommonJS resolution | Keep the `moduleNameMapper` rule in `jest.config.mjs` |
| `Cannot read properties of undefined (reading 'findOne')` | `jest.mock` factory did not export `default` | Return `{ __esModule: true, default: {...} }` |
| Import of the mocked module returns the real one | `import` was hoisted above `jest.mock` | Import the mocked module after the factory and add `// eslint-disable-next-line import/first` |
| `Stripe` constructor error | The `stripe` mock factory is not callable | Return `jest.fn().mockImplementation(...)` |
| Query chain crash (`sort is not a function`) | Mock returns a plain array | Stub the full chain with `mockReturnThis()` |
| Coverage includes `src/index.ts` | It is excluded intentionally | Leave the exclusion; the file only calls `app.listen` |

---

## Coverage

```bash
npm run test:coverage
```

Coverage is collected from `src/**/*.ts` and excludes `src/index.ts` (pure bootstrap) and
`src/types/**` (type-only declarations). The latest run reports roughly **90% statements**, **87%
branches** and **97% functions** — remaining gaps are defensive `catch` branches and Stripe error
paths.

If you add a branch that is hard to reach (for example a Cloudinary failure during rollback), prefer
an explicit unit test over an ignore comment; the mocks make it cheap to simulate.

---

## Current status

| Metric | Value |
|---|---|
| Suites | 7 |
| Tests | 82 (all passing) |
| Runner config | `jest.config.mjs` + `tsconfig.jest.json` |
| Environment | `node`; env injected by `tests/setupEnv.ts` |

Recommended gate before opening a pull request:

```bash
npm run typecheck && npm run typecheck:tests && npm test
```

