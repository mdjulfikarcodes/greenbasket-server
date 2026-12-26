# GreenBasket Backend (`greenbasket-server`)

## 1. Backend Setup

`greenbasket-server` is the Express.js + TypeScript backend for GreenBasket. It provides MongoDB-backed domain APIs (categories, products, stores, admin store-manager management, admin transaction management, carts, orders including customer order history and cancellation, SSLCommerz payment initialization and verified payment callbacks/IPN, and admin, store-manager, and customer dashboard overview statistics), the health check, and secure server-side verification of Better Auth sessions issued by the frontend-hosted auth server in `greenbasket-client`.

### Technology Stack

| Layer | Technology |
| --- | --- |
| Runtime | Node.js (ESM, `"type": "module"`) |
| Server | Express.js 5 |
| Language | TypeScript (`strict: true`, `NodeNext` modules) |
| Database | MongoDB native driver (`mongodb`) |
| AI SDK | Official Google Gen AI JavaScript/TypeScript SDK (`@google/genai`, server-side only; AI endpoints not enabled yet) |
| Authentication | Server-side verification of Better Auth sessions hosted by `greenbasket-client` (no backend auth server) |
| Configuration | `dotenv` |
| CORS | `cors` |
| Development runner | `tsx` |

### Folder Structure

```text
greenbasket-server/
├── docs/
│   └── PROJECT_DOCUMENTATION.md
├── tests/
│   ├── admin-transactions.test.ts # Admin transaction list/filter/detail tests
│   ├── ai-grocery-assistant.test.ts # Mocked AI grocery assistant auth, validation, recommendation, and error tests
│   ├── checkout-delivery.test.ts # Checkout delivery validation, totals, snapshots, availability tests
│   ├── customer-orders.test.ts   # Customer order list/detail/cancellation tests
│   ├── order-stock.test.ts       # Order stock decrement/restoration integration tests
│   ├── payment-callbacks.test.ts # Verified SSLCommerz callback/IPN and settlement tests
│   ├── payment-init.test.ts      # SSLCommerz payment initialization integration tests
│   └── product-search.test.ts    # Product search, filter, sort, and pagination integration tests
├── src/
│   ├── config/
│   │   ├── db.ts                 # Reusable MongoDB connection
│   │   ├── env.ts                # Loads and validates environment variables
│   │   ├── gemini.ts             # Validated Gemini provider configuration
│   │   └── sslcommerz.ts         # Validated SSLCommerz provider and endpoints
│   ├── constants/
│   │   ├── collections.ts        # Domain collection names
│   │   └── domain.ts             # Payment/order constants and types
│   ├── controllers/
│   │   ├── admin-store-manager.controller.ts # Admin Store Manager API handlers
│   │   ├── admin-transaction.controller.ts # Admin transaction list/detail handlers
│   │   ├── ai-grocery-assistant.controller.ts # AI grocery assistant API handler
│   │   ├── cart.controller.ts       # Cart Management API handlers
│   │   ├── category.controller.ts  # Category API handlers
│   │   ├── dashboard.controller.ts # Admin, Store Manager, and Customer overview handlers
│   │   ├── order.controller.ts     # Customer order + Store Manager order API handlers
│   │   ├── payment-callback.controller.ts # Public verified payment callback/IPN handlers
│   │   ├── payment.controller.ts   # Payment initialization handler
│   │   ├── product.controller.ts   # Product API handlers
│   │   └── store.controller.ts     # Store Management API handlers
│   ├── lib/
│   │   ├── gemini-client.ts       # Lazy server-side Google Gen AI client
│   │   ├── grocery-assistant.ts   # Bounded product catalogue, prompt, output validation, resolution
│   │   ├── payment-settlement.ts # Payment verification settlement and idempotency
│   │   ├── session-verifier.ts   # Trusted frontend-hosted session verification
│   │   └── sslcommerz-client.ts  # SSLCommerz session/validation/status HTTP client
│   ├── middlewares/
│   │   └── auth.middleware.ts    # Trusted session + role guards
│   ├── models/
│   │   ├── collection.utils.ts   # Idempotent collection/index helpers
│   │   ├── store.model.ts        # stores collection access + indexes
│   │   ├── category.model.ts     # categories collection access + indexes
│   │   ├── product.model.ts      # products collection access + indexes
│   │   ├── cart.model.ts         # carts collection access + indexes
│   │   ├── order.model.ts        # orders collection access + indexes
│   │   ├── transaction.model.ts  # transactions collection access + indexes
│   │   └── index.ts              # Model exports + database initializer
│   ├── scripts/
│   │   ├── initial-categories.ts # Shared initial category names, descriptions, images
│   │   ├── seed-categories.ts    # Idempotent initial category seed
│   │   └── update-category-images.ts # Repeatable imageUrl-only category update
│   ├── types/
│   │   ├── common.types.ts       # Timestamps + Better Auth user reference
│   │   ├── store.types.ts
│   │   ├── category.types.ts
│   │   ├── product.types.ts
│   │   ├── cart.types.ts
│   │   ├── order.types.ts
│   │   ├── transaction.types.ts
│   │   └── index.ts
│   ├── routes/
│   │   ├── admin-store-manager.routes.ts # Admin Store Manager API routes
│   │   ├── admin-transaction.routes.ts # Admin transaction API routes
│   │   ├── ai-grocery-assistant.routes.ts # Authenticated AI grocery assistant route
│   │   ├── cart.routes.ts         # Cart Management API routes
│   │   ├── category.routes.ts    # Category API routes
│   │   ├── dashboard.routes.ts   # Admin, Store Manager, and Customer overview API routes
│   │   ├── order.routes.ts       # Customer order + Store Manager order API routes
│   │   ├── product.routes.ts     # Product API routes
│   │   ├── store.routes.ts       # Store Management API routes
│   │   ├── payment.routes.ts     # Payment initialization and public callback/IPN routes
│   │   └── health.routes.ts      # GET /api/health
│   ├── utils/
│   │   ├── http-error.ts         # HTTP error + safe MongoDB error mapping
│   │   ├── mongo-transaction.ts  # Transaction helper with standalone fallback
│   │   └── order-stock.ts        # Shared order stock restoration helpers
│   ├── validations/
│   │   ├── admin-store-manager.validation.ts # Admin Store Manager API validation
│   │   ├── admin-transaction.validation.ts # Admin transaction query and ID validation
│   │   ├── ai-grocery-assistant.validation.ts # AI grocery assistant message validation
│   │   ├── cart.validation.ts     # Cart body, ID, and query validation
│   │   ├── category.validation.ts # Category request validation
│   │   ├── order.validation.ts    # Order creation, ID, status, and query validation
│   │   ├── payment.validation.ts  # Payment init and callback/IPN payload validation
│   │   ├── product.validation.ts  # Product body/query validation
│   │   └── store.validation.ts    # Store body, ID, and query validation
│   ├── app.ts                    # Express app, CORS, JSON parsing, business routes
│   └── server.ts                 # Startup, MongoDB connection, shutdown handling
├── .env                          # Local secrets (gitignored)
├── .gitignore
├── package.json
└── tsconfig.json
```

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the server in watch mode with `tsx` |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled server from `dist/server.js` |
| `npm run seed:categories` | Run the idempotent initial grocery category seed (explicit only; never run on server startup) |
| `npm run update:category-images` | Safely update only the `imageUrl` of the existing initial categories to their royalty-free Unsplash images (repeatable) |
| `npm run test:order-stock` | Run the order stock decrement/restoration integration tests against the configured DB and auth server |
| `npm run test:customer-orders` | Run the customer order list/detail/cancellation integration tests against the configured DB and auth server |
| `npm run test:checkout` | Run the checkout, delivery-information, totals, snapshot, and availability integration tests against the configured DB and auth server |
| `npm run test:admin-transactions` | Run the admin transaction list, filter, pagination, detail, role-guard, and cleanup integration tests against the configured DB and auth server |
| `npm run test:payments` | Run the SSLCommerz payment initialization integration tests (mocked SSLCommerz network) against the configured DB and auth server |
| `npm run test:payment-callbacks` | Run the SSLCommerz success/fail/cancel/IPN verification, settlement, idempotency, and stock/cart integration tests (mocked SSLCommerz network) against the configured DB |
| `npm run test:products` | Run the product keyword search, filters, sorting, pagination, validation, backward-compatibility, and cleanup integration tests against the configured DB |
| `npm run test:ai-assistant` | Run the mocked AI grocery assistant API tests for authentication, input validation, recommendations, output resolution, missing configuration, malformed output, and provider errors (no live Gemini call or database mutation) |

The server loads `.env` from the `greenbasket-server` directory, validates required variables, connects to MongoDB, initializes the domain collections and indexes, and only then starts listening. The HTTP port comes from the optional `PORT` variable (default `5000`). Authentication endpoints are hosted by `greenbasket-client`, not by this server.

### Health Check

`GET /api/health` returns HTTP `200`:

```json
{
  "status": "ok",
  "service": "greenbasket-server",
  "timestamp": "2026-12-18T04:19:46.815Z"
}
```

---

## 2. MongoDB Connection

Implemented in `src/config/db.ts` using `MongoClient` from the native `mongodb` driver.

- Reads the connection string from `process.env.MONGODB_URI` through `src/config/env.ts`; no credentials are hardcoded.
- Creates one shared `MongoClient` and one shared `Db` instance.
- `connectToDatabase()` connects once and caches the connection promise, so later calls reuse the same connection pool.
- The database name is taken from the path in `MONGODB_URI` (for example `mongodb://host:27017/greenbasket`). If the URI has no database name (common with MongoDB Atlas SRV URIs), the server uses the `greenbasket` database.
- Connection failures throw a clear error with any URI credentials redacted; `server.ts` logs the failure and exits instead of starting a broken server.
- `closeDatabaseConnection()` closes the client during `SIGINT`/`SIGTERM` shutdown.
- Order creation uses `src/utils/mongo-transaction.ts` to run conditional stock decrements, the order insert, and (for `CASH_ON_DELIVERY` only) the cart-clearing update inside a MongoDB transaction on replica-set/mongos deployments (including the current Atlas deployment). `ONLINE_PAYMENT` orders keep the cart until a verified payment-success callback settles the payment and clears the ordered quantities (§21). Eligible order cancellation uses the same helper to update the order and restore stock atomically on transaction-supported deployments. Standalone deployments that do not support transactions fall back to a best-effort compensating sequence.
- The Better Auth MongoDB adapter shares the same client and database, with `transaction: false` so standalone MongoDB deployments work without replica-set transaction support.

---

## 3. Database Models and Collections

Domain documents are modeled with TypeScript interfaces in `src/types/`, collection names live in `src/constants/collections.ts`, and typed collection access plus indexes are defined in `src/models/`. Everything uses the existing MongoDB Native Driver connection from `src/config/db.ts`; no ODM is used.

### Identifiers and References

- Document references use MongoDB `ObjectId`.
- User references (`customerId`, `storeManagerId`) store the `_id` ObjectId of the existing Better Auth `user` document, typed as `BetterAuthUserId = ObjectId` in `src/types/common.types.ts`.
- No separate `users` collection is created. Better Auth's `user`, `session`, `account`, and `verification` collections are not modified by the domain models.
- Every domain document includes `createdAt: Date` and `updatedAt: Date`.
- Monetary values (`regularPrice`, `discountedPrice`, `price`, `subtotal`, `discount`, `deliveryCharge`, `totalPayable`, `amount`) are stored as numbers without a hardcoded currency.
- Domain constants in `src/constants/domain.ts`:
  - `PAYMENT_METHODS`: `CASH_ON_DELIVERY`, `ONLINE_PAYMENT`
  - `PAYMENT_STATUSES`: `PENDING`, `PAID`, `FAILED`, `REFUNDED`
  - `ORDER_STATUSES`: `PENDING`, `CONFIRMED`, `PROCESSING`, `SHIPPED`, `DELIVERED`, `CANCELLED`

### Collections

| Collection | Interface | Fields |
| --- | --- | --- |
| `stores` | `Store` | `storeName`, `description`, `address`, `contactNumber`, `email?`, `storeManagerId`, `isActive`, `createdAt`, `updatedAt` |
| `categories` | `Category` | `categoryName`, `description`, `imageUrl`, `createdAt`, `updatedAt` |
| `products` | `Product` | `productName`, `description`, `imageUrl`, `categoryId`, `storeId`, `storeManagerId`, `regularPrice`, `discountedPrice?`, `unit`, `stockQuantity`, `createdAt`, `updatedAt` |
| `carts` | `Cart` | `customerId`, `items: CartItem[]` (`productId`, `quantity`), `createdAt`, `updatedAt` |
| `orders` | `Order` | `orderNumber`, `customerId`, `storeId`, `storeManagerId`, `items: OrderItem[]` (`productId`, `name`, `imageUrl`, `price`, `unit`, `quantity`), `subtotal`, `discount`, `deliveryCharge`, `totalPayable`, `deliveryInfo` (`customerName`, `contactNumber`, `address`), `paymentMethod`, `paymentStatus`, `orderStatus`, `createdAt`, `updatedAt` |
| `transactions` | `Transaction` | `transactionId`, `orderId`, `customerId`, `amount`, `paymentMethod`, `paymentStatus`, `transactionTime`, `gatewayPageUrl?`, `gatewaySessionKey?`, `failureReason?`, `valId?`, `bankTranId?`, `gatewayPaymentTime?`, `riskLevel?`, `gatewayStatus?`, `verificationStatus?`, `verifiedAmount?`, `verifiedCurrency?`, `verifiedAt?`, `createdAt`, `updatedAt` |

Field notes:

- `Store.isActive` represents the active/inactive status.
- `Product.discountedPrice` is optional; `regularPrice`, unit, and stock quantity are always stored.
- A cart stores product references and per-product quantities as embedded `items`, and each customer has one cart (unique `customerId` index).
- Orders store a snapshot of each ordered product's name, image URL, price, unit, and quantity so historical orders do not depend on later product edits.

### Indexes

Index definitions are exported by each model and applied by `initializeDatabaseCollections(db)` during server startup. Initialization is idempotent: collections are created only if missing, and `createIndexes` with identical definitions is a no-op on repeated runs.

| Collection | Index name | Key(s) | Options / Purpose |
| --- | --- | --- | --- |
| `stores` | `stores_store_manager_id_idx` | `{ storeManagerId: 1 }` | Store manager lookup |
| `stores` | `stores_is_active_idx` | `{ isActive: 1 }` | Active/inactive store filtering |
| `categories` | `categories_category_name_idx` | `{ categoryName: 1 }` | Category name lookup |
| `products` | `products_store_category_idx` | `{ storeId: 1, categoryId: 1 }` | Products by store and category |
| `products` | `products_category_id_idx` | `{ categoryId: 1 }` | Products by category only |
| `products` | `products_store_manager_id_idx` | `{ storeManagerId: 1 }` | Products by store manager |
| `products` | `products_product_name_idx` | `{ productName: 1 }` | Exact/prefix product name lookup |
| `products` | `products_search_text_idx` | `{ productName: "text", description: "text" }` | Existing full-text product index (`productName` weight `10`, `description` weight `1`); retained for schema compatibility while list keyword search now filters `productName` with an escaped case-insensitive regex |
| `carts` | `carts_customer_id_unique_idx` | `{ customerId: 1 }` | Unique: one cart per customer |
| `carts` | `carts_items_product_id_idx` | `{ "items.productId": 1 }` | Carts referencing a product |
| `orders` | `orders_order_number_unique_idx` | `{ orderNumber: 1 }` | Unique: order number lookup |
| `orders` | `orders_customer_created_at_idx` | `{ customerId: 1, createdAt: -1 }` | Customer order history |
| `orders` | `orders_store_status_created_at_idx` | `{ storeId: 1, orderStatus: 1, createdAt: -1 }` | Store orders filtered by status |
| `orders` | `orders_status_idx` | `{ orderStatus: 1 }` | Orders by status |
| `orders` | `orders_store_manager_created_at_idx` | `{ storeManagerId: 1, createdAt: -1 }` | Store manager order history |
| `transactions` | `transactions_transaction_id_unique_idx` | `{ transactionId: 1 }` | Unique: transaction ID lookup |
| `transactions` | `transactions_order_id_idx` | `{ orderId: 1 }` | Transactions for an order |
| `transactions` | `transactions_order_pending_unique_idx` | `{ orderId: 1 }` | Unique partial index (`partialFilterExpression: { paymentStatus: "PENDING" }`): at most one pending payment attempt per order |
| `transactions` | `transactions_customer_time_idx` | `{ customerId: 1, transactionTime: -1 }` | Customer transactions ordered by time |

Unique indexes are used only where uniqueness is required: `carts.customerId`, `orders.orderNumber`, `transactions.transactionId`, and the partial one-pending-transaction-per-order index `transactions_order_pending_unique_idx`.

### Collection Access

Each model exports a typed `Collection<T>` getter that uses the shared `getDb()` database connection:

```ts
getStoresCollection();
getCategoriesCollection();
getProductsCollection();
getCartsCollection();
getOrdersCollection();
getTransactionsCollection();
```

`initializeDatabaseCollections(db)` in `src/models/index.ts` ensures all six collections and their indexes exist. `server.ts` calls it once after `connectToDatabase()` and before the HTTP server starts listening.

---

## 4. Authentication Architecture (Migration Complete)

### Final Architecture

`greenbasket-client` (Next.js) is the single Better Auth server. It serves Better Auth at `/api/auth/*` under `CLIENT_URL` (local development: `http://localhost:3000`) using Better Auth 1.7.30 and `@better-auth/mongo-adapter` against the shared MongoDB database, its own server-side `BETTER_AUTH_SECRET`, and the default Better Auth collections (`user`, `session`, `account`, `verification`). Existing users, accounts, and sessions remain valid.

`greenbasket-server` (Express) hosts no authentication endpoints and has no Better Auth server configuration. Protected APIs verify each request through the official Better Auth endpoint on the frontend-hosted auth server:

- No second auth server exists, no custom session token format was introduced, and no public session-verification endpoint was exposed by Express.
- Verification is implemented in `src/lib/session-verifier.ts`; authentication and role guards live in `src/middlewares/auth.middleware.ts`.
- The backend does not mount `/api/auth/*`; requests to `/api/auth/*` on the backend return `404`.
- All authentication features (sign-up, sign-in, Google OAuth, sign-out, session management, and user updates) are handled exclusively by `greenbasket-client`.

### Legacy Backend Better Auth Removal (Complete)

Authentication Migration Step 4 removed the legacy Express Better Auth server implementation:

- Deleted `src/lib/auth.ts` (backend Better Auth configuration, schemas, validators, and hooks).
- Removed the `/api/auth/*splat` route mount and `toNodeHandler(auth)` imports from `src/app.ts`.
- Removed the Google OAuth startup import and log from `src/server.ts`.
- Removed the backend `better-auth` and `@better-auth/mongo-adapter` dependencies from `package.json` and `package-lock.json`.
- Removed backend environment validation for `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET`, and removed those keys from the backend local `.env`.
- Kept `src/lib/session-verifier.ts`, `requireAuth`, `requireRoles`, `requireAdmin`, trusted user context, role authorization, account activation checks, and all business APIs unchanged.

### Trusted Session Verification Flow

1. A protected request reaches `requireAuth`.
2. With no `Cookie` header, Express returns `401` without contacting the auth server.
3. `verifySessionCookie()` sends a server-to-server request to `GET ${AUTH_SERVER_URL}/api/auth/get-session?disableCookieCache=true&disableRefresh=true`. Only the browser's `Cookie` header (plus `Accept: application/json`) is forwarded. The request uses `cache: "no-store"`, `redirect: "error"`, and a 5-second timeout. `disableCookieCache` forces an authoritative database-backed check; `disableRefresh` prevents verification from extending session lifetimes.
4. Better Auth validates the signed session cookie and session record in MongoDB, returning `{ session, user }` or `null`.
5. Express validates the response shape, requires `user.id` and `session.userId` to match as 24-character MongoDB ObjectId strings, rejects expired sessions (`expiresAt <= now`), and treats `null` as unauthenticated.
6. Express reads the authoritative user document directly from the MongoDB `user` collection by `_id`. The role and activation status come from this trusted database record, not from the auth response or request data. The role must be one of `ADMIN`, `STORE_MANAGER`, or `NORMAL_USER`; an unsupported or missing role returns `403`.
7. Account activation is enforced: `isActive === false` returns `403`; missing users and missing, invalid, or expired sessions return `401`. An unreachable auth server, non-2xx response, invalid JSON, or malformed payload returns a generic `503` with `"Authentication service is temporarily unavailable."` without exposing internals or secrets.
8. On success, `requireAuth` attaches the trusted context to `response.locals.user` and `response.locals.session = { user }`.

User ID, email, role, and activation status supplied in request bodies, query parameters, or custom headers are never trusted for authentication or authorization. Verification errors are handled through the shared error handler without leaking cookies, tokens, credentials, or auth-server details.

### Middleware Behavior and Role Authorization

`src/middlewares/auth.middleware.ts`:

| Middleware | Behavior |
| --- | --- |
| `requireAuth` | Calls `verifySessionCookie()` to verify the Better Auth session and re-read the trusted MongoDB user. Returns `401` with `"Authentication is required."` for missing/invalid/expired sessions, `403` for deactivated accounts (with the store-manager-specific message for deactivated `STORE_MANAGER` accounts), and attaches the trusted user to `response.locals`. |
| `requireRoles(...allowedRoles)` | Runs after `requireAuth`. Allows only trusted users whose database role is in `allowedRoles`; returns `401` if authentication context is missing or `403` with `"Insufficient permissions for this operation."` otherwise. |
| `requireAdmin` | Runs after `requireAuth`. Allows only trusted users with role `ADMIN`; returns `401` if authentication context is missing or `403` with `"Admin access is required."` for any other role. |

Role usage:

- Public routes (`GET /api/health`, public category/product reads) do not use `requireAuth` and remain accessible without a session.
- `ADMIN`: Category create/update/delete, Store Management, and Admin Store Manager Management.
- `STORE_MANAGER`: Product create/update/delete, with assigned-store ownership enforced from the trusted user ID in the database; denied access to Admin, Store, and Cart routes.
- `NORMAL_USER`: Cart routes only; denied access to product management, Admin, and Store routes.
- Public registration cannot create `ADMIN` accounts; administrators continue to be provisioned outside public sign-up.

### User Roles and Account Activation

- The frontend-hosted Better Auth server's public registration supports `NORMAL_USER` (default) and `STORE_MANAGER`; server-side verification in this backend also recognizes `ADMIN` accounts provisioned in the database.
- `NORMAL_USER` is the default when no role is provided at registration (including Google sign-in).
- `role` is an additional Better Auth `user` field with a server-side Standard Schema validator on the frontend auth server; any public registration value other than `NORMAL_USER` or `STORE_MANAGER` (including `ADMIN`) is rejected with HTTP `400`.
- `databaseHooks.user.create.before` re-validates/defaults the role as defense in depth, and `databaseHooks.user.update.before` rejects attempts to change `role` through `update-user` after registration. These hooks live in the frontend-hosted Better Auth configuration.
- This public role list intentionally does not include `ADMIN`; users cannot register as an administrator.
- Category, Store, and Admin Store Manager endpoints authorize sessions whose trusted database `user.role` is `ADMIN`. Public registration remains unchanged and no public admin registration endpoint exists; admin accounts are provisioned outside public sign-up (for example, by an operator setting `role: "ADMIN"` on an existing Better Auth `user` document).
- Product management and Cart endpoints authorize trusted database roles through the shared `requireAuth` / `requireRoles(...)` / `requireAdmin` middleware in `src/middlewares/auth.middleware.ts`.
- The frontend-hosted Better Auth server's `user.additionalFields` declares `isActive` as a boolean field with `defaultValue: true` and `input: false`. New registrations are active by default, and clients cannot set or clear `isActive` through sign-up or `update-user`.
- Existing user documents without an `isActive` field are treated as active (`isActive !== false`) for backward compatibility.
- The frontend auth server's `databaseHooks.session.create.before` rejects new session creation with `403` when the target user has role `STORE_MANAGER` and `isActive: false`.
- `requireAuth` checks current database activation status for every verified user and returns `403` for deactivated accounts; deactivated `STORE_MANAGER` sessions receive `"This store manager account is deactivated."`. This protects all APIs using `requireAuth`, including Category, Product, Store, Admin, and Cart routes.
- Admin deactivation updates the Better Auth `user` document (`isActive: false`, `updatedAt`) and deletes that manager's Better Auth `session` documents, invalidating existing cookies immediately. Reactivation sets `isActive: true`; the manager must sign in again to obtain a new session.
- No separate users collection or Better Auth admin plugin was added; the existing Better Auth `user` and `session` collections are reused directly.

### CORS and Cookies

- Express CORS allows only `CLIENT_URL` and sets `Access-Control-Allow-Credentials: true`. Requests from other browser origins receive no CORS allow headers. This configuration is required for credentialed frontend requests to `/api/*`; `credentials: "include"` alone is not sufficient without matching CORS headers.
- Active Better Auth session cookies are issued by the frontend-hosted auth server at `CLIENT_URL`:
  - Development (`http://localhost:3000`): Better Auth defaults to `httpOnly: true`, `secure: false`, `sameSite: "lax"`, `path: "/"`.
  - Production: the frontend-hosted server's production cookie settings apply (`httpOnly: true`, `secure: true`, `sameSite: "none"`, `path: "/"` with `NODE_ENV=production`).
- Local cross-port behavior: cookies are scoped by host, not port, so a host-only `localhost` cookie set by `http://localhost:3000` is sent by the browser to `http://localhost:5000` when frontend API requests use `credentials: "include"`. `localhost:3000` and `localhost:5000` are also same-site (site ignores port), so the development `SameSite=Lax` cookie is sent on those credentialed cross-origin requests. Express's CORS configuration must still allow the exact frontend origin with credentials, and the browser must actually include the cookie.
- The backend no longer sets authentication cookies and has no `/api/auth/*` route; the legacy backend Better Auth cookie configuration was removed with `src/lib/auth.ts`.

### Remaining Backend Dependency and Limitations

- Protected Express routes depend on the frontend-hosted Better Auth server being running and reachable at `AUTH_SERVER_URL`. Every protected request performs a server-to-server session verification call, adding latency and a runtime dependency on the frontend auth server. Verification deliberately avoids caching so revoked/expired sessions and role/activation changes take effect immediately; the 5-second timeout returns a safe `503` on auth-server failure. Public routes such as `/api/health` remain available even if the auth server is unavailable.
- In production, `AUTH_SERVER_URL` must point to a trusted auth-server endpoint (prefer HTTPS or a private internal network). Cross-site or cross-subdomain deployments need a deliberate cookie strategy: host-only cookies from `app.example.com` are not sent to `api.example.com`, so deployment should use a same-origin reverse proxy or correctly configured shared domain HTTPS cookies (`SameSite=None; Secure`) in a later deployment step.
- Frontend callers must send credentialed requests (`credentials: "include"`) to the backend API and use the configured `CLIENT_URL` origin; otherwise the browser will not send the session cookie and protected routes return `401`.
- Role and `isActive` values are read directly from MongoDB during verification; operational changes should use the existing Admin APIs or frontend Better Auth hooks rather than ad-hoc database edits.
- Orders and Transactions collections/models exist; the Order API is implemented in §12, while Transactions APIs/collection writes remain outside the completed steps and were not modified.
- The backend no longer requires Better Auth auth-server secrets or Google OAuth credentials; `greenbasket-client` remains responsible for its own `.env` and Better Auth/OAuth configuration.

### Step 4 Verification Summary

- `npm run typecheck` passed; clean `npm run build` passed.
- 79 runtime verification checks passed against temporary backend test instances and temporary test records:
  - frontend-hosted Better Auth login/session verification worked;
  - missing session → `401`; invalid, expired, and wrong-role sessions → `401`/`403`;
  - valid `NORMAL_USER`, `STORE_MANAGER`, and temporary `ADMIN` sessions worked; cross-role access was denied;
  - deactivated `STORE_MANAGER` and `NORMAL_USER` accounts were rejected with `403`; deactivated-manager session revocation returned `401` and sign-in was rejected with `403`;
  - unreachable auth server returned a safe `503` without exposing cookies, secrets, or upstream details;
  - public health/category/product APIs and protected category/product/store/admin-store-manager/cart APIs worked, including Store Manager assigned-store restrictions;
  - legacy backend `GET /api/auth/ok`, `GET /api/auth/get-session`, and `POST /api/auth/sign-in/email` returned `404`;
  - CORS preflight/actual responses preserved allowed-origin + credentials behavior and rejected untrusted origins;
  - all temporary records were removed and existing MongoDB collections/documents were unchanged.
- Existing admin credentials were not used; a temporary test `ADMIN` account was provisioned and removed. ESLint is not configured in `greenbasket-server`.

### Google OAuth

Google OAuth is configured and handled exclusively by the frontend-hosted Better Auth server in `greenbasket-client`. The backend has no Google OAuth client configuration, environment variables, or callback route.

---

## 5. Environment Variable Names

The backend reads its configuration from the existing `greenbasket-server/.env` file. `.env` is listed in `.gitignore` and must never be committed or shared with the frontend.

| Variable | Required | Description |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string (`mongodb://` or `mongodb+srv://`). May include credentials; never hardcode it. |
| `CLIENT_URL` | Yes | Frontend origin allowed by CORS, e.g. `http://localhost:3000`; also the default auth-server URL when `AUTH_SERVER_URL` is unset. |
| `AUTH_SERVER_URL` | No | Base URL of the frontend-hosted Better Auth server used for trusted server-to-server session verification. Defaults to `CLIENT_URL`; must be a trusted `http(s)` URL (for example `http://localhost:3000` locally or an internal service URL in production). |
| `PORT` | No | HTTP port for this backend; defaults to `5000`. |
| `SERVER_URL` | No | Public backend base URL intended for payment callback URLs (e.g. `https://api.example.com`). Validated as an `http(s)` URL with trailing slashes removed; defaults to `http://localhost:${PORT}` for local development. Must use `https://` when `SSLCOMMERZ_STORE_IS_LIVE=true`. |
| `SSLCOMMERZ_STORE_ID` | Yes | SSLCommerz merchant/store ID. Server-side only; validated as 1-128 characters using letters, digits, dots, underscores, or hyphens. Errors never echo the value. |
| `SSLCOMMERZ_STORE_PASS` | Yes | SSLCommerz store password. Server-side only; validated as 1-512 characters without control characters. Errors never echo the value. |
| `SSLCOMMERZ_STORE_IS_LIVE` | No | Mode flag. Defaults to Sandbox when unset/blank or `false`; Live is enabled only when explicitly set to `true` (case-insensitive). Malformed input is rejected with a safe error that does not echo the value. |
| `GEMINI_API_KEY` | No | Server-side Google Gemini API key reserved for the AI Grocery Shopping Assistant. Optional; unset/blank disables AI without affecting non-AI routes. Validated as 1-512 characters without whitespace or control characters; errors never echo the key. Never expose it to the frontend or commit it. |
| `GEMINI_MODEL` | No | Gemini model identifier for server-side AI calls. Validated as 1-128 letters, digits, dots, underscores, or hyphens; defaults to `gemini-helium` when unset or blank. |

Removed from the backend environment in Step 4 (names only, no longer read or required by `greenbasket-server`): `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET`; legacy `NODE_ENV` cookie-mode handling in `src/config/env.ts` was also removed. `greenbasket-client/.env` was not modified and the frontend remains responsible for its Better Auth secrets and OAuth variables.

Frontend configuration (stored in `greenbasket-client`, not in this backend) hosts the Better Auth server at `CLIENT_URL` and its auth client uses `NEXT_PUBLIC_AUTH_BASE_URL` pointing to that frontend origin (for example `http://localhost:3000`), while `NEXT_PUBLIC_API_URL` points to this backend API (for example `http://localhost:5000/api`). Frontend API requests must include credentials so the session cookie is sent to the backend.

---

## 6. Authentication Endpoints (Frontend-Hosted)

The single Better Auth server is hosted by `greenbasket-client` (Next.js) at `/api/auth/*` on `CLIENT_URL` (local development: `http://localhost:3000`). The frontend Better Auth client (`NEXT_PUBLIC_AUTH_BASE_URL=http://localhost:3000` locally) uses those standard routes.

`greenbasket-server` does not mount or expose any `/api/auth/*` endpoint; requests to `/api/auth/*` on the backend are no longer matched by any route and return `404`. Express does not expose a new session-verification endpoint; `requireAuth` only consumes the standard Better Auth `GET ${AUTH_SERVER_URL}/api/auth/get-session` endpoint as a server-to-server client.

Standard Better Auth routes available on the frontend-hosted auth server include:

| Method and Path | Purpose |
| --- | --- |
| `POST /api/auth/sign-up/email` | Email/password registration (accepts `name`, `email`, `password`, `image`, and optional `role`) |
| `POST /api/auth/sign-in/email` | Email/password login and session cookie creation |
| `POST /api/auth/sign-in/social` | Social sign-in start (for example `{ "provider": "google", "callbackURL": "/" }`) |
| `GET /api/auth/callback/google` | Google OAuth callback (only functional when Google credentials are configured) |
| `GET /api/auth/get-session` | Returns the current session and user (including `role` and `isActive`), or `null`; used by Express for trusted server-to-server verification with `disableCookieCache=true&disableRefresh=true` |
| `POST /api/auth/sign-out` | Ends the current session and clears the session cookie |
| `POST /api/auth/update-user` | Updates allowed profile fields (`role` and `isActive` cannot be changed) |
| `GET /api/auth/ok` | Better Auth health/readiness check |

- Sign-in for a deactivated `STORE_MANAGER` (`isActive: false`) is rejected with `403` by the `databaseHooks.session.create.before` hook, and no session is created.
- `GET /api/auth/get-session` exposes the account's activation status as `user.isActive`.

Example registration request:

```http
POST /api/auth/sign-up/email
Content-Type: application/json
Origin: http://localhost:3000

{
  "name": "Sarah Rahman",
  "email": "sarah@example.com",
  "password": "StrongPass1",
  "image": "https://example.com/avatar.jpg",
  "role": "STORE_MANAGER"
}
```

Browser requests must include credentials (`credentials: "include"`, already configured in the frontend auth client) so the Better Auth session cookie is stored and sent to both the frontend-hosted auth server and the backend API. Express CORS allows only `CLIENT_URL` with `Access-Control-Allow-Credentials: true`.

---

## 7. Category Management API

Category endpoints are implemented in `src/routes/category.routes.ts` and `src/controllers/category.controller.ts`, mounted under `/api` in `src/app.ts`. They reuse the existing `Category` type, `getCategoriesCollection()` getter, and `getProductsCollection()` getter.

### Access Control

| Guard | Behavior |
| --- | --- |
| `requireAuth` (`src/middlewares/auth.middleware.ts`) | Verifies the request's Better Auth session through the frontend-hosted auth server using `verifySessionCookie()` (server-to-server `GET /api/auth/get-session?disableCookieCache=true&disableRefresh=true` with cookie forwarding), then re-reads the authoritative user, role, and activation status from MongoDB. Returns `401` with `{ "status": "error", "message": "Authentication is required." }` when no valid session exists, `403` for deactivated accounts (including `"This store manager account is deactivated."` for deactivated `STORE_MANAGER` accounts), and attaches the trusted user to `response.locals.user`. |
| `requireAdmin` (`src/middlewares/auth.middleware.ts`) | Runs after `requireAuth` and checks that the trusted server-side user has `role === "ADMIN"`. Returns `401` if authentication did not run, or `403` with `{ "status": "error", "message": "Admin access is required." }` for any non-admin role. |

- Role values supplied in the request body, query parameters, or request headers are never used for authorization; only the trusted database role associated with the verified session is used.
- The public routes do not require a session.
- Better Auth configuration and registration behavior are unchanged. `ADMIN` is not available through public registration.

### Endpoints

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/categories` | Public | `200` list of all categories sorted by `categoryName` ascending |
| `GET /api/categories/:id` | Public | `200` single category |
| `POST /api/categories` | `ADMIN` session | `201` created category |
| `PATCH /api/categories/:id` | `ADMIN` session | `200` updated category |
| `DELETE /api/categories/:id` | `ADMIN` session | `200` deletion confirmation |

### Request Fields

| Field | Type | `POST` | `PATCH` | Validation |
| --- | --- | --- | --- | --- |
| `categoryName` | string | Required | Optional | Trimmed; non-empty; maximum 100 characters; unique case-insensitively |
| `description` | string | Required | Optional | Trimmed; non-empty; maximum 2000 characters |
| `imageUrl` | string | Required | Optional | Trimmed; non-empty; maximum 2048 characters |
| `createdAt`, `updatedAt` | Date | Server-managed | Server-managed | Set by the server; client values are ignored |

- `POST` requires all three fields and returns `400` when any field is missing, blank, not a string, or too long.
- `PATCH` requires at least one of `categoryName`, `description`, or `imageUrl`, validates provided fields with the same rules, ignores unknown fields, preserves `createdAt`, and updates `updatedAt`.
- Duplicate names are checked case-insensitively (for example, `"Fruits"` and `" fruits "` conflict). On `PATCH`, the category's own current name is excluded from the duplicate check.
- `:id` must be a 24-character hexadecimal MongoDB `ObjectId`; otherwise the API returns `400` with `"Invalid category ID. Expected a 24-character hexadecimal MongoDB ObjectId."`.
- If a category is referenced by any product (`products.categoryId`), `DELETE` refuses the deletion with `409` and leaves the category and product documents unchanged.

### Response Behavior

Success responses use a `status: "success"` envelope:

```json
{
  "status": "success",
  "count": 1,
  "data": [
    {
      "_id": "66b1f2c3d4e5f6a7b8c9d0e1",
      "categoryName": "Fruits",
      "description": "Fresh seasonal fruits",
      "imageUrl": "https://example.com/categories/fruits.jpg",
      "createdAt": "2026-12-18T10:30:00.000Z",
      "updatedAt": "2026-12-18T10:30:00.000Z"
    }
  ]
}
```

- `GET /api/categories` returns `{ "status": "success", "count": <number>, "data": [ ... ] }`.
- `GET /api/categories/:id` returns `{ "status": "success", "data": { ... } }`.
- `POST /api/categories` returns `201` with `{ "status": "success", "message": "Category created successfully.", "data": { ... } }`.
- `PATCH /api/categories/:id` returns `200` with `{ "status": "success", "message": "Category updated successfully.", "data": { ... } }`.
- `DELETE /api/categories/:id` returns `200` with `{ "status": "success", "message": "Category deleted successfully." }`.

Error responses use the shared error envelope `{ "status": "error", "message": "<reason>" }`:

| Status | Cases |
| --- | --- |
| `400` | Invalid ObjectId; missing/non-object/empty JSON body; missing, blank, non-string, or too-long fields; empty `PATCH` body |
| `401` | Missing or invalid session on a protected route |
| `403` | Authenticated session whose user role is not `ADMIN` |
| `404` | Valid ObjectId that does not match an existing category |
| `409` | Duplicate category name on `POST`/`PATCH`; deleting a category referenced by existing products |
| `500` | Unexpected database/server error; returns the generic `"Internal server error."` message without exposing database details |

- Category API tests cover public reads, admin create/update/delete, duplicate names, invalid ObjectIds, unauthenticated and non-admin requests, role spoofing attempts, and deletion of a category referenced by a product.

### Initial Grocery Categories Seed

The initial categories are seeded by `src/scripts/seed-categories.ts` and run explicitly with:

```bash
npm run seed:categories
```

- The script connects to the existing database through `src/config/db.ts` using `MONGODB_URI` from the backend `.env`. It never prints MongoDB credentials.
- It uses the existing `categories` collection, `getCategoriesCollection()` getter, and `Category` document shape (`categoryName`, `description`, `imageUrl`, `createdAt`, `updatedAt`). No schema, index, model, or API behavior is changed.
- Each initial category is checked by `categoryName` using the same case-insensitive collation match as the Category API's duplicate check. Existing categories are skipped and left untouched, so running the script repeatedly never creates duplicates.
- The seed is never invoked automatically by `npm run dev`, `npm start`, or server startup.
- The script inserts only missing categories and never creates products, stores, users, orders, or other collections.
- Initial category names:
  - Fruits
  - Vegetables
  - Dairy & Eggs
  - Meat & Fish
  - Bakery
  - Beverages
  - Snacks
  - Rice, Grains & Pulses
  - Cooking Essentials
  - Household Essentials

Both `GET /api/categories` (used by the public catalog and the Store Manager Add Product category selector) and the admin Category API read these records from the same `categories` collection. Running the script on an empty categories collection inserts 10 categories; running it again inserts 0 and skips all 10.

### Category Image Updates

The shared definitions in `src/scripts/initial-categories.ts` use distinct, relevant, royalty-free images from Unsplash as direct `images.unsplash.com` URLs (800×600, cropped and formatted by Unsplash). Existing category documents can be updated explicitly with:

```bash
npm run update:category-images
```

`src/scripts/update-category-images.ts` is safe to run repeatedly:

- It matches the 10 existing categories case-insensitively by `categoryName` and never inserts, deletes, or recreates documents.
- It updates only the `imageUrl` field with `$set` when the URL differs from the configured Unsplash URL. Category `_id`, `categoryName`, `description`, `createdAt`, and `updatedAt` are not changed.
- Categories already using the configured URL are skipped. Missing categories are reported and cause a non-zero exit code rather than creating new records.
- It touches only the `categories` collection and never modifies products, stores, users, orders, or other collections.

| Category | Image subject (Unsplash direct URL base) |
| --- | --- |
| Fruits | Assorted fresh fruits — `https://images.unsplash.com/photo-1610832958506-aa56368176cf` |
| Vegetables | Assorted fresh vegetables — `https://images.unsplash.com/photo-1597362925123-77861d3fbac7` |
| Dairy & Eggs | Milk, cheese, and eggs — `https://images.unsplash.com/photo-1628088062854-d1870b4553da` |
| Meat & Fish | Fresh meat platter — `https://images.unsplash.com/photo-1607623814075-e51df1bdc82f` |
| Bakery | Artisan bread loaves — `https://images.unsplash.com/photo-1509440159596-0249088772ff` |
| Beverages | Fresh orange juice — `https://images.unsplash.com/photo-1600271886742-f049cd451bba` |
| Snacks | Crispy snack chips — `https://images.unsplash.com/photo-1599490659213-e2b9527bd087` |
| Rice, Grains & Pulses | Rice grains — `https://images.unsplash.com/photo-1586201375761-83865001e31c` |
| Cooking Essentials | Spices and cooking ingredients — `https://images.unsplash.com/photo-1596040033229-a9821ebd058d` |
| Household Essentials | Cleaning spray and gloves — `https://images.unsplash.com/photo-1563453392212-326f5e854473` |

Each configured URL is the base above with `?auto=format&fit=crop&w=800&h=600&q=80` appended. All 10 URLs were verified to return HTTP `200` with an `image/*` content type. The frontend home category cards render each `imageUrl` through `next/image` (`unoptimized`).

---

## 8. Product Management API

Product endpoints are implemented in `src/routes/product.routes.ts` and `src/controllers/product.controller.ts`, mounted under `/api` in `src/app.ts`. Request body and query validation lives in `src/validations/product.validation.ts`. They reuse the existing `Product`, `Category`, and `Store` types plus the `getProductsCollection()`, `getCategoriesCollection()`, and `getStoresCollection()` getters. No duplicate models, collections, fields, or indexes were added.

### Endpoints and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/products` | Public | `200` paginated, searchable/filterable product list |
| `GET /api/products/:id` | Public | `200` single product with `category` and `store` information |
| `POST /api/products` | `ADMIN` or `STORE_MANAGER` session | `201` created product |
| `PATCH /api/products/:id` | `ADMIN` or `STORE_MANAGER` session | `200` updated product |
| `DELETE /api/products/:id` | `ADMIN` or `STORE_MANAGER` session | `200` deletion confirmation |

Protected routes run `requireAuth` followed by `requireRoles("ADMIN", "STORE_MANAGER")`:

- `requireAuth` verifies the Better Auth session through the frontend-hosted auth server and returns `401` when no valid session exists.
- `requireAuth` then reads the current user document from MongoDB; any deactivated account (`isActive === false`) receives `403`. For `STORE_MANAGER` accounts the message is `"This store manager account is deactivated."`. Deactivated managers also cannot create new sessions, and their existing sessions are revoked on deactivation.
- `requireRoles` checks the trusted database user's `role`. Any role other than `ADMIN` or `STORE_MANAGER` (including `NORMAL_USER`) receives `403` with `"Insufficient permissions for this operation."`.
- Role values and ownership identifiers supplied in request bodies, headers, or query strings are never trusted for authorization.

### Role-Based Rules

#### `ADMIN`

- Can list, retrieve, create, update, and delete products across all stores.
- `POST /api/products` requires `storeId`. The supplied `storeId` must reference an existing store (`404` otherwise), and `storeManagerId` is derived from that store's `storeManagerId`. A client-supplied `storeManagerId` is rejected as an unexpected field (`400`).
- `PATCH /api/products/:id` validates `categoryId` and `storeId` when supplied. If `storeId` changes, the new store must exist and `storeManagerId` is re-derived from it. Client-supplied `storeManagerId` is rejected (`400`).

#### `STORE_MANAGER`

- The assigned store is resolved on the server from the trusted authenticated user's ID (`response.locals.user.id`) by querying `stores` for `{ storeManagerId: <authenticated user ObjectId> }`. Ownership is never taken from the request.
- If no store is assigned to the manager account, product creation, update, and delete return `403` with `"No store is assigned to this store manager account."`.
- `POST /api/products`: `storeId` and `storeManagerId` are derived from the assigned store. `storeId` may be omitted; if supplied it must equal the assigned store's `_id` or the request returns `403`. A client-supplied `storeManagerId` is rejected with `400`.
- `PATCH /api/products/:id` and `DELETE /api/products/:id`: only products whose `storeId` equals the manager's assigned store are allowed. Attempting to modify or delete another store's product returns `403`. Supplying a different `storeId` in a `PATCH` returns `403`, and ownership fields such as `storeManagerId` cannot be changed.
- Managers cannot use URL parameters, body fields, or query parameters to access another manager's protected product operations.
- A deactivated `STORE_MANAGER` account is blocked from all protected product operations: revoked sessions return `401`, sign-in is rejected with `403`, and any stale session returns `403` from `requireAuth`.

### Request Fields (`POST` and `PATCH`)

| Field | Type | `POST` | `PATCH` | Validation |
| --- | --- | --- | --- | --- |
| `productName` | string | Required | Optional | Trimmed; non-empty; maximum 150 characters |
| `description` | string | Required | Optional | Trimmed; non-empty; maximum 5000 characters |
| `imageUrl` | string | Required | Optional | Trimmed; non-empty; maximum 2048 characters; must be a valid `http://` or `https://` URL |
| `categoryId` | ObjectId string | Required | Optional | 24-character hexadecimal MongoDB ObjectId; must reference an existing category (`404` otherwise) |
| `storeId` | ObjectId string | Required for `ADMIN`; optional for `STORE_MANAGER` | Optional | 24-character hexadecimal MongoDB ObjectId; must reference an existing store (`404` for `ADMIN`); for `STORE_MANAGER` it must match the assigned store |
| `regularPrice` | number | Required | Optional | Finite number greater than `0` |
| `discountedPrice` | number | Optional | Optional | Finite number greater than `0` and strictly lower than `regularPrice` |
| `unit` | string | Required | Optional | Trimmed; non-empty; maximum 50 characters |
| `stockQuantity` | number | Required | Optional | Non-negative integer (`0` allowed) |
| `createdAt`, `updatedAt` | Date | Server-managed | Server-managed | Set by the server; `updatedAt` changes on every update and `createdAt` is preserved |

- `PATCH` requires at least one allowed field; an empty body returns `400`.
- Unexpected body fields (for example `storeManagerId`, `_id`, `createdAt`, `updatedAt`, or any unknown key) are rejected with `400` and are never persisted.
- On `PATCH`, the final `discountedPrice` (supplied or existing) must remain strictly lower than the final `regularPrice` (supplied or existing).
- Product response paths use the existing product fields; `categoryId`, `storeId`, and `storeManagerId` are stored as MongoDB `ObjectId`s.

### Query Parameters for `GET /api/products`

| Parameter | Type | Default | Validation and Behavior |
| --- | --- | --- | --- |
| `search` | string | none | Trimmed; non-empty when provided; maximum 200 characters. Case-insensitive keyword search by `productName` only using an escaped MongoDB `$regex` (no description matching, no regex-injection interpretation). |
| `categoryId` | ObjectId string | none | Valid 24-character hexadecimal ObjectId (`400` otherwise). Filters products by category. |
| `storeId` | ObjectId string | none | Valid 24-character hexadecimal ObjectId (`400` otherwise). Filters products by store. Inactive stores never return public products. |
| `minPrice` | number | none | Non-negative number; filters by effective price (`discountedPrice` when present, otherwise `regularPrice`) using MongoDB `$expr`. |
| `maxPrice` | number | none | Non-negative number; filters by effective price. If both price bounds are given, `minPrice` must not exceed `maxPrice` (`400` otherwise). |
| `availability` | string | none | Accepts `in_stock` or `available` (`stockQuantity > 0`) and `out_of_stock` or `unavailable` (`stockQuantity === 0`). Any other value returns `400`. |
| `sort` | string | `newest` | `newest` (`createdAt` descending, `_id` ascending tie-breaker), `price_asc` (effective price low to high, `_id` ascending tie-breaker), or `price_desc` (effective price high to low, `_id` ascending tie-breaker). Case-insensitive; common aliases such as `latest`, `price-low-to-high`, and `price-high-to-low` are accepted. Any other value returns `400`. |
| `page` | integer | `1` | Positive integer; invalid values return `400`. |
| `limit` | integer | `10` | Positive integer between `1` and `100`; invalid values return `400`. |

- All supported filters combine with AND, and sorting/pagination apply to the filtered result set.
- Unknown query parameters, repeated multi-value parameters, empty search values, malformed numbers, invalid availability values, and invalid sort values return `400`.
- Filtering, counting, sorting, and pagination use MongoDB queries (`countDocuments`, `find`, aggregation `$match`/`$addFields`/`$sort`/`$skip`/`$limit`, `$regex`, `$expr`, and existing indexes) rather than loading all products into memory. Price sorting computes the effective price in the aggregation pipeline and removes the temporary sort field before populating `category` and `store`.
- Public listings and details exclude products whose store is missing or has `isActive: false`. A public detail request for an inactive-store product returns `404` to avoid exposing it.
- Listing order defaults to newest first by `createdAt` descending, then `_id` ascending as a tie-breaker (backward-compatible existing behavior).
- List items include the product fields plus populated `category` and `store` documents; the single-product detail endpoint returns the same populated shape.

### Pagination Response Structure

`GET /api/products` returns:

```json
{
  "status": "success",
  "pagination": {
    "total": 25,
    "page": 1,
    "limit": 10,
    "totalPages": 3
  },
  "data": [
    {
      "_id": "66b1f2c3d4e5f6a7b8c9d0e1",
      "productName": "Organic Apples",
      "description": "Fresh apples",
      "imageUrl": "https://example.com/products/apples.jpg",
      "categoryId": "66b1f2c3d4e5f6a7b8c9d0e2",
      "storeId": "66b1f2c3d4e5f6a7b8c9d0e3",
      "storeManagerId": "66b1f2c3d4e5f6a7b8c9d0e4",
      "regularPrice": 100,
      "discountedPrice": 80,
      "unit": "kg",
      "stockQuantity": 10,
      "createdAt": "2026-12-18T10:30:00.000Z",
      "updatedAt": "2026-12-18T10:30:00.000Z",
      "category": { "...": "category document" },
      "store": { "...": "store document" }
    }
  ]
}
```

- `pagination.total` is the total number of matching active-store products.
- `pagination.page` is the requested current page.
- `pagination.limit` is the number of products per page.
- `pagination.totalPages` is `Math.ceil(total / limit)`, or `0` when there are no matches.
- An out-of-range page returns `200` with an empty `data` array and the normal pagination metadata.

### Response and Error Behavior

- `GET /api/products` returns `{ "status": "success", "pagination": { ... }, "data": [ ... ] }`.
- `GET /api/products/:id` returns `{ "status": "success", "data": { ...product, "category": ..., "store": ... } }`.
- `POST /api/products` returns `201` with `{ "status": "success", "message": "Product created successfully.", "data": { ... } }`.
- `PATCH /api/products/:id` returns `200` with `{ "status": "success", "message": "Product updated successfully.", "data": { ... } }`.
- `DELETE /api/products/:id` returns `200` with `{ "status": "success", "message": "Product deleted successfully." }`.

Errors use the shared `{ "status": "error", "message": "<reason>" }` envelope:

| Status | Cases |
| --- | --- |
| `400` | Invalid product/category/store ObjectId; non-object body; missing, blank, non-string, or too-long fields; invalid `imageUrl`; invalid prices or stock quantity; `discountedPrice` not lower than `regularPrice`; unexpected body fields; empty `PATCH`; invalid/unknown query parameters; empty or oversized search; invalid `minPrice`/`maxPrice` bounds; invalid availability; invalid `sort` |
| `401` | Missing or invalid session on a protected product route |
| `403` | Authenticated role is not `ADMIN` or `STORE_MANAGER`; `STORE_MANAGER` has no assigned store; `STORE_MANAGER` attempts to create for, update, delete, or move a product outside the assigned store |
| `404` | Valid ObjectId does not match a product, category, or store; public detail for a product belonging to an inactive or missing store |
| `500` | Unexpected server/database error; returns the generic `"Internal server error."` message without exposing stack traces, MongoDB internals, or credentials |

### Product Search, Filtering, Sorting, and Pagination Test Results

Verified by `tests/product-search.test.ts` (`npm run test:products`) with temporary category, active/inactive store, and product fixtures, all removed afterward with collection counts restored to the pre-test baseline:

- Default listing without `search`/`sort` preserved newest-first order, pagination defaults (`page: 1`, `limit: 10`), populated `category`/`store` documents, and excluded inactive-store products; `categoryId` filtering returned only the matching category.
- `search=apple` matched product names case-insensitively and excluded a product whose description contained "apple"; regex metacharacters were escaped safely and returned an empty `200` result rather than an error.
- `minPrice` and `maxPrice` filtered inclusively by effective price (`discountedPrice` when present, otherwise `regularPrice`); a range that would include a product's regular price but excludes its discounted effective price returned no match.
- `availability` returned in-stock and out-of-stock products accurately, including the `available`/`unavailable` aliases.
- `sort=newest`, `sort=price_asc`, and `sort=price_desc` (plus `price-low-to-high`/`price-high-to-low` aliases) returned the expected order; price sorting used effective price and did not leak a temporary sort field in responses.
- Combined `search` + `categoryId` + `availability` + `minPrice` + `maxPrice` + `sort` filters returned only the intersection; combinations with no matches returned `total: 0`, `totalPages: 0`, and `data: []`.
- `page`/`limit` returned accurate `total`, `page`, `limit`, and `totalPages` for newest and price-sorted results, including search pagination and out-of-range pages returning `data: []` with unchanged totals.
- Empty search/filter results and inactive-store filtering returned `200` with zero totals; malformed `search`, `categoryId`, `storeId`, `minPrice`, `maxPrice`, `availability`, `sort`, `page`, `limit`, repeated parameters, and unknown parameters returned `400` error envelopes.
- Public `GET` access remained unchanged, while unauthenticated protected product writes still returned `401`.
- `npm run typecheck`, `npm run build`, and the new `npm run test:products` suite passed.

### Product Image Handling

The backend currently has no image-upload or cloud-storage provider dependency or configuration (no upload middleware, storage SDK, or storage environment variables are present). Product create/update therefore accepts a validated `imageUrl` string restricted to valid `http://` or `https://` URLs. No storage credentials are exposed, no provider was invented, and no unrelated dependency was added. Actual file-upload / image-storage integration remains pending for a later step.

---

## 9. Admin Store Manager Management API

Admin Store Manager endpoints are implemented in `src/routes/admin-store-manager.routes.ts` and `src/controllers/admin-store-manager.controller.ts`, with ID and query validation in `src/validations/admin-store-manager.validation.ts`. They are mounted under `/api` in `src/app.ts`. The endpoints reuse the existing Better Auth `user` and `session` collections through the shared MongoDB connection (`getDb()`) and reuse `requireAuth`, `requireAdmin`, `HttpError`, and `mapMongoError`. No separate users collection, model, seed data, dependency, or unrelated API was added.

### Endpoints and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/admin/store-managers` | `ADMIN` session | `200` paginated list of registered `STORE_MANAGER` accounts |
| `PATCH /api/admin/store-managers/:id/activate` | `ADMIN` session | `200` account activated or already active |
| `PATCH /api/admin/store-managers/:id/deactivate` | `ADMIN` session | `200` account deactivated or already deactivated |

All three routes run `requireAuth` followed by `requireAdmin`:

- Unauthenticated requests return `401` with `"Authentication is required."`.
- Non-admin sessions (`NORMAL_USER`, active `STORE_MANAGER`, or any role other than `ADMIN`) return `403` with `"Admin access is required."`.
- Roles supplied in request bodies, headers, or query parameters are never used for authorization; only the trusted database user's `role` associated with the verified session is checked.

### Listing Store Managers

`GET /api/admin/store-managers`

- Returns only documents in the Better Auth `user` collection whose stored `role` is exactly `"STORE_MANAGER"`.
- `ADMIN`, `NORMAL_USER`, and other roles are excluded.
- Safe projection: only `_id`, `name`, `email`, `image`, `isActive`, and `createdAt` are read and returned. Passwords, accounts, session tokens, tokens, and other authentication internals are never queried into the response.
- `isActive` is returned as `true` unless the stored value is exactly `false` (existing accounts without the field are treated as active).
- `image` is returned as the stored string or `null` when unavailable.
- Results are ordered deterministically by `createdAt` descending, then `_id` ascending.

#### Query Parameters

| Parameter | Type | Default | Validation and Behavior |
| --- | --- | --- | --- |
| `page` | integer | `1` | Positive integer; invalid values return `400` |
| `limit` | integer | `10` | Positive integer between `1` and `100`; invalid values return `400` |

- Unknown query parameters, repeated parameters, non-string values, malformed numbers, and out-of-range values return `400`.
- Pagination metadata uses `total`, `page`, `limit`, and `totalPages` (`Math.ceil(total / limit)`, or `0` when `total` is `0`).
- An out-of-range page returns `200` with an empty `data` array and normal metadata.

Example response:

```json
{
  "status": "success",
  "pagination": {
    "total": 2,
    "page": 1,
    "limit": 10,
    "totalPages": 1
  },
  "data": [
    {
      "_id": "66b1f2c3d4e5f6a7b8c9d0e1",
      "name": "Sarah Rahman",
      "email": "sarah@example.com",
      "image": "https://example.com/avatar.jpg",
      "isActive": true,
      "createdAt": "2026-12-18T10:30:00.000Z"
    }
  ]
}
```

### Activation and Deactivation

`PATCH /api/admin/store-managers/:id/activate`
`PATCH /api/admin/store-managers/:id/deactivate`

- `:id` must be a 24-character hexadecimal MongoDB `ObjectId`; invalid IDs return `400` with `"Invalid user ID. Expected a 24-character hexadecimal MongoDB ObjectId."`.
- A valid ID with no matching Better Auth `user` document returns `404` with `"User not found."`.
- The target account must exist and have stored `role: "STORE_MANAGER"`:
  - Targeting an `ADMIN` or `NORMAL_USER` account returns `403` with `"Only STORE_MANAGER accounts can be activated or deactivated."`.
  - An `ADMIN` targeting their own account ID returns `403` with `"Administrators cannot modify their own account through this endpoint."`.
- Activation sets `isActive: true` and updates `updatedAt`. Deactivation sets `isActive: false` and updates `updatedAt`.
- Repeating activation on an already-active account returns `200` with `"Store manager account is already active."` and makes no unnecessary changes. Repeating deactivation on an already-deactivated account returns `200` with `"Store manager account is already deactivated."`, and still removes any remaining sessions for that user.
- Deactivation also deletes all Better Auth `session` documents where `userId` matches the target manager, immediately invalidating existing session cookies.
- Activation does not restore previously revoked sessions; the manager must sign in again to obtain a fresh session.
- No request body fields are accepted. An empty JSON object or no body is allowed; any supplied field (for example `role`, `isActive`, or `userId`) is rejected with `400` and is never used for authorization or persisted.
- Client-supplied role, user ID, or activation values are never trusted; the target ID comes only from the validated URL path and the administrator identity comes only from the server-side session.
- A successful response includes the safe profile object:

```json
{
  "status": "success",
  "message": "Store manager account deactivated successfully.",
  "data": {
    "_id": "66b1f2c3d4e5f6a7b8c9d0e1",
    "name": "Sarah Rahman",
    "email": "sarah@example.com",
    "image": "https://example.com/avatar.jpg",
    "isActive": false,
    "createdAt": "2026-12-18T10:30:00.000Z"
  }
}
```

### Access Control for Deactivated Store Managers

- Deactivation revokes all existing sessions, so old cookies receive `401` on protected routes.
- The Better Auth `databaseHooks.session.create.before` hook rejects new session creation for deactivated store managers with `403` and `"This store manager account has been deactivated. Contact an administrator."`.
- `requireAuth` performs a fresh database activation check for every verified session, so even a stale session row (for example if session revocation were bypassed) receives `403` with `"This store manager account is deactivated."` for deactivated store managers from protected routes.
- The Admin deactivation API affects only `STORE_MANAGER` accounts and does not affect public endpoints or other roles.
- After reactivation (`isActive: true`), the manager can sign in again and access protected Product APIs normally.

### Error Responses

Errors use the shared envelope `{ "status": "error", "message": "<reason>" }`:

| Status | Cases |
| --- | --- |
| `400` | Invalid `:id` ObjectId; invalid `page`/`limit` or unknown query parameters; non-object or non-empty request body on activate/deactivate |
| `401` | Missing, expired, or revoked session on any Admin Store Manager route |
| `403` | Authenticated non-admin role; admin targeting own account; target account is not a `STORE_MANAGER`; deactivated manager session check |
| `404` | Valid user ObjectId that does not match an existing Better Auth `user` document |
| `500` | Unexpected server/database error; returns the generic `"Internal server error."` message without exposing stack traces, MongoDB internals, or credentials |

### Better Auth Configuration Notes

- `isActive` is configured in the frontend-hosted Better Auth server's `user.additionalFields` (`type: "boolean"`, `required: false`, `defaultValue: true`, `input: false`). This is additive; existing role behavior and public registration roles are unchanged.
- The frontend-hosted Better Auth server's `databaseHooks.session.create.before` rejects session creation for deactivated `STORE_MANAGER` accounts while leaving all other sign-ins unchanged.
- `requireAuth` in `src/middlewares/auth.middleware.ts` checks the current activation status for verified sessions. In Authentication Migration Step 3 it was updated to verify sessions through the frontend-hosted Better Auth server while preserving the activation rules; Step 4 removed the legacy backend Better Auth server while keeping the verifier, guards, and all existing Category, Product, Admin Store Manager, Store, and Cart APIs intact.

---

## 10. Store Management API

Store endpoints are implemented in `src/routes/store.routes.ts` and `src/controllers/store.controller.ts`, with body, ID, and query validation in `src/validations/store.validation.ts`. The router is mounted under `/api` in `src/app.ts`. The APIs reuse the existing `Store` type, `getStoresCollection()`, `getProductsCollection()`, `getOrdersCollection()`, and the existing Better Auth `user` collection through `getDb()`. No Store collection, Store fields, indexes, seed data, or dependencies were added.

### Endpoints and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/stores` | `ADMIN` session | `200` paginated list of all stores with safe manager profiles |
| `GET /api/stores/:id` | `ADMIN` session | `200` single store with its safe manager profile |
| `POST /api/stores` | `ADMIN` session | `201` created store with its safe manager profile |
| `PATCH /api/stores/:id` | `ADMIN` session | `200` updated store with its safe manager profile |
| `DELETE /api/stores/:id` | `ADMIN` session | `200` deletion confirmation |

Every Store route runs `requireAuth` followed by `requireAdmin`:

- Unauthenticated requests return `401` with `{ "status": "error", "message": "Authentication is required." }`.
- Authenticated non-admin sessions (`NORMAL_USER`, `STORE_MANAGER`, or other non-admin roles) return `403` with `{ "status": "error", "message": "Admin access is required." }`.
- Roles, manager IDs, and ownership data supplied in request bodies, headers, or query parameters are never trusted for authorization. Admin access comes only from the trusted database user associated with the verified Better Auth session; the assigned manager comes only from the validated `storeManagerId`.
- Deactivated `STORE_MANAGER` accounts remain blocked by the existing authentication/activation rules.

### Store Response Shape

Store responses include the existing Store fields plus a populated `storeManager` safe profile:

```json
{
  "status": "success",
  "data": {
    "_id": "66b1f2c3d4e5f6a7b8c9d0e1",
    "storeName": "GreenBasket Dhanmondi",
    "description": "Fresh groceries and daily essentials",
    "address": "12 Road 5, Dhanmondi, Dhaka",
    "contactNumber": "+880 1712-345678",
    "email": "dhanmondi@greenbasket.example.com",
    "storeManagerId": "66b1f2c3d4e5f6a7b8c9d0e2",
    "storeManager": {
      "_id": "66b1f2c3d4e5f6a7b8c9d0e2",
      "name": "Sarah Rahman",
      "email": "sarah@example.com",
      "image": "https://example.com/avatar.jpg",
      "isActive": true,
      "createdAt": "2026-12-18T10:30:00.000Z"
    },
    "isActive": true,
    "createdAt": "2026-12-18T10:30:00.000Z",
    "updatedAt": "2026-12-18T10:30:00.000Z"
  }
}
```

- Store fields: `_id`, `storeName`, `description`, `address`, `contactNumber`, `email`, `storeManagerId`, `storeManager`, `isActive`, `createdAt`, `updatedAt`.
- `email` is returned as the stored string or `null` when no email was stored.
- `storeManagerId` is the Better Auth `user` ObjectId for the assigned Store Manager.
- `storeManager` contains only the safe profile fields `_id`, `name`, `email`, `image` (`null` when unavailable), `isActive` (`true` unless stored as `false`), and `createdAt`. Passwords, accounts, sessions, tokens, `role`, `emailVerified`, and other auth internals are never returned. If a referenced user is missing or is not a `STORE_MANAGER`, `storeManager` is `null`.
- `isActive` reflects the Store's active status (`true` only when stored as `true`).

### Listing Stores

`GET /api/stores`

| Query Parameter | Type | Default | Validation and Behavior |
| --- | --- | --- | --- |
| `page` | integer | `1` | Positive integer; invalid values return `400` |
| `limit` | integer | `10` | Positive integer between `1` and `100`; invalid values return `400` |

- Returns all stores regardless of active status; no active-only filter is applied.
- Results are ordered deterministically by `createdAt` descending, then `_id` ascending.
- Unknown query parameters, repeated parameters, malformed numbers, and out-of-range values return `400`.
- Pagination metadata uses `total`, `page`, `limit`, and `totalPages` (`Math.ceil(total / limit)`, or `0` when `total` is `0`).
- An out-of-range page returns `200` with an empty `data` array and normal metadata.
- Response structure: `{ "status": "success", "pagination": { ... }, "data": [ ... ] }`. Each item uses the Store response shape above.
- `GET /api/stores/:id` returns `{ "status": "success", "data": { ... } }` using the same Store response shape.

`GET /api/stores/:id`

- `:id` must be a 24-character hexadecimal MongoDB ObjectId; invalid IDs return `400` with `"Invalid store ID. Expected a 24-character hexadecimal MongoDB ObjectId."`.
- A valid ID with no matching Store returns `404` with `"Store not found."`.
- Returns the same Store response shape including the assigned safe `storeManager` profile.

### Creating a Store

`POST /api/stores`

| Field | Type | Required | Validation and Behavior |
| --- | --- | --- | --- |
| `storeName` | string | Yes | Trimmed; non-empty; maximum 150 characters |
| `description` | string | Yes | Trimmed; non-empty; maximum 2000 characters |
| `address` | string | Yes | Trimmed; non-empty; maximum 500 characters |
| `contactNumber` | string | Yes | Trimmed; 5-30 characters; starts with a digit or `+` and may contain digits, spaces, `+`, `-`, parentheses, or dots |
| `email` | string | No | When provided: trimmed; non-empty; maximum 254 characters; valid email format. If omitted, no email is stored and `email` is returned as `null` |
| `storeManagerId` | ObjectId string | Yes | 24-character hexadecimal MongoDB ObjectId of an existing, active user whose stored role is `STORE_MANAGER` |
| `isActive` | boolean | Server-managed | Not accepted on `POST`; new stores are created with `isActive: true` |
| `createdAt`, `updatedAt` | Date | Server-managed | Both set by the server to the creation time |

- Missing, `null`, blank, non-string, or oversized required fields return `400`.
- Unexpected body fields are rejected with `400` and are never persisted. This includes client-supplied `isActive`, `role`, `ownerId`, `storeManager` objects, `_id`, `createdAt`, and `updatedAt`.
- Assigned manager validation:
  - Malformed `storeManagerId` returns `400`.
  - A valid ObjectId that does not match an existing Better Auth `user` returns `404` with `"Store manager not found."`.
  - An existing user whose stored role is not `STORE_MANAGER` (for example `ADMIN` or `NORMAL_USER`) returns `400` with `"The assigned user must have the STORE_MANAGER role."`.
  - A user with stored `isActive: false` returns `400` with `"The assigned store manager account is inactive."`.
  - Existing manager accounts without an `isActive` field are treated as active (`isActive !== false`), matching the Step 4 compatibility rule.
- Ownership is stored securely: `storeManagerId` is saved as a MongoDB `ObjectId` only after server-side validation of the referenced Better Auth user; `isActive` and timestamps are derived by the server.
- Success: `201` with `{ "status": "success", "message": "Store created successfully.", "data": { ...storeWithManager } }`.

### Updating a Store

`PATCH /api/stores/:id`

- `:id` is validated as a 24-character hexadecimal ObjectId (`400` when malformed; `404` when no Store matches).
- Allowed fields are `storeName`, `description`, `address`, `contactNumber`, `email`, `storeManagerId`, and `isActive`. Each supplied field is validated with the same rules as creation, except `isActive` must be a boolean.
- At least one allowed field is required; an empty body returns `400`.
- Unexpected fields (for example `role`, `ownerId`, `storeManager`, `_id`, `createdAt`, `updatedAt`, or any unknown key) are rejected with `400` and are never persisted.
- Client-supplied ownership objects/roles are never trusted; the only assignment change accepted is a validated `storeManagerId`.
- If `storeManagerId` changes from the current assigned manager, the new user must exist, have stored role `STORE_MANAGER`, and be active; otherwise the same `404`/`400` assignment errors apply and no Store update is made.
- Supplying the same `storeManagerId` as the current value is not treated as a reassignment.
- When the assigned manager changes, existing products in that Store have their derived `storeManagerId` and `updatedAt` synchronized to the new manager so product ownership data stays consistent. Product API ownership checks continue to use the Store's assigned manager and Store ID.
- `createdAt` is preserved; `updatedAt` is set to the server update time. `isActive` allows an admin to mark a store inactive or active using the existing Store field.
- Success: `200` with `{ "status": "success", "message": "Store updated successfully.", "data": { ...storeWithManager } }`.

### Deleting a Store Safely

`DELETE /api/stores/:id`

- `:id` is validated as a 24-character hexadecimal ObjectId (`400` when malformed; `404` when no Store matches).
- Before deletion, the API checks both `products.storeId` and `orders.storeId` for references to the Store:
  - If any product references the Store, deletion is refused with `409` and `"Store cannot be deleted because it is referenced by existing products."`.
  - Otherwise, if any order references the Store, deletion is refused with `409` and `"Store cannot be deleted because it is referenced by existing orders."`.
- A conflict leaves the Store and all referencing records unchanged.
- If no dependent products or orders exist, only the matching Store document is deleted; no cascade deletion of other collections is performed and no orphaned records are left by the API.
- Success: `200` with `{ "status": "success", "message": "Store deleted successfully." }`.

### Error Responses

Errors use the shared envelope `{ "status": "error", "message": "<reason>" }`:

| Status | Cases |
| --- | --- |
| `400` | Invalid Store or manager ObjectId; missing/blank/non-string/oversized fields; invalid contact number or email; malformed query parameters; unexpected body fields; empty `PATCH`; empty or non-object body; non-boolean `isActive`; assigning a non-manager or inactive manager |
| `401` | Missing, expired, or revoked session on any Store route |
| `403` | Authenticated non-admin role (`NORMAL_USER`, `STORE_MANAGER`, or other non-admin) |
| `404` | Valid Store ObjectId that does not match an existing Store; valid manager ObjectId that does not match an existing Better Auth user |
| `409` | Deleting a Store still referenced by products or orders |
| `500` | Unexpected server/database error; returns the generic `"Internal server error."` message without exposing stack traces, MongoDB internals, or credentials |

### Notes

- Store endpoints do not modify the existing public Category or Product API visibility rules; Product API ownership checks remain intact.
- Existing Admin Store Manager activation/deactivation APIs remain unchanged and continue to manage `STORE_MANAGER` account status.
- No seed or fake Store records were added; verification data is created temporarily and removed after tests.

---

## 11. Cart Management API

Cart endpoints are implemented in `src/routes/cart.routes.ts` and `src/controllers/cart.controller.ts`, with body, ID, and query validation in `src/validations/cart.validation.ts`. The router is mounted under `/api` in `src/app.ts`. The APIs reuse the existing `Cart` type, `getCartsCollection()`, `getProductsCollection()`, `getStoresCollection()`, `requireAuth`, `requireRoles`, `HttpError`, and `mapMongoError`. No duplicate models, collections, fields, indexes, seed data, or dependencies were added. Checkout, order creation, payment, and delivery flows are not part of the Cart API itself; order placement from the cart is provided by the Order Management API in §12.

### Endpoints and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/cart` | `NORMAL_USER` session | `200` authenticated customer's cart with current product/store data and totals |
| `POST /api/cart/items` | `NORMAL_USER` session | `201` add a product or increase its existing quantity in the customer's cart |
| `PATCH /api/cart/items/:productId` | `NORMAL_USER` session | `200` set the quantity of an existing cart item |
| `DELETE /api/cart/items/:productId` | `NORMAL_USER` session | `200` remove an item from the customer's cart |

Every Cart route runs `requireAuth` followed by `requireRoles("NORMAL_USER")`:

- Unauthenticated requests return `401` with `{ "status": "error", "message": "Authentication is required." }`.
- Authenticated sessions whose trusted database role is not `NORMAL_USER` (including `ADMIN` and `STORE_MANAGER`) return `403` with `{ "status": "error", "message": "Insufficient permissions for this operation." }`.
- The customer ID is derived only from the trusted authenticated user (`response.locals.user.id`, verified from the Better Auth session and MongoDB user) as a MongoDB `ObjectId`. `customerId` is never accepted from request bodies, query parameters, or headers.
- Every cart read/write query is scoped by the authenticated customer's `customerId`, so a customer can only view or modify their own cart and receives `404` when trying to update or remove an item that is not in their own cart.
- All request bodies and query parameters are strictly validated. Unexpected fields such as `customerId`, `unitPrice`, `price`, `subtotal`, or `productName` are rejected with `400` and are never persisted.
- Any query parameter on a Cart endpoint returns `400`; unknown query parameters and `customerId` spoofing attempts are never used to resolve the cart.

### Cart Response Shape

All Cart endpoints return the same `data` structure:

```json
{
  "status": "success",
  "data": {
    "_id": "66b1f2c3d4e5f6a7b8c9d0e1",
    "customerId": "66b1f2c3d4e5f6a7b8c9d0e2",
    "items": [
      {
        "productId": "66b1f2c3d4e5f6a7b8c9d0e3",
        "productName": "Organic Apples",
        "imageUrl": "https://example.com/products/apples.jpg",
        "storeId": "66b1f2c3d4e5f6a7b8c9d0e4",
        "storeName": "GreenBasket Dhanmondi",
        "unitPrice": 80,
        "unit": "kg",
        "quantity": 2,
        "stockQuantity": 10,
        "subtotal": 160
      }
    ],
    "totalQuantity": 2,
    "subtotal": 160,
    "createdAt": "2026-12-18T10:30:00.000Z",
    "updatedAt": "2026-12-18T10:30:00.000Z"
  }
}
```

- `_id` is the cart document ID (`null` when the customer has never created a cart).
- `customerId` is the authenticated customer's Better Auth `user` ObjectId.
- Each item includes `productId`, `productName`, `imageUrl`, `storeId`, `storeName`, `unitPrice`, `unit`, `quantity`, `stockQuantity`, and `subtotal`.
- `unitPrice` is the product's current effective price: `discountedPrice` when present, otherwise `regularPrice`. Prices are always read from the current product document in MongoDB; client-supplied prices are never accepted.
- `subtotal` is `unitPrice * quantity`; cart `subtotal` is the sum of item subtotals. Monetary values are rounded to two decimal places.
- `totalQuantity` is the sum of item quantities currently included in the cart.
- Cart calculations join current `products` and `stores` documents. An item is excluded from the returned `items` list and from `totalQuantity`/`subtotal` when its product no longer exists, or its store is missing or has `isActive: false`. The stored cart document is not mutated by `GET`.
- If the customer has no cart or no eligible items, the API returns `200` with `items: []`, `totalQuantity: 0`, and `subtotal: 0`. `GET /api/cart` does not create a cart document.

### Viewing the Cart

`GET /api/cart`

- Returns the authenticated customer's cart using current product and store data.
- Success: `200` with `{ "status": "success", "data": { ...cart } }`.

### Adding a Product to the Cart

`POST /api/cart/items`

| Field | Type | Required | Validation and Behavior |
| --- | --- | --- | --- |
| `productId` | ObjectId string | Yes | 24-character hexadecimal MongoDB ObjectId of an existing product whose store is active |
| `quantity` | integer | Yes | Positive safe integer (`>= 1`) |

- Missing, `null`, malformed, or unexpected fields return `400`, including client-supplied `customerId`, prices, names, or totals.
- Product/store validation:
  - A product ID that does not match an existing product returns `404` with `"Product not found."`.
  - A product whose store is missing or has `isActive: false` returns `404` with `"Product is not available because its store is inactive."`.
- Stock validation uses the current `products.stockQuantity`:
  - Out-of-stock products return `409` with `"Product is out of stock."`.
  - A quantity exceeding available stock returns `409` with `"Insufficient stock. Only <n> unit(s) available."`.
- If the product is already in the cart, the API increases its existing quantity instead of creating a duplicate item. The combined quantity is validated against available stock; rejected requests leave the cart unchanged.
- If the product is not yet in the cart, a new item is appended. A cart document is created on the first successful add and linked to the authenticated `customerId`.
- The response is the full updated cart including current product/store data and recalculated totals.
- Success: `201` with `{ "status": "success", "message": "Product added to cart successfully.", "data": { ...cart } }`.

### Updating a Cart Item Quantity

`PATCH /api/cart/items/:productId`

| Field | Type | Required | Validation and Behavior |
| --- | --- | --- | --- |
| `productId` (URL) | ObjectId string | Yes | 24-character hexadecimal MongoDB ObjectId; invalid IDs return `400` |
| `quantity` (body) | integer | Yes | Positive safe integer (`>= 1`); values below `1`, non-integers, strings, `null`, or missing values return `400` |

- Only the `quantity` body field is accepted. Unexpected fields such as `customerId`, `productId`, prices, or totals return `400`.
- The item must exist in the authenticated customer's own cart; if no cart exists or the product is not in it, the API returns `404` with `"Cart item not found."`.
- The product and its store are re-validated (`404` when missing/unavailable), and the requested quantity must not exceed current stock (`409` when it does). Rejected updates leave the cart unchanged.
- Success: `200` with `{ "status": "success", "message": "Cart item quantity updated successfully.", "data": { ...cart } }`.

### Removing a Cart Item

`DELETE /api/cart/items/:productId`

- `:productId` must be a 24-character hexadecimal MongoDB ObjectId (`400` when malformed).
- No request body fields or query parameters are accepted; supplying any returns `400`.
- Only the authenticated customer's cart is modified. If no cart exists or the product is not in the customer's cart, the API returns `404` with `"Cart item not found."`.
- Removing the last item leaves the cart document with an empty `items` array so the customer can continue using the same cart.
- Success: `200` with `{ "status": "success", "message": "Cart item removed successfully.", "data": { ...cart } }`.

### Error Responses

Errors use the shared envelope `{ "status": "error", "message": "<reason>" }`:

| Status | Cases |
| --- | --- |
| `400` | Invalid product ObjectId; non-object body; missing/`null`/non-integer/non-positive `quantity`; unexpected body fields (including `customerId` or prices); unexpected query parameters; non-empty body on `DELETE` |
| `401` | Missing, expired, or revoked session on any Cart route |
| `403` | Authenticated role is not `NORMAL_USER` (including `ADMIN` and `STORE_MANAGER`) |
| `404` | Product does not exist; product's store is missing or inactive; cart item not found in the authenticated customer's cart |
| `409` | Product is out of stock or requested quantity exceeds available stock |
| `500` | Unexpected server/database error; returns the generic `"Internal server error."` message without exposing stack traces, MongoDB internals, or credentials |

### Notes

- Cart operations use the existing `carts` collection, its unique `customerId` index, and existing `Product`/`Store` references. No new collection, field, or index was added.
- Customer isolation is enforced by scoping every query to the trusted-user-derived `customerId`; another customer's cart cannot be read or modified through any Cart endpoint.
- Existing Category, Product, Admin Store Manager, Store Management, and Cart APIs are unchanged and remain functional.
- Order creation, Store Manager order management, and status updates are implemented separately in §12; the Cart API itself does not place orders.
- No seed or fake cart records were added; verification data was created temporarily and removed after tests.

---

## 12. Order Management API

Order endpoints are implemented in `src/routes/order.routes.ts` and `src/controllers/order.controller.ts`, with request, ID, status, and pagination validation in `src/validations/order.validation.ts`. The router is mounted under `/api` in `src/app.ts`. The APIs reuse the existing `Order`/`OrderItem`/`OrderDocument` types, `getOrdersCollection()`, `getCartsCollection()`, `getProductsCollection()`, `getStoresCollection()`, `ORDER_STATUSES`, `PAYMENT_METHODS`, `requireAuth`, `requireRoles`, `HttpError`, `mapMongoError`, and the existing pagination/error conventions. No duplicate models, collections, fields, indexes, seed data, or dependencies were added. Customer order history/detail/cancellation endpoints are documented in §16; admin order-management endpoints, payment gateway callbacks, refunds, and delivery tracking remain outside this step.

### Endpoints and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `POST /api/orders` | `NORMAL_USER` session | `201` create an order from the authenticated customer's cart |
| `GET /api/store-manager/orders` | `STORE_MANAGER` session | `200` paginated orders for the manager's assigned store, newest first |
| `GET /api/store-manager/orders/:id` | `STORE_MANAGER` session | `200` complete details for an order belonging to the manager's assigned store |
| `PATCH /api/store-manager/orders/:id/status` | `STORE_MANAGER` session | `200` update the order status through an allowed transition |

Authentication and role enforcement:

- Every Order route runs `requireAuth` followed by the required role guard.
- Missing, invalid, or expired sessions return `401` with `{ "status": "error", "message": "Authentication is required." }`.
- Authenticated accounts with the wrong role return `403` with `{ "status": "error", "message": "Insufficient permissions for this operation." }`. `STORE_MANAGER` and `ADMIN` cannot call `POST /api/orders`; `NORMAL_USER` and `ADMIN` cannot call the Store Manager order routes.
- The customer ID for order creation is derived only from the trusted authenticated user (`response.locals.user.id`, verified from the Better Auth session and MongoDB user). `customerId` is never accepted from request data.
- Store Manager routes resolve the assigned store server-side from `stores` using the authenticated manager's `storeManagerId` (lower `_id` first, matching the Product API pattern). A manager with no assigned store receives `403` with `"No store is assigned to this store manager account."`.
- Store Manager list/detail/status operations are scoped by the resolved assigned `storeId`; a client-supplied `storeId` is never accepted as authorization. Cross-store detail or status requests return `403`. `storeManagerId` and `storeId` stored on an order are captured from the trusted store/product data at creation time.

### Creating an Order from the Cart

`POST /api/orders`

Request body:

| Field | Type | Required | Validation and Behavior |
| --- | --- | --- | --- |
| `deliveryInfo` | object | Yes | Must be a JSON object containing only the fields below |
| `deliveryInfo.customerName` | string | Yes | Trimmed non-empty string, at most 150 characters |
| `deliveryInfo.contactNumber` | string | Yes | Trimmed 5-30 characters starting with `+`, a digit, or `(`, using only digits, spaces, `+`, `-`, parentheses, or dots, and containing at least one digit; punctuation-only values and control/newline characters are rejected |
| `deliveryInfo.address` | string | Yes | Trimmed non-empty string, at most 500 characters |
| `paymentMethod` | string | Yes | Exactly `CASH_ON_DELIVERY` or `ONLINE_PAYMENT` from `PAYMENT_METHODS` |

Example request:

```json
{
  "deliveryInfo": {
    "customerName": "Ayesha Rahman",
    "contactNumber": "+880 1712-345678",
    "address": "House 10, Road 5, Dhanmondi, Dhaka"
  },
  "paymentMethod": "CASH_ON_DELIVERY"
}
```

- Only `deliveryInfo` and `paymentMethod` are accepted. Unexpected top-level or `deliveryInfo` fields — including client-supplied items, `storeId`, `customerId`, `storeManagerId`, prices, `discount`, `deliveryCharge`, `subtotal`, `totalPayable`, `paymentStatus`, or `orderStatus` — return `400` and are never persisted.
- Any query parameter on `POST /api/orders` returns `400`.
- An authenticated customer with no cart document or an empty cart receives `400` with `"Cart is empty."`.
- Cart items are read from the existing `carts` document for the authenticated `customerId`. Each cart item's current product and store are re-read from MongoDB; client or stale cart totals are never trusted.

Creation flow:

1. Validate the authenticated customer, request body, and absence of query parameters.
2. Load the customer's cart. Reject an empty or missing cart (`400`). Combine duplicate stored product references if present and require positive safe-integer quantities.
3. Load all referenced `products` and their `stores`.
4. Validate every product: missing product returns `404` (`"Product not found."`); missing or inactive store (`isActive !== true`) returns `404` (`"Product is not available because its store is inactive."`).
5. Validate that every item belongs to one store. A mixed-store cart returns `409` (`"Cart contains products from multiple stores. An order can only contain products from one store."`).
6. Validate current stock: out-of-stock returns `409` (`"Product is out of stock."`); requested quantity above stock returns `409` (`"Insufficient stock for \"<product name>\". Only <n> unit(s) available."`).
7. Validate current effective product pricing: `discountedPrice` when present, otherwise `regularPrice`, must be a finite positive number.
8. Snapshot each ordered product into the order's `items` array and calculate totals server-side.
9. Conditionally decrement each ordered product's `stockQuantity` by its ordered quantity (`stockQuantity >= quantity` guard with an atomic `$inc`), generate a unique order number, insert the `orders` document, and clear the cart only when `paymentMethod` is `CASH_ON_DELIVERY`. These writes run in one MongoDB transaction on replica-set/mongos deployments; see Transaction and Consistency below.
10. Return `201` with the created order. For `CASH_ON_DELIVERY`, the stored cart document is cleared with `items: []` and an updated `updatedAt`. For `ONLINE_PAYMENT`, stock is reserved at order placement but the cart is left untouched until a verified payment-success callback step; payment initialization itself never clears the cart.

Stock behavior during creation:

- Each ordered product's stock is reduced with a conditional atomic update that only matches while current `stockQuantity` is at least the ordered quantity. The update also sets the product's `updatedAt`.
- Because validation, conditional stock decrement, order insertion, and (for COD) cart clearing are in the same transaction on supported deployments, a failure at any point leaves stock, orders, and the cart unchanged. A concurrent order for the same product can cause a transaction retry/revalidation or a `409` insufficient-stock response; stock cannot be reduced below zero.
- On standalone deployments without transactions, the fallback tracks successful decrements and restores them on failure while removing any inserted order, with no cart clearing on failure.

Order fields set by creation:

- `orderNumber`: unique `GB-YYYYMMDD-XXXXXXXX` value (UTC date plus 4 random bytes as uppercase hexadecimal), protected by the existing unique index with retry attempts on collision.
- `customerId`: trusted authenticated customer's Better Auth `user` ObjectId.
- `storeId`: the single store shared by all ordered products.
- `storeManagerId`: the assigned manager reference from that store document at creation time.
- `items`: immutable snapshots of `productId`, `name`, `imageUrl`, `price` (effective unit price), `unit`, and `quantity`. Later product edits do not change these snapshots.
- `subtotal`: sum of `price * quantity` for all items, rounded to two decimal places.
- `discount`: `0` in this step. Product-level discounts are already reflected in each item's effective `price` and therefore in `subtotal`; there is no coupon or order-level discount system here, so no separate amount is invented.
- `deliveryCharge`: `0` in this step because no delivery-fee rule or configuration exists in the current project.
- `totalPayable`: `subtotal - discount + deliveryCharge`, rounded to two decimal places (currently equal to `subtotal`).
- `deliveryInfo`: validated, trimmed customer name, contact number, and address copied into the order document as a creation-time snapshot. The order never reads delivery information from the customer's mutable Better Auth/profile record, so later profile changes do not alter existing orders.
- `paymentMethod`: validated `CASH_ON_DELIVERY` or `ONLINE_PAYMENT`.
- `paymentStatus`: always initially `PENDING`.
- `orderStatus`: always initially `PENDING`.
- `createdAt` / `updatedAt`: same creation timestamp initially.

Order response shape (used by creation, Store Manager list, detail, and status update):

```json
{
  "status": "success",
  "message": "Order created successfully.",
  "data": {
    "_id": "66b1f2c3d4e5f6a7b8c9d0e1",
    "orderNumber": "GB-20261219-A1B2C3D4",
    "customerId": "66b1f2c3d4e5f6a7b8c9d0e2",
    "storeId": "66b1f2c3d4e5f6a7b8c9d0e3",
    "storeManagerId": "66b1f2c3d4e5f6a7b8c9d0e4",
    "items": [
      {
        "productId": "66b1f2c3d4e5f6a7b8c9d0e5",
        "name": "Organic Apples",
        "imageUrl": "https://example.com/products/apples.jpg",
        "price": 80,
        "unit": "kg",
        "quantity": 2
      }
    ],
    "subtotal": 160,
    "discount": 0,
    "deliveryCharge": 0,
    "totalPayable": 160,
    "deliveryInfo": {
      "customerName": "Ayesha Rahman",
      "contactNumber": "+880 1712-345678",
      "address": "House 10, Road 5, Dhanmondi, Dhaka"
    },
    "paymentMethod": "CASH_ON_DELIVERY",
    "paymentStatus": "PENDING",
    "orderStatus": "PENDING",
    "createdAt": "2026-12-19T09:00:00.000Z",
    "updatedAt": "2026-12-19T09:00:00.000Z"
  }
}
```

- ObjectIds are returned as 24-character hexadecimal strings.
- Creation returns `message: "Order created successfully."`; list returns `{ status, pagination, data }`; detail returns `{ status, data }`; status update returns `message: "Order status updated successfully."`.
- Response data contains only order/store/customer reference IDs, item snapshots, totals, delivery information, payment/order statuses, and timestamps. It does not expose auth session data, account secrets, or unrelated customer profile fields.

### Listing Store Manager Orders

`GET /api/store-manager/orders`

- Resolves the authenticated `STORE_MANAGER`'s assigned store from trusted database data. Only orders with `storeId` equal to that store are queried; another store's orders are never returned.
- Supports only `page` and `limit` query parameters, using the existing pagination conventions:
  - `page`: optional positive integer, default `1`.
  - `limit`: optional positive integer from `1` to `100`, default `10`.
- Unexpected query parameters (including `storeId`, status filters, or duplicates/arrays) return `400`.
- Results are sorted newest first: `createdAt` descending, then `_id` ascending as a deterministic tie-breaker.
- Pagination metadata shape: `{ "total": 4, "page": 1, "limit": 10, "totalPages": 1 }` (`totalPages` is `0` when `total` is `0`).
- Every item in `data` uses the complete order response shape above, including customer delivery info, item snapshots, totals, payment method/status, and order status.
- Success: `200` with `{ "status": "success", "pagination": { ... }, "data": [ { ...order } ] }`.
- An unassigned manager receives `403` with `"No store is assigned to this store manager account."`.

### Viewing a Store Manager Order Detail

`GET /api/store-manager/orders/:id`

- `:id` must be a valid 24-character hexadecimal MongoDB ObjectId; malformed IDs return `400` with `"Invalid order ID. Expected a 24-character hexadecimal MongoDB ObjectId."`.
- Query parameters are rejected with `400`.
- Resolves the assigned store before ownership checks. A missing order returns `404` with `"Order not found."`; an order belonging to another store returns `403` with `"You do not have permission to access orders for another store."`.
- Success: `200` with the complete order response shape in `data`. Historical item prices remain the creation-time snapshots even if the product is later edited.

### Updating Order Status

`PATCH /api/store-manager/orders/:id/status`

Request body:

```json
{
  "orderStatus": "CONFIRMED"
}
```

- `:id` must be a valid 24-character ObjectId (`400` otherwise). Query parameters are rejected with `400`.
- Only the `orderStatus` field is accepted. Missing, `null`, non-string, or values not in the existing `ORDER_STATUSES` constant return `400`. Unexpected fields such as `paymentStatus` or `storeId` return `400`.
- Missing order returns `404`; an order belonging to another store returns `403`; an unassigned manager returns `403`.
- Transitions are enforced strictly; same-status, skipped, backward, and terminal-state changes return `409` with `"Invalid order status transition from <current> to <requested>."`:

| Current Status | Allowed Next Statuses |
| --- | --- |
| `PENDING` | `CONFIRMED`, `CANCELLED` |
| `CONFIRMED` | `PROCESSING`, `CANCELLED` |
| `PROCESSING` | `SHIPPED`, `CANCELLED` |
| `SHIPPED` | `DELIVERED` |
| `DELIVERED` | none (terminal) |
| `CANCELLED` | none (terminal) |

- `CANCELLED` is allowed only before shipment (`PENDING`, `CONFIRMED`, or `PROCESSING`) and is not allowed from `SHIPPED` or `DELIVERED`. `DELIVERED` and `CANCELLED` are terminal protected states.
- When a valid transition to `CANCELLED` succeeds, the ordered quantities are restored to each corresponding product's `stockQuantity` (items are aggregated by product ID, and the product `updatedAt` is updated). On transaction-supported deployments, the conditional order status update and all stock restoration updates run in one transaction, so either both the cancellation and restoration succeed or neither does.
- Duplicate stock restoration is prevented in two layers: `CANCELLED` is terminal and has no allowed outgoing transitions (`409` on any repeat attempt), and the conditional order update requires the previous non-cancelled status. If two cancellation requests race, only the request that matches the previous status commits and restores stock; the other receives `409` without restoring stock again.
- If a previously ordered product document no longer exists at cancellation time, its restoration update is skipped with a server warning; the cancellation still completes for the remaining products.
- The update uses a conditional `findOneAndUpdate` scoped to the order ID, the manager's assigned store, and the previously read status. If a concurrent request changes the status first, the API returns `409` with `"Order status changed while updating. Please refresh and try again."`.
- Only `orderStatus` and `updatedAt` on the order are changed (`stockQuantity`/`updatedAt` on ordered products change only for cancellation restoration). Success returns `200` with `message: "Order status updated successfully."` and the updated complete order.

### Payment Handling and Ambiguities

- Order creation sets `paymentStatus` to `PENDING` for both `CASH_ON_DELIVERY` and `ONLINE_PAYMENT`. It does not mark either method as paid at placement.
- Status updates never modify `paymentStatus`. In particular, transitioning to `DELIVERED` does not mark `ONLINE_PAYMENT` or `CASH_ON_DELIVERY` orders as `PAID`, and transitioning to `CANCELLED` does not invent `FAILED`/`REFUNDED` payment or refund behavior.
- Order creation itself still performs no gateway call, transaction write, or payment-status transition. Payment initialization (`POST /api/payments/init`) is documented separately in §20; verified SSLCommerz success/fail/cancel/IPN callbacks and payment-status settlement (`PAID`/`FAILED`) are documented in §21. COD collection confirmation, refund workflows, and manual-review release tooling remain out of scope.

### Transaction and Consistency Behavior

- On MongoDB replica sets and mongos deployments (the current Atlas cluster), order creation executes conditional stock decrements, order insertion, and (for `CASH_ON_DELIVERY` only) the cart-clearing update in one transaction through `src/utils/mongo-transaction.ts`. Any validation error, stock update failure, insert failure, or COD cart update failure aborts the transaction, so no order is left behind, no stock remains partially decremented, and the cart is not cleared.
- Stock decrement updates are conditional (`{ _id, stockQuantity: { $gte: quantity } }` with `$inc: { stockQuantity: -quantity }`). This prevents concurrent orders from reducing stock below zero; MongoDB transaction conflicts are retried by the driver, and the retried operation re-reads current stock and validates again. A losing request receives `409` and leaves no partial writes.
- Eligible cancellation executes the conditional `orderStatus -> CANCELLED` update and stock restoration `$inc` updates in one transaction. If any restoration update fails, the transaction aborts and the order remains in its previous status with stock unchanged. The status guard (`orderStatus: previousStatus`) ensures only one cancellation/restoration can win.
- The transaction helper catches the standalone "transactions not supported" error and runs the same operation without a transaction. For creation, the fallback conditionally decrements stock while tracking successful adjustments; on any failure it deletes an inserted order (if any) and restores previously decremented stock on a best-effort basis before returning the error, and for COD it only clears the cart after a successful insert. On supported deployments the transaction guarantees atomicity.
- For `CASH_ON_DELIVERY`, the cart update filters on the cart `_id`, authenticated `customerId`, and the `updatedAt` value read during the operation. If the cart changes concurrently, the update matches zero documents and returns `409` with `"Cart changed while placing the order. Please try again."`, preventing a stale checkout from clearing newer cart contents.
- `ONLINE_PAYMENT` orders reserve stock at placement but do not update or clear the cart during creation. Payment initialization (`POST /api/payments/init`) also performs no cart or stock mutation. Verified success/failure/cancellation settlement (§21) clears only the paid order's cart quantities on success and restores reserved stock exactly once on verified failure/cancellation while preserving the cart for retry.
- Rejected order creation attempts leave the cart and stock unchanged and create no order. For COD, the cart is cleared only after successful stock decrement and order insertion within the same atomic operation.
- Order numbers are generated server-side and protected by the existing unique `orders.orderNumber` index; duplicate-key collisions are retried up to five times before returning a safe `409` error.
- Cancellation restores stock only for allowed cancellation transitions (`PENDING`, `CONFIRMED`, or `PROCESSING` → `CANCELLED`). `DELIVERED`/`CANCELLED` terminal transitions and `SHIPPED → CANCELLED` are rejected with `409` before any stock restoration. Repeated cancellation attempts do not restore stock again.

### Error Responses

Errors use the shared envelope `{ "status": "error", "message": "<reason>" }`:

| Status | Cases |
| --- | --- |
| `400` | Non-object/malformed body; missing/invalid `deliveryInfo` fields or contact number; invalid or missing `paymentMethod`; unexpected body fields; empty cart; unexpected query parameters; invalid order ID; missing/invalid `orderStatus`; skipped/extra query values on list pagination |
| `401` | Missing, invalid, expired, or revoked session on any Order route |
| `403` | Wrong role for the endpoint; store manager with no assigned store; store manager accessing or updating another store's order; unassigned manager on list/detail/status |
| `404` | Cart references a product that no longer exists; product's store missing/inactive; order not found on detail/status |
| `409` | Product out of stock or insufficient stock; cart contains products from multiple stores; invalid/backward/same/terminal order status transition; concurrent cart change; concurrent order status change; unrecoverable order-number collision |
| `500` | Unexpected server/database error; returns generic `"Internal server error."` without exposing stack traces, MongoDB internals, or credentials |

### Notes and Limitations

- The existing `orders` collection and its indexes are reused; no new collection, field, index, dependency, seed data, or fake order was added.
- Because the existing `Order` document references one `storeId` and one `storeManagerId`, a cart containing products from multiple stores is rejected (`409`) rather than silently split or assigned to an arbitrary store. Mixed-store checkout/cart splitting is a future workflow.
- `discount` and `deliveryCharge` are always `0` because no coupon/discount or delivery-fee rules exist in the project currently; `totalPayable` follows `subtotal - discount + deliveryCharge`.
- Product-level discounted prices are captured in `items[].price` and `subtotal`; order-level discounts are not implemented.
- Successful order creation decrements each ordered product's `stockQuantity` by its ordered quantity, and an eligible cancellation restores those quantities exactly once. Cancellation attempts blocked by transition/terminal rules or repeated cancellation requests do not change stock.
- Stock is not reserved separately before checkout; stock is decremented atomically at successful order placement. If a product no longer exists when an order is cancelled, its stock restoration is skipped.
- Customer order listing, detail, and cancellation APIs are implemented in §16 alongside customer order creation and the Store Manager list/detail/status APIs. The Customer Dashboard Overview API is documented in §14.
- Order snapshots preserve product name/image/price/unit/quantity at placement. Store and manager references are also captured at placement, while Store Manager list/detail/status authorization uses the manager's current assigned store from `stores`.
- Existing Category, Product, Admin Store Manager, Store Management, Cart, and Auth behavior remains unchanged; all verification accounts, stores, products, carts, and orders used during testing were temporary and removed afterward.

---

## 13. Store Manager Dashboard Overview API

### Root Cause

Investigation of the Store Manager overview flow found that `greenbasket-client` already requests `GET /api/dashboard/store-manager/overview`, but `greenbasket-server` had no matching route, controller, or MongoDB aggregation. Express therefore fell through to the global not-found handler and returned `404`, so the dashboard displayed its endpoint-unavailable state and no live statistics. The problem was a missing backend endpoint, not an incorrect count in an existing aggregation.

### Files Changed

- `src/controllers/dashboard.controller.ts` *(new)* — authenticated store resolution, product/order aggregation pipelines, numeric defaults, and response serialization.
- `src/routes/dashboard.routes.ts` *(new)* — `STORE_MANAGER`-protected overview route.
- `src/app.ts` — mounts `dashboardRouter` under `/api`.
- `docs/PROJECT_DOCUMENTATION.md` — root cause, endpoint, aggregation logic, security, and test results.

No frontend files, auth architecture, existing collections, or unrelated APIs were changed.

### Endpoint and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/dashboard/store-manager/overview` | `STORE_MANAGER` session | `200` with the eight live statistics |

- The route runs `requireAuth` and then `requireRoles("STORE_MANAGER")`.
- Missing, invalid, expired, or revoked sessions return `401` with `"Authentication is required."`.
- `ADMIN` and `NORMAL_USER` accounts return `403` with `"Insufficient permissions for this operation."`.
- The store manager ID is taken only from the verified session user in `response.locals.user`; no user or store identifier is accepted from the client.
- The assigned store is resolved server-side from `stores` by `storeManagerId` (lowest `_id` first, matching the existing Store Manager order/product convention). A manager with no assigned store receives `403` with `"No store is assigned to this store manager account."`.
- Query parameters, including a spoofed `storeId`, are rejected with `400`. Managers therefore cannot request another store's statistics.

### Response Structure

`GET /api/dashboard/store-manager/overview`

```json
{
  "status": "success",
  "data": {
    "totalProducts": 1,
    "availableProducts": 1,
    "lowStockProducts": 0,
    "outOfStockProducts": 0,
    "totalOrders": 0,
    "pendingOrders": 0,
    "completedOrders": 0,
    "totalSales": 0
  }
}
```

- All eight values are always present and numeric. Empty aggregations return `0`, never `null`, strings, mock values, or hardcoded data.
- `totalSales` is rounded to two decimal places.
- The frontend service already normalizes the `{ status, data }` envelope and reads `data`.

### Aggregation Logic

Both aggregations start with `{ $match: { storeId: assignedStore._id } }`, so products and orders from any other store are excluded.

Product statistics:

| Field | Logic |
| --- | --- |
| `totalProducts` | Count of all products with the assigned `storeId` |
| `availableProducts` | Products with `stockQuantity > 0` |
| `lowStockProducts` | Products with `0 < stockQuantity <= 10` |
| `outOfStockProducts` | Products with `stockQuantity <= 0` |

- Available products include low-stock products, matching the existing product availability definition (`stockQuantity > 0`).
- A low-stock threshold of **10 units** is used because the assignment does not define a threshold. This is the only inferred business rule and is documented here for clarity.
- Missing or malformed stock values are treated as `0` for defensive aggregation; valid Product API data is always a non-negative integer.

Order statistics:

| Field | Logic |
| --- | --- |
| `totalOrders` | Count of all orders with the assigned `storeId` |
| `pendingOrders` | Orders whose `orderStatus` is exactly `PENDING` |
| `completedOrders` | Orders whose `orderStatus` is exactly `DELIVERED` |
| `totalSales` | Sum of `totalPayable` for store orders whose `paymentStatus` is `PAID` |

- Status counts use the existing `ORDER_STATUSES` definitions: `PENDING`, `CONFIRMED`, `PROCESSING`, `SHIPPED`, `DELIVERED`, and `CANCELLED`.
- `totalSales` counts actual successful payment records only. `PENDING`, `FAILED`, and `REFUNDED` payments contribute `0`, so merely placing or delivering an unpaid online order does not inflate sales.
- `CANCELLED` orders remain included in `totalOrders` (the historical order count) but only contribute to `totalSales` if their payment record is still `PAID`; refunded payments are excluded.

### Test Results

Verified against the existing Store Manager account and its assigned store:

- Assigned store: `Demra Store` with one product (`Organic Apple`, stock `694`).
- Actual live response:

```json
{
  "status": "success",
  "data": {
    "totalProducts": 1,
    "availableProducts": 1,
    "lowStockProducts": 0,
    "outOfStockProducts": 0,
    "totalOrders": 0,
    "pendingOrders": 0,
    "completedOrders": 0,
    "totalSales": 0
  }
}
```

Additional temporary verification data, created and removed within the existing store:

- Products with stock `694`, `5`, `10`, `0`, and `50` produced `totalProducts: 5`, `availableProducts: 4`, `lowStockProducts: 2`, and `outOfStockProducts: 1`.
- Five orders produced `totalOrders: 5`, `pendingOrders: 1`, `completedOrders: 2`, and `totalSales: 290.5` from the two `PAID` orders.
- A second temporary manager/store returned only its own `1` product and `1` order, confirming store isolation.
- Unassigned manager, `ADMIN`, and `NORMAL_USER` requests returned `403`; unauthenticated and invalid-session requests returned `401`; a spoofed `storeId` query returned `400`.
- All temporary users, sessions, stores, products, and orders were removed, and database collection counts matched the pre-test baseline.
- `npx tsc --noEmit` — passed.
- `npm run build` — passed.

---

## 14. Customer Dashboard Overview API

### Root Cause

`greenbasket-client` already requests `GET /api/dashboard/customer/overview`, but `greenbasket-server` had no matching route, controller, or MongoDB aggregation. Express fell through to the not-found handler and returned `404`, so the Customer Dashboard could not display live order statistics or recent orders. The issue was the missing backend endpoint, not incorrect data in an existing aggregation.

### Files Changed

- `src/controllers/dashboard.controller.ts` — added authenticated customer resolution, customer-scoped order statistics aggregation, recent-order query, numeric defaults, and response serialization.
- `src/routes/dashboard.routes.ts` — added the `NORMAL_USER`-protected customer overview route.
- `docs/PROJECT_DOCUMENTATION.md` — documented the endpoint, response structure, aggregation logic, security, and test results.

No frontend files, authentication architecture, existing collections, indexes, or unrelated APIs were changed.

### Endpoint and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/dashboard/customer/overview` | `NORMAL_USER` session | `200` with the customer's live order statistics and recent orders |

- The route runs `requireAuth` and then `requireRoles("NORMAL_USER")`.
- Missing, invalid, expired, or revoked sessions return `401` with `"Authentication is required."`.
- `ADMIN` and `STORE_MANAGER` accounts return `403` with `"Insufficient permissions for this operation."`.
- The customer ID is derived only from the trusted verified session user in `response.locals.user` as a MongoDB `ObjectId`. `customerId` is never accepted from query parameters, body fields, or headers.
- Query parameters, including a spoofed `customerId`, are rejected with `400` instead of being used to resolve orders.

### Response Structure

`GET /api/dashboard/customer/overview`

Empty customer:

```json
{
  "status": "success",
  "data": {
    "totalOrders": 0,
    "pendingOrders": 0,
    "completedOrders": 0,
    "cancelledOrders": 0,
    "recentOrdersCount": 0,
    "recentOrders": []
  }
}
```

Customer with orders:

```json
{
  "status": "success",
  "data": {
    "totalOrders": 6,
    "pendingOrders": 1,
    "completedOrders": 2,
    "cancelledOrders": 1,
    "recentOrdersCount": 5,
    "recentOrders": [
      {
        "id": "6b27662f55eb6002ca34272a",
        "orderNumber": "GB-20261220-A1B2C3D4",
        "status": "PENDING",
        "total": 120.5,
        "createdAt": "2026-12-20T11:50:00.000Z"
      }
    ]
  }
}
```

- `recentOrders` entries expose the order number (`orderNumber`), order date (`createdAt`), total amount (`total`, from the stored `totalPayable` rounded to two decimals), and current order status (`status`, from `orderStatus`).
- `id` is included as the order document ID for stable frontend keys, and `recentOrdersCount` lets the dashboard show the number of recent orders directly.
- All four statistics and `recentOrdersCount` are always numeric; empty results are `0`, never `null`, strings, mock values, or hardcoded data.
- `recentOrders` is always an array (empty when the customer has no orders).

### Aggregation and Query Logic

- Statistics start with `{ $match: { customerId } }`, where `customerId` is the verified logged-in customer's ObjectId, so other customers' orders are excluded.
- Recent orders use `find({ customerId })`, sorted by `{ createdAt: -1, _id: -1 }` for newest-first ordering, with a limit of **5** orders.
- The 5-order recent limit is a documented presentation choice because the assignment specifies a recent-order summary without a fixed count.

| Field | Logic |
| --- | --- |
| `totalOrders` | Count of all orders whose `customerId` is the authenticated customer |
| `pendingOrders` | Orders whose `orderStatus` is exactly `PENDING` |
| `completedOrders` | Orders whose `orderStatus` is exactly `DELIVERED` |
| `cancelledOrders` | Orders whose `orderStatus` is exactly `CANCELLED` |
| `recentOrders` | Up to 5 customer orders, newest first, with order number, date, total, and current status |
| `recentOrdersCount` | Number of entries returned in `recentOrders` |

- Status counts reuse the existing `ORDER_STATUSES` definitions: `PENDING`, `CONFIRMED`, `PROCESSING`, `SHIPPED`, `DELIVERED`, and `CANCELLED`. `totalOrders` includes orders in every status, including `CANCELLED`.
- The existing `orders` collection, `Order`/`OrderDocument` types, `ORDER_STATUSES` constants, and `orders_customer_created_at_idx` index are reused; no schema or index changes were added.

### Test Results

Verified with temporary Better Auth accounts, a temporary store, and temporary orders, all removed afterward:

- Customer with no orders returned `totalOrders: 0`, `pendingOrders: 0`, `completedOrders: 0`, `cancelledOrders: 0`, `recentOrdersCount: 0`, and `recentOrders: []`.
- Customer with 6 orders (`PENDING`, `DELIVERED`, `CANCELLED`, `CONFIRMED`, `SHIPPED`, `DELIVERED`) returned `totalOrders: 6`, `pendingOrders: 1`, `completedOrders: 2`, and `cancelledOrders: 1`.
- Recent orders returned the 5 newest orders only, sorted newest first by `createdAt`, each with the expected `orderNumber`, `status`, `total`, and ISO `createdAt`.
- A second customer initially received all zeros, then received only their own 1 order after one was added; the first customer's counts and recent orders remained unchanged, confirming customer isolation.
- A spoofed `?customerId=<other customer>` query returned `400`.
- `ADMIN` and `STORE_MANAGER` requests returned `403`; unauthenticated and invalid-session requests returned `401`.
- All temporary records were removed and database collection counts matched the pre-test baseline.
- `npx tsc --noEmit` — passed.
- `npm run build` — passed.

---

## 15. Admin Dashboard Overview API

### Root Cause

`greenbasket-client` already requests `GET /api/dashboard/admin/overview`, but `greenbasket-server` had no matching route, controller, or MongoDB aggregation. Express returned `404`, so the Admin Dashboard could not display live marketplace statistics. The endpoint was missing rather than an existing aggregation being inaccurate.

### Files Changed

- `src/controllers/dashboard.controller.ts` — added admin role verification, user-role aggregation, store/product counts, global order statistics aggregation, successful-payment revenue aggregation, numeric defaults, and response serialization.
- `src/routes/dashboard.routes.ts` — added the `ADMIN`-protected admin overview route using the existing `requireAuth` and `requireAdmin` middleware.
- `docs/PROJECT_DOCUMENTATION.md` — documented the endpoint, response structure, aggregation logic, revenue rules, security, and test results.

No frontend files, authentication architecture, existing collections, indexes, or unrelated APIs were changed.

### Endpoint and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/dashboard/admin/overview` | `ADMIN` session | `200` with the eight live marketplace statistics |

- The route runs `requireAuth` and then `requireAdmin`.
- Missing, invalid, expired, or revoked sessions return `401` with `"Authentication is required."`.
- `STORE_MANAGER` and `NORMAL_USER` accounts return `403` with `"Admin access is required."`.
- Query parameters are rejected with `400`; the statistics are global and are never derived from client-supplied filters or identifiers.

### Response Structure

`GET /api/dashboard/admin/overview`

```json
{
  "status": "success",
  "data": {
    "totalCustomers": 3,
    "totalStoreManagers": 2,
    "totalStores": 1,
    "totalProducts": 2,
    "totalOrders": 0,
    "pendingOrders": 0,
    "deliveredOrders": 0,
    "totalRevenue": 0
  }
}
```

- All eight fields are always present and numeric. Collections with no matching records return `0`, never `null`, strings, mock values, or hardcoded data.
- `totalRevenue` is rounded to two decimal places.
- The frontend service already reads the `{ status, data }` envelope.

### Aggregation and Query Logic

| Field | Logic |
| --- | --- |
| `totalCustomers` | Count of `user` documents whose `role` is `NORMAL_USER` (active and inactive accounts) |
| `totalStoreManagers` | Count of `user` documents whose `role` is `STORE_MANAGER` (active and inactive accounts) |
| `totalStores` | Count of all documents in `stores` |
| `totalProducts` | Count of all documents in `products` |
| `totalOrders` | Count of all orders in `orders` |
| `pendingOrders` | Orders whose `orderStatus` is exactly `PENDING` |
| `deliveredOrders` | Orders whose `orderStatus` is exactly `DELIVERED` |
| `totalRevenue` | Sum of successful payment amounts, rounded to two decimals |

Revenue rules:

- When `transactions` contains payment records, revenue is the sum of `amount` for transactions whose `paymentStatus` is exactly `PAID`. Pending, failed, and refunded transaction records contribute `0`.
- Until payment integration writes transaction records, the endpoint falls back to successful order payment records: the sum of `totalPayable` for orders whose `paymentStatus` is `PAID` and whose `orderStatus` is not `CANCELLED`. Pending, failed, refunded, and cancelled orders do not contribute.
- This fallback prevents revenue from always being `0` in the current application while keeping `transactions` authoritative once payment transaction records exist.
- User-role counts use a MongoDB aggregation over the existing Better Auth `user` collection. Store/product counts use MongoDB count queries. Order and transaction statistics use MongoDB aggregation pipelines; no payment gateway or transaction-writing flow was added in this task.

### Test Results

Verified with temporary Better Auth accounts, a temporary store, product, orders, and transactions, all removed afterward:

- Baseline with no orders/transactions returned numeric `0` for `totalOrders`, `pendingOrders`, `deliveredOrders`, and `totalRevenue`; the account, store, and product counts matched direct database queries.
- Added 5 temporary orders (`PENDING`, `DELIVERED`, `SHIPPED`, `CANCELLED`, `DELIVERED`) increased `totalOrders` by `5`, `pendingOrders` by `1`, and `deliveredOrders` by `2`; temporary store/product records each increased their totals by `1`.
- Order fallback revenue counted only the non-cancelled `PAID` order (`100.5`) and excluded pending, failed, refunded, and cancelled order payments.
- Seeded transaction records (`PAID` `100.5`, `PAID` `49.5`, `PENDING`, `FAILED`, `REFUNDED`) produced `totalRevenue: 150`, confirming only successful transactions were summed.
- `STORE_MANAGER` and `NORMAL_USER` returned `403`; unauthenticated and invalid-session requests returned `401`; an unexpected query parameter returned `400`.
- All temporary records were removed and database collection counts matched the pre-test baseline.
- `npx tsc --noEmit` — passed.
- `npm run build` — passed.

---

## 16. Customer Orders and Order Cancellation API

### Endpoints and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/orders` | `NORMAL_USER` session | `200` paginated list of the authenticated customer's orders, newest first |
| `GET /api/orders/:id` | `NORMAL_USER` session | `200` complete details for the authenticated customer's own order |
| `PATCH /api/orders/:id/cancel` | `NORMAL_USER` session | `200` cancel an eligible order and restore its product stock once |

- Every route runs `requireAuth` followed by `requireRoles("NORMAL_USER")`.
- Missing, invalid, expired, or revoked sessions return `401` with `"Authentication is required."`.
- `ADMIN` and `STORE_MANAGER` accounts return `403` with `"Insufficient permissions for this operation."`.
- The customer ID is derived only from the trusted verified session user (`response.locals.user.id`) as a MongoDB `ObjectId`; `customerId` is never accepted from query parameters, body fields, or headers.
- The implementation reuses the existing `Order`/`OrderItem`/`OrderDocument` types, `getOrdersCollection()`, `getProductsCollection()`, the existing `orders_customer_created_at_idx` index, pagination helpers, validation helpers, `HttpError`, `mapMongoError`, and the existing order status transition/cancellation/stock-restoration logic. No new collection, schema field, index, dependency, or payment behavior was added.

### Listing Customer Orders

`GET /api/orders`

Query parameters (same validation as Store Manager order listing):

| Parameter | Default | Rules |
| --- | --- | --- |
| `page` | `1` | Positive integer |
| `limit` | `10` | Positive integer from `1` to `100` |

- Unexpected query parameters, including a spoofed `customerId`, return `400`.
- The query filter is always `{ customerId }` derived from the session, so other customers' orders are never returned.
- Results are sorted by `{ createdAt: -1, _id: 1 }` (newest first) and paginated with the existing `{ total, page, limit, totalPages }` shape.
- An empty list returns `data: []` and pagination with `total: 0`.

Response:

```json
{
  "status": "success",
  "pagination": {
    "total": 4,
    "page": 1,
    "limit": 2,
    "totalPages": 2
  },
  "data": [
    {
      "_id": "6b27662f55eb6002ca34272a",
      "orderNumber": "GB-20261220-A1B2C3D4",
      "customerId": "6b25147e650b8d9093045790",
      "storeId": "6b262d10bc5dbd9b77ac890f",
      "storeManagerId": "6b269d0ce926d8bd885a326b",
      "items": [
        {
          "productId": "6b262d23bc5dbd9b77ac8910",
          "name": "Organic Apple",
          "imageUrl": "https://example.com/product.jpg",
          "price": 100,
          "unit": "piece",
          "quantity": 2
        }
      ],
      "subtotal": 200,
      "discount": 0,
      "deliveryCharge": 0,
      "totalPayable": 200,
      "deliveryInfo": {
        "customerName": "Ayesha Rahman",
        "contactNumber": "+880 1712-345678",
        "address": "House 10, Road 5, Dhanmondi, Dhaka"
      },
      "paymentMethod": "CASH_ON_DELIVERY",
      "paymentStatus": "PENDING",
      "orderStatus": "PENDING",
      "createdAt": "2026-12-20T14:01:00.000Z",
      "updatedAt": "2026-12-20T14:01:00.000Z"
    }
  ]
}
```

Each order includes `orderNumber`, `items`, `totalPayable`, `orderStatus`, `paymentStatus`, and `createdAt`, along with the existing full order response fields.

### Order Detail

`GET /api/orders/:id`

- Queries `orders` with both `{ _id: orderId, customerId }` from the verified session.
- Returns `200` with the same complete `toOrderResponse` shape shown above.
- Malformed IDs, nonexistent orders, and orders belonging to another customer all return `404` with `"Order not found."`, so inaccessible orders are not disclosed.
- Unexpected query parameters return `400`.

### Order Cancellation

`PATCH /api/orders/:id/cancel`

- Requires an empty request body; unexpected body fields return `400`. Unexpected query parameters also return `400`; malformed IDs return `404`.
- The order is resolved with `{ _id, customerId }` from the verified session. Nonexistent or other-customer orders return `404` and are not modified.
- Cancellation follows the existing `ALLOWED_ORDER_STATUS_TRANSITIONS` rules: only `PENDING`, `CONFIRMED`, and `PROCESSING` orders may transition to `CANCELLED`. `SHIPPED`, `DELIVERED`, `CANCELLED` (including duplicates), and any other invalid transition return `409` with `"Invalid order status transition from <status> to CANCELLED."`.
- Eligible cancellation reuses the existing transactional cancellation helper: the status update is conditional on `{ _id, customerId, orderStatus: previousStatus }`, and only the request that wins that conditional update calls `restoreOrderStock`.
- Product stock is restored by aggregating ordered quantities per product and incrementing `stockQuantity` inside the same transaction-supported operation as the status update. If the conditional update fails because a concurrent cancellation or status change already happened, the request returns `409` (`"Order status changed while cancelling. Please refresh and try again."`) and does not restore stock again. A duplicate or concurrent duplicate cancellation therefore restores stock exactly once.
- Only `orderStatus` and `updatedAt` on the order are changed. `paymentStatus` is never marked paid and no payment gateway or refund logic was introduced.

Success response:

```json
{
  "status": "success",
  "message": "Order cancelled successfully.",
  "data": {
    "_id": "6b27662f55eb6002ca34272a",
    "orderNumber": "GB-20261220-A1B2C3D4",
    "orderStatus": "CANCELLED",
    "paymentStatus": "PENDING"
  }
}
```

(The actual `data` contains the full order response shape.)

### Error Responses

Errors use the existing `{ "status": "error", "message": "<reason>" }` envelope:

| Status | Cases |
| --- | --- |
| `400` | Invalid `page`/`limit` or unexpected query parameters; unexpected cancel request body; malformed JSON |
| `401` | Missing, invalid, expired, or revoked session |
| `403` | `ADMIN` or `STORE_MANAGER` calling customer-only routes |
| `404` | Invalid/malformed order ID, nonexistent order, or order owned by another customer |
| `409` | Invalid cancellation transition (`SHIPPED`/`DELIVERED`/`CANCELLED`) or concurrent status change while cancelling |
| `500` | Unexpected server/database error; returns generic `"Internal server error."` |

### Test Results

Verified by `tests/customer-orders.test.ts` (`npm run test:customer-orders`) with temporary Better Auth accounts, a temporary store, products, and orders, all removed afterward:

- Customer with 4 orders received only their own orders. `page=1&limit=2` returned the 2 newest orders and `page=2&limit=2` returned the 2 older orders with `{ total: 4, page, limit, totalPages: 2 }`; out-of-range pages returned `data: []`.
- Orders included `orderNumber`, `items`, `totalPayable`, `orderStatus`, `paymentStatus`, and `createdAt`.
- A second customer initially received an empty list and, after placing an order, saw only that order; the first customer's list remained limited to their own 4 orders.
- The customer's own detail returned `200` with full order data; another customer's detail, malformed IDs, and unknown IDs returned `404`; query parameter spoofing returned `400`.
- Eligible cancellations from `PENDING`, `CONFIRMED`, and `PROCESSING` restored stock exactly once and set `orderStatus: "CANCELLED"` while keeping `paymentStatus: "PENDING"`.
- Duplicate cancellation, cancellation from `SHIPPED`, other-customer cancellation, and invalid cancel bodies were rejected (`409`/`404`/`400`) without changing stock.
- Concurrent duplicate cancellation returned one `200` and one `409` and restored stock exactly once.
- `ADMIN` and `STORE_MANAGER` requests to all three routes returned `403`; unauthenticated and invalid-session requests returned `401`.
- `npm run test:order-stock` (9 tests) passed, confirming existing Store Manager order APIs and cancellation/stock behavior remain intact.
- All temporary records were removed and database collection counts matched the pre-test baseline.
- `npx tsc --noEmit` — passed.
- `npm run build` — passed.
- Lint: no lint script/ESLint configuration exists in `greenbasket-server` (see `package.json`); `npm run lint` is unavailable.

---

## 17. Checkout and Delivery Address Support

### Summary

Checkout is handled by the existing authenticated order-creation endpoint `POST /api/orders`. The endpoint accepts customer delivery information, validates cart contents, product availability, and current stock, calculates all monetary values on the server, stores delivery and item snapshots, decrements stock, and returns the created order. `CASH_ON_DELIVERY` clears the cart at creation; `ONLINE_PAYMENT` preserves the cart until a later verified payment-success step (updated in §20). No new collection, schema field, index, dependency, payment gateway, or checkout route was added in this step.

### Changed Files

- `src/validations/order.validation.ts` — tightened delivery contact-number validation so it requires at least one digit, rejects punctuation-only values and newline/control characters, and allows an optional leading `(` in addition to `+` and digits while keeping the 5-30 character limit and allowed separators.
- `src/controllers/order.controller.ts` — added explicit validation for malformed `carts.items`, validated each stored cart item as an object before checking product references and positive safe-integer quantities, and copied `deliveryInfo` into the new order as an independent snapshot object.
- `tests/checkout-delivery.test.ts` *(new)* — integration coverage for checkout, delivery validation, server-side totals, snapshot immutability, stock, COD cart clearing, online cart preservation, unavailable products, and cleanup.
- `package.json` — added the `test:checkout` script.

### Delivery Information Validation

`deliveryInfo` is required and must be a JSON object containing only:

| Field | Validation |
| --- | --- |
| `customerName` | Required string, trimmed, non-empty, at most 150 characters |
| `contactNumber` | Required string, trimmed, 5-30 characters, starting with `+`, a digit, or `(`, using only digits, spaces, `+`, `-`, parentheses, or dots, and containing at least one digit |
| `address` | Required string, trimmed, non-empty, at most 500 characters |

Missing, blank, non-string, too-long, or incorrectly formatted values return `400` with the shared error envelope. Extra `deliveryInfo` fields and extra top-level fields, including client-supplied items, IDs, prices, stock, discounts, delivery charges, totals, payment status, or order status, return `400` and are never persisted. Query parameters on `POST /api/orders` return `400`.

The validated values are copied into `orders.deliveryInfo` when the order is created. They are stored on the order document itself and are never re-read from the user/account profile, so changing a customer's profile later does not change any existing order's delivery snapshot. The response and all order detail/list endpoints continue returning this snapshot.

### Cart, Product, and Stock Validation

Before any stock decrement or order insert, order creation now explicitly validates that:

1. The authenticated customer's cart exists and `cart.items` is an array (malformed cart data returns `400`).
2. The cart is not empty (`400`, `"Cart is empty."`).
3. Every stored cart item is an object with an `ObjectId` product reference and a positive safe-integer quantity; duplicate product references are aggregated before validation and decrementing.
4. Every referenced product still exists (`404`, `"Product not found."`).
5. Every product's store exists and is active (`404`, `"Product is not available because its store is inactive."`).
6. All items belong to the same store (`409` for mixed-store carts).
7. Current stock is available: zero/invalid stock returns `409` (`"Product is out of stock."`); requested quantity above available stock returns `409` with the available quantity.
8. Each product's effective unit price (`discountedPrice` when present, otherwise `regularPrice`) is a finite positive number.

All checks happen before the stock-decrement loop, and the subsequent conditional decrement (`stockQuantity >= quantity`) still protects against concurrent orders so stock cannot be reduced below zero.

### Server-Side Totals and Persistence

All monetary values are calculated only from current `products` data and stored cart quantities:

- `items[].price`: current effective unit price at creation time, snapshotted into the order.
- Item subtotal: `roundMoney(price * quantity)`.
- `subtotal`: sum of item subtotals rounded to two decimal places.
- `discount`: `0` (no coupon or order-level discount system exists yet).
- `deliveryCharge`: `0` (no delivery-fee rule or configuration exists yet).
- `totalPayable`: `roundMoney(subtotal - discount + deliveryCharge)`.

The client cannot set or influence any of these values. Product name, image URL, unit, price, and quantity are also snapshotted into `items` so later product edits do not change historical orders.

Order creation preserves the existing transaction/fallback flow: conditional stock decrements, order insertion with a generated unique `GB-YYYYMMDD-XXXXXXXX` order number, and cart clearing (`items: []`) for `CASH_ON_DELIVERY` execute in the shared `src/utils/mongo-transaction.ts` helper, with compensating stock restoration on standalone deployments that do not support transactions. For `ONLINE_PAYMENT`, stock is decremented and the order is created with `paymentStatus: "PENDING"` and `orderStatus: "PENDING"`, but the cart is preserved until verified payment success is implemented in the callback step. No payment status transition or gateway logic is executed during order creation. Success returns `201` with the full order response including `deliveryInfo`, item snapshots, `subtotal`, `discount`, `deliveryCharge`, and `totalPayable`.

### Test Results

Verified with temporary Better Auth accounts, a temporary store, products, carts, and orders, all removed afterward with database collection counts matching the pre-test baseline:

- `npm run test:checkout` — passed (6/6 tests and subtests):
  - A valid `ONLINE_PAYMENT` checkout trimmed delivery strings, returned the stored delivery snapshot, calculated `79.99 * 2 + 45.5 * 3 = 296.48` server-side (`subtotal: 296.48`, `discount: 0`, `deliveryCharge: 0`, `totalPayable: 296.48`), generated an order number, decremented stock from 10 to 8 and 5 to 2, preserved both cart items and their quantities/totals, and left `paymentStatus: "PENDING"` and `orderStatus: "PENDING"`.
  - Updating the user profile's name, phone, and address afterward did not change the existing order's delivery snapshot returned by `GET /api/orders/:id`.
  - A `CASH_ON_DELIVERY` checkout also remained `PENDING`, kept its own distinct delivery snapshot, cleared the cart, and did not alter the earlier order.
  - Missing/null/non-object/blank/non-string/overlong delivery fields, invalid phone values (too short, alphabetic, punctuation-only, newline-containing, too long), unexpected nested/top-level fields, invalid/missing payment methods, non-object bodies, and query parameters all returned `400` without creating an order or changing stock/cart.
  - Out-of-stock, insufficient-stock, deleted-product, inactive-store, and empty-cart cases returned the expected `409`/`404`/`400` errors without creating orders or changing stock, and rejected carts retained their items.
- `npm run test:order-stock` — passed (9/9), confirming Store Manager order, stock deduction, and cancellation behavior remain intact.
- `npm run test:customer-orders` — passed (7/7), confirming customer list, detail, ownership, and cancellation APIs remain intact.
- `npx tsc --noEmit` — passed.
- `npm run build` — passed.

### Remaining Limitations

- `discount` and `deliveryCharge` remain `0` because the project has no coupon/discount or delivery-fee rules; totals still follow `subtotal - discount + deliveryCharge`.
- Mixed-store carts are rejected rather than split; the existing `Order` model references one store.
- Payment gateway callbacks/IPN and settlement are implemented in §21: verified success clears the ordered cart quantities, verified failure/cancellation restores reserved stock exactly once and preserves the cart, and order creation itself still leaves payment status `PENDING`.
- No lint script or ESLint configuration exists in `greenbasket-server`; lint could not be run.

---

## 18. Admin Manage Transactions API

### Endpoints and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/admin/transactions` | `ADMIN` session | `200` paginated and filterable list of all transactions, newest first |
| `GET /api/admin/transactions/:transactionId` | `ADMIN` session | `200` details for one transaction |

- Every route runs `requireAuth` followed by `requireAdmin`. Missing, invalid, expired, or revoked sessions return `401` with `"Authentication is required."`; authenticated `NORMAL_USER` and `STORE_MANAGER` accounts return `403`.
- The implementation reuses the existing `Transaction`/`TransactionDocument` types, `getTransactionsCollection()`, `getOrdersCollection()`, the read-only Better Auth `user` collection, `HttpError`, `mapMongoError`, `assertNoQueryParameters`, and existing pagination/error envelopes. No new collection, schema field, index, dependency, payment gateway, or transaction-writing logic was added.
- Transaction documents are never created, updated, or deleted by these endpoints. `paymentStatus` is read as stored; no payment is marked successful or failed by this API.

### Listing Transactions

`GET /api/admin/transactions`

Query parameters:

| Parameter | Default | Rules |
| --- | --- | --- |
| `page` | `1` | Positive integer |
| `limit` | `10` | Positive integer from `1` to `100` |
| `paymentStatus` | none (all) | One of `PENDING`, `PAID`, `FAILED`, `REFUNDED` |

- Unexpected query parameters, repeated parameters, invalid page/limit values, and invalid payment statuses return `400`.
- Results are sorted by `{ transactionTime: -1, _id: 1 }` (newest transaction first) and use the existing `{ total, page, limit, totalPages }` pagination shape. An empty collection or filtered result returns `data: []` with `totalPages: 0` when `total` is zero; a page beyond the last returns `data: []` while preserving the actual `total` and `totalPages`.
- Transaction data is joined read-only for display: `orders` supplies `orderNumber` (with the order's `deliveryInfo.customerName` as a name fallback), and the Better Auth `user` collection supplies `customerName` and `customerEmail`. Missing referenced records resolve to `null` without failing the list.

Response:

```json
{
  "status": "success",
  "pagination": {
    "total": 5,
    "page": 1,
    "limit": 2,
    "totalPages": 3
  },
  "data": [
    {
      "_id": "6b27662f55eb6002ca34272a",
      "transactionId": "TXN-20261201-0001",
      "orderId": "6b27662f55eb6002ca34272b",
      "orderNumber": "GB-20261201-A1B2C3D4",
      "customerId": "6b25147e650b8d9093045790",
      "customerName": "Ayesha Rahman",
      "customerEmail": "ayesha@example.com",
      "amount": 420,
      "paymentMethod": "CASH_ON_DELIVERY",
      "paymentStatus": "PAID",
      "transactionTime": "2026-12-01T00:00:05.000Z",
      "createdAt": "2026-12-01T00:00:05.000Z",
      "updatedAt": "2026-12-01T00:00:05.000Z"
    }
  ]
}
```

Each transaction includes `transactionId`, `orderNumber`, `customerName`, `customerEmail`, `amount`, `paymentStatus`, `paymentMethod`, and `transactionTime` (the transaction date), along with the order/customer references and timestamps needed by the admin dashboard.

### Transaction Detail

`GET /api/admin/transactions/:transactionId`

- Resolves the stored transaction by its unique string `transactionId` (and, if that does not match and the value is a 24-character hex ObjectId, by the transaction document `_id`) and returns the same joined response shape shown above under `data`.
- Missing records return `404` with `"Transaction not found."`.
- Blank, control-character, or overlong transaction IDs return `400` with `"Invalid transaction ID."`.
- Unexpected query parameters return `400`.
- The endpoint performs read-only queries only.

### Error Responses

Errors use the existing `{ "status": "error", "message": "<reason>" }` envelope:

| Status | Cases |
| --- | --- |
| `400` | Invalid `page`/`limit`/`paymentStatus` or unexpected/repeated query parameters; malformed transaction ID; unexpected query parameters on detail |
| `401` | Missing, invalid, expired, or revoked session |
| `403` | Authenticated `NORMAL_USER` or `STORE_MANAGER` calling admin-only routes |
| `404` | Transaction ID does not match an existing transaction |
| `500` | Unexpected server/database error; returns generic `"Internal server error."` |

### Test Results

Verified by `tests/admin-transactions.test.ts` (`npm run test:admin-transactions`) with temporary Better Auth accounts, temporary orders, and temporary transactions, all removed afterward:

- Empty transaction collection returned `200` with `data: []` and `{ total: 0, page: 1, limit: 10, totalPages: 0 }`.
- With 5 temporary transactions across 2 orders, `page=1&limit=2`, `page=2&limit=2`, `page=3&limit=2`, and an out-of-range page returned the expected newest-first ordering, counts, and pagination metadata.
- List items included `transactionId`, joined `orderNumber`, `customerName`/`customerEmail`, `amount`, `paymentMethod`, `paymentStatus`, and `transactionTime`.
- Each `paymentStatus` filter (`PENDING`, `PAID`, `FAILED`, `REFUNDED`) returned only matching transactions; combined status filtering with pagination worked.
- Invalid list parameters (`page`, `limit`, unknown/case-mismatched `paymentStatus`, unexpected `customerId`, repeated parameters) returned `400`.
- Detail returned the complete transaction record; invalid/overlong/blank/control-character IDs and unexpected detail query parameters returned `400`; an unknown transaction ID returned `404`.
- `ADMIN` list and detail succeeded, `NORMAL_USER` and `STORE_MANAGER` requests returned `403`, and unauthenticated requests returned `401`.
- Before/after snapshots confirmed the temporary transaction documents were unchanged by all read endpoints; cleanup restored all collection counts to the pre-test baseline.
- Existing `npm run test:order-stock`, `npm run test:customer-orders`, and `npm run test:checkout` suites, plus `npx tsc --noEmit` and `npm run build`, passed.
- Lint remains unavailable because no lint script or ESLint configuration exists in `greenbasket-server`.

---

## 19. SSLCommerz Configuration Layer

This step adds only the validated SSLCommerz environment configuration and a typed provider layer for future Hosted Payment Integration. No payment initialization endpoint, callback/IPN route, Order/Transaction writer, Cart change, Stock change, or frontend change was added. No SSLCommerz network request, sandbox request, or MongoDB query/write was performed.

### Environment Configuration

The backend validates these names in `src/config/env.ts` (values are never printed or committed):

| Variable | Required | Behavior |
| --- | --- | --- |
| `SSLCOMMERZ_STORE_ID` | Yes | Merchant store ID. Must be 1-128 characters using letters, digits, dots, underscores, or hyphens. Missing or malformed values raise `SslCommerzConfigurationError` with a safe message that does not echo the input. |
| `SSLCOMMERZ_STORE_PASS` | Yes | Store password. Must be 1-512 characters without control characters. Missing or malformed values raise a safe error without echoing the input. |
| `SSLCOMMERZ_STORE_IS_LIVE` | No | Mode selector. Defaults to Sandbox when unset, blank, or `false`. Live mode is enabled only when explicitly set to `true` (case-insensitive). Any other value is rejected with a safe error. |
| `SERVER_URL` | No | Public backend base URL reserved for future payment callback URLs. Must be a valid `http(s)` URL; trailing slashes are stripped. Defaults to `http://localhost:${PORT}` for local development. When `SSLCOMMERZ_STORE_IS_LIVE=true`, it must use `https://`. |

These variables are server-side only. `greenbasket-server/.env` was not modified; the existing `.env` already contained valid values for the three SSLCommerz credential/mode names (current mode is Sandbox), and `SERVER_URL` safely falls back to the local default until a public URL is configured.

### Provider Layer and Endpoints

`src/config/sslcommerz.ts` exports:

- `SSLCOMMERZ_SANDBOX_BASE_URL = "https://sandbox.sslcommerz.com"`
- `SSLCOMMERZ_LIVE_BASE_URL = "https://securepay.sslcommerz.com"`
- `resolveSslCommerzEndpoints(isLive: boolean)` returning the base URL and the official Hosted Payment endpoints:
  - Initiation: `/gwprocess/v4/api.php`
  - Validation: `/validator/api/validationserverAPI.php`
  - Refund / transaction query: `/validator/api/merchantTransIDvalidationAPI.php`
- Validation helpers `parseSslCommerzStoreId`, `parseSslCommerzStorePass`, `parseSslCommerzIsLive`, and `SslCommerzConfigurationError`
- Immutable `SslCommerzProvider` holding `mode` (`sandbox` or `live`), `isLive`, `baseUrl`, `serverUrl`, and `endpoints`

`env.sslCommerz` exposes the configured `SslCommerzProvider`; `env.serverUrl` exposes the validated public base URL. All endpoints use HTTPS, and the runtime environment's minimum TLS version is TLS 1.2 (`tls.DEFAULT_MIN_VERSION = TLSv1.2`, OpenSSL 3.5.9).

### Security Behavior

- Sandbox is the default mode; Live requires an explicit `true` flag and an HTTPS `SERVER_URL`.
- Credentials are stored in private class fields (`#storeId`, `#storePass`) and omitted from `console.log`/`util.inspect` output and `JSON.stringify` via `toJSON()`. No credential values appear in configuration error messages.
- Credential-bearing validation/status request URLs are constructed only inside the server-side HTTP client and are never logged or exposed in API responses (§21).
- No secrets or `.env` values were printed during implementation or verification.

### Files and Verification

- Modified: `src/config/env.ts`, `docs/PROJECT_DOCUMENTATION.md`
- Created: `src/config/sslcommerz.ts`

Verification results:

- `npx tsc --noEmit` passed.
- ESLint is unavailable: no ESLint package, configuration, or lint script exists in `greenbasket-server`; no packages were installed.
- Sandbox default confirmed when `SSLCOMMERZ_STORE_IS_LIVE` is unset or `false`; Live endpoint selection confirmed with `true` and an HTTPS `SERVER_URL`.
- Missing/malformed `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASS`, `SSLCOMMERZ_STORE_IS_LIVE`, and `SERVER_URL` produce safe errors that do not echo supplied values.
- Inspect/JSON output of the configured provider contains no store ID or store password.
- No payment requests and no MongoDB access or writes were performed during this step.

---

## 20. SSLCommerz Payment Initialization (Step 2)

### Summary

This step adds the authenticated `POST /api/payments/init` endpoint, server-side transaction ID generation, pending transaction persistence, and the server-to-server SSLCommerz Hosted Payment Session API call. It returns only the SSLCommerz `GatewayPageURL` and safe transaction metadata. Callback/IPN routes, gateway validation, payment-status settlement (`PAID`/`FAILED`/`REFUNDED`), refunds, cart clearing after online payment, and reserved-stock restoration on failed online payment are intentionally not implemented in this step. No frontend file, `.env` value, or unrelated API was changed.

### Files

- Created: `src/validations/payment.validation.ts`, `src/lib/sslcommerz-client.ts`, `src/controllers/payment.controller.ts`, `src/routes/payment.routes.ts`, `tests/payment-init.test.ts`
- Modified: `src/app.ts` (mounts `paymentRouter` under `/api`), `src/types/transaction.types.ts` (optional `gatewayPageUrl`, `gatewaySessionKey`, `failureReason`), `src/models/transaction.model.ts` (partial unique pending-per-order index), `src/controllers/order.controller.ts` (online checkout preserves cart; COD still clears it), `tests/checkout-delivery.test.ts` (updated online/COD cart expectations), `package.json` (`test:payments`), `docs/PROJECT_DOCUMENTATION.md`

### Endpoint and Access Control

`POST /api/payments/init`

- Protected by `requireAuth` followed by `requireRoles("NORMAL_USER")` in `src/routes/payment.routes.ts`.
- Unauthenticated requests return `401` (`"Authentication is required."`); authenticated `ADMIN`/`STORE_MANAGER` accounts return `403` (`"Insufficient permissions for this operation."`).

Request body:

```json
{
  "orderId": "66b1f2c3d4e5f6a7b8c9d0e1"
}
```

- Only `orderId` (24-character hexadecimal MongoDB `ObjectId`) is accepted. Missing/invalid IDs return `400`.
- Unexpected body fields such as `amount`, `currency`, `paymentStatus`, `customerId`, or customer details return `400` (`"Unexpected field(s) in request body: ..."`); query parameters on the endpoint also return `400`.
- Client-supplied amount, currency, status, and customer info are never trusted or persisted.

### Eligibility and Trusted Data

Before any transaction is created or provider call is made, the backend loads the order scoped to `{ _id: orderId, customerId }` using the trusted session customer ID:

- Foreign or missing order: `404` (`"Order not found."`).
- Non-`ONLINE_PAYMENT` order (including COD): `409` (`"This order is not eligible for online payment initialization."`).
- Order `paymentStatus` must be `PENDING` (`409`, `"Order payment is not in a payable state."`) and `orderStatus` must be `PENDING` (`409`, `"Order status is not eligible for payment initialization."`).
- `order.totalPayable` must be a finite BDT amount from `10` to `500000` with at most two decimal places; otherwise `409` (`"Order amount is outside the supported SSLCommerz limits."`). The amount is sent as `234.50` style two-decimal BDT; it is never taken from the request.
- Order items and delivery snapshot must be valid/complete (`409` on malformed stored data).
- Customer email is read server-side from the Better Auth `user` collection by the trusted customer ID and validated; missing/invalid email returns `409` (`"A verified customer email is required for online payment."`).

### Transaction ID and Persistence Flow

- Transaction IDs are generated with Node `crypto.randomBytes(6)` (12 uppercase hex characters) in the format `GB-TXN-YYYYMMDD-<12 hex>` (UTC date, 28 characters, under SSLCommerz's 30-character limit). Insert collisions on `transactionId` are retried up to five times.
- A `PENDING` transaction document is inserted **before** calling SSLCommerz, with `transactionId`, `orderId`, `customerId`, `amount` (`order.totalPayable`), `paymentMethod: "ONLINE_PAYMENT"`, `paymentStatus: "PENDING"`, `transactionTime`, `createdAt`, and `updatedAt`.
- `transactions_order_pending_unique_idx` is a unique partial index on `{ orderId: 1 }` with `partialFilterExpression: { paymentStatus: "PENDING" }`, guaranteeing at most one pending attempt per order. Duplicate concurrent insert races are converted into either an idempotent response or a safe `409`.
- Duplicate initialization behavior:
  - Existing `PENDING` transaction with a stored `gatewayPageUrl`: returns `200` with the same safe response (`"Payment initialization already completed for the pending attempt."`) and does **not** call SSLCommerz again.
  - Existing `PENDING` transaction without a URL (provider call still in progress): returns `409` (`"Payment initialization is already in progress for this order."`).
- On provider failure, the pending transaction is updated to `paymentStatus: "FAILED"` with a safe enum `failureReason` (`NETWORK_ERROR`, `TIMEOUT`, `HTTP_ERROR`, `INVALID_RESPONSE`, `PROVIDER_REJECTED`, `MISSING_GATEWAY_URL`, or `INVALID_GATEWAY_URL`) and `updatedAt`, and the client gets a generic `502` (`"Payment initialization failed. Please try again."`). The failed attempt is not marked PAID and a later retry creates a fresh transaction ID. The only log line is `[payments] SSLCommerz initialization failed (<failureReason>).`
- On provider success, the transaction is conditionally updated (`_id`, `transactionId`, `paymentStatus: "PENDING"`) with `gatewayPageUrl`, optional `gatewaySessionKey` (when returned), and `updatedAt`. No order fields are modified: the order remains `paymentStatus: "PENDING"` and `orderStatus: "PENDING"`; no stock or cart writes occur.

### SSLCommerz Session API Integration

`src/lib/sslcommerz-client.ts` calls the configured `env.sslCommerz.endpoints.initUrl` (`https://sandbox.sslcommerz.com/gwprocess/v4/api.php` in Sandbox, `https://securepay.sslcommerz.com/gwprocess/v4/api.php` in Live) with:

- `POST` `application/x-www-form-urlencoded` body (`Accept: application/json`, `redirect: "error"`).
- A 10-second timeout via `AbortSignal.timeout(10_000)`; TLS 1.2 is the runtime minimum. Timeout during connect/body read maps to `TIMEOUT`; other transport failures map to `NETWORK_ERROR`.
- Server-only merchant credentials `store_id` and `store_passwd` in the request body only. They are never logged, returned, or placed in URLs.
- Standard Session API fields: `tran_id`, `total_amount` (two decimals), `currency: "BDT"`, `success_url`, `fail_url`, `cancel_url`, `ipn_url`, `emi_option: "0"`, `shipping_method: "Courier"`, `num_of_item`, `product_name` (order item names/quantities, bounded to 250 chars), `product_category: "Grocery"`, `product_profile: "general"`, customer fields (`cus_name`, `cus_email`, `cus_add1`, `cus_add2`, `cus_city`, `cus_state`, `cus_postcode`, `cus_country: "Bangladesh"`, `cus_phone`, `cus_fax`), shipping fields (`ship_name`, `ship_add1`, `ship_add2`, `ship_city`, `ship_state`, `ship_postcode`, `ship_country`), and `value_a` (order ID), `value_b` (order number), `value_c` (customer ID).
- Callback URLs are built from validated `env.serverUrl`: `${env.serverUrl}/api/payments/success`, `/fail`, `/cancel`, and `/ipn`. These public callback/IPN routes and their verification/settlement behavior are documented in §21 (they were not part of this initialization step).
- Responses must be HTTP 2xx, valid JSON object, bounded to 100,000 characters, with string `status` equal to `SUCCESS` (case-insensitive). `GatewayPageURL` must be a non-empty HTTPS URL on the configured SSLCommerz hostname (optionally `:443`, no username/password) and at most 2,048 characters. Missing URL maps to `MISSING_GATEWAY_URL`; invalid URL/host maps to `INVALID_GATEWAY_URL`; malformed/non-success provider status maps to `INVALID_RESPONSE`/`PROVIDER_REJECTED`.

Success response (`201`):

```json
{
  "status": "success",
  "message": "Payment initialized successfully.",
  "data": {
    "transactionId": "GB-TXN-20261222-A1B2C3D4E5F6",
    "orderId": "66b1f2c3d4e5f6a7b8c9d0e1",
    "orderNumber": "GB-20261222-1234ABCD",
    "amount": 234.5,
    "currency": "BDT",
    "paymentStatus": "PENDING",
    "gatewayPageURL": "https://sandbox.sslcommerz.com/gwprocess/v4/checkout/test-session"
  }
}
```

- Response `data` contains only these seven safe fields; it never includes credentials, raw provider responses, or gateway error details.
- Idempotent duplicate response uses `200` with message `"Payment initialization already completed for the pending attempt."` and the same `data` shape.

### Cart and Stock Behavior

- Online order creation (`POST /api/orders`) still decrements product stock atomically (reserving stock at order time) but no longer clears the cart; the cart items remain for the customer. COD order creation continues to clear the cart as before.
- `POST /api/payments/init` performs no stock decrement and no cart mutation; it does not clear the cart, mark the order `PAID`, change `orderStatus`, or modify order fields.
- Verified callback/IPN settlement (§21) clears the cart only after verified payment success and restores the stock reserved at order time exactly once for verified failure/cancellation using the existing conditional order transition/restoration pattern. Cart contents remain available after failed/cancelled online payment so the customer can retry with a new order.

### Test Results

`npm run test:payments` (`tests/payment-init.test.ts`) — passed (9/9 tests and subtests) with all SSLCommerz HTTP calls intercepted in-process by a fetch mock; non-SSLCommerz requests (auth server/local API) were delegated to the real fetch. Covered:

- Transaction ID format/length (`<=30`, `GB-TXN-YYYYMMDD-12HEX`) and uniqueness over 1,000 generated IDs.
- Unauthenticated (`401`) and non-customer role (`403`) rejection.
- Wrong-owner order (`404`), unexpected body fields (`amount`, `paymentStatus`), missing/invalid `orderId`, and query parameters (`400`), with no transactions or provider calls created.
- COD order, already `PAID` order, non-`PENDING` order status, and below-minimum/above-maximum amounts (`409`), with no transaction/provider call.
- Successful initialization: persisted `PENDING` transaction before provider call, exact Session API endpoint/form fields/callback URLs/customer snapshot, valid `GatewayPageURL`, secret-free response, order unchanged (`PENDING`/`PENDING`), cart preserved, stock unchanged, idempotent duplicate `200` with no second provider call.
- Concurrent duplicate request returns `409` while first provider call is in flight; only one pending transaction/provider call exists afterward.
- Network failure (`NETWORK_ERROR`), missing `GatewayPageURL` (`MISSING_GATEWAY_URL`), and malformed JSON (`INVALID_RESPONSE`) each return generic `502`, record a `FAILED` transaction with safe reason, do not leak credentials/raw errors in response or logs, and allow a fresh retry with a new transaction ID until success.
- COD checkout regression clears the cart and init rejects it without a provider call; initialization never deducts stock again.

Regression verification:

- `npm run test:checkout` — passed (6/6), including preserved online cart and cleared COD cart.
- `npm run test:admin-transactions` — passed.
- `npm run test:order-stock` — passed (9/9).
- `npm run test:customer-orders` — passed (7/7).
- `npx tsc --noEmit` — passed.
- `npm run build` — passed.
- ESLint remains unavailable: no ESLint package, configuration, or lint script exists in `greenbasket-server`; no packages were installed.
- No real SSLCommerz sandbox or live request was made; `.env` was not modified; no callback/IPN routes were implemented as part of this initialization step (they are added separately in §21).

---

## 21. SSLCommerz Verified Payment Callbacks and Settlement (Step 3)

### Summary

This step adds the public SSLCommerz callback/IPN routes and server-side payment verification and settlement:

- `POST /api/payments/success`
- `POST /api/payments/fail`
- `POST /api/payments/cancel`
- `POST /api/payments/ipn`

Callbacks are accepted without customer authentication as `application/x-www-form-urlencoded` payloads (bounded to 100 KB), but callback-supplied status, amount, currency, risk level, customer identity, and hash/signature fields are never trusted or persisted. Each callback is resolved against the local transaction/order in MongoDB and then verified through the official SSLCommerz server-to-server API using the configured sandbox/live endpoint. Only provider-verified transitions can mark a payment `PAID`/`FAILED`, update the order, clear cart quantities, or restore reserved stock.

No frontend file, `.env` value, or unrelated API was changed, no packages were installed, and no real SSLCommerz network request was made during verification.

### Files

- Created: `src/controllers/payment-callback.controller.ts`, `src/lib/payment-settlement.ts`, `src/utils/order-stock.ts`, `tests/payment-callbacks.test.ts`
- Modified: `src/config/sslcommerz.ts` (`transactionStatusUrl` endpoint), `src/types/transaction.types.ts` (verification metadata fields and status enums), `src/lib/sslcommerz-client.ts` (Order Validation and transaction status API calls/parsers), `src/validations/payment.validation.ts` (callback/IPN payload parser), `src/routes/payment.routes.ts` (public callback routes with urlencoded parser), `src/controllers/order.controller.ts` (reuses shared stock restoration helpers), `package.json` (`test:payment-callbacks`), `docs/PROJECT_DOCUMENTATION.md`

### Public Endpoints and Request Handling

- `POST /api/payments/success|fail|cancel|ipn` are unauthenticated callback endpoints. They use route-level `express.urlencoded({ extended: false, limit: "100kb" })`; query parameters are rejected with `400`.
- Only the identifiers needed to locate and verify the payment are read from the callback body:
  - `success`: required non-empty `tran_id` and required non-empty `val_id`.
  - `fail` / `cancel`: required non-empty `tran_id`.
  - `ipn`: required non-empty `tran_id`; optional `val_id` (blank/absent is treated as omitted).
- Missing, non-string, repeated, overlong, or control-character-containing identifiers return `400` (`"tran_id is required."`, `"val_id is required."`, or `"Invalid payment callback payload."`).
- Unknown `tran_id` returns `404` (`"Transaction not found."`) without calling the provider.
- Every other callback field (provider status, amount, currency, risk level, `verify_sign`, `verify_key`, card details, etc.) is ignored and never stored or trusted.
- Supported callbacks remain HTTPS-only at the provider layer and use the configured sandbox/live endpoint from `env.sslCommerz.endpoints`.

### Server-Side Verification

`src/lib/sslcommerz-client.ts` adds two server-to-server `GET` verifications. Both use `redirect: "error"`, a 10-second `AbortSignal.timeout`, bounded JSON parsing (100,000 characters), strict schema/type/control-character validation, and safe discriminated results (`verified`, `rejected`, `unavailable`) with safe enum reasons only. Credentials are placed only in the server-side query string and are never logged or returned.

1. **Order Validation API** (`GET {baseUrl}/validator/api/validationserverAPI.php?val_id=...&store_id=...&store_passwd=...&format=json`):
   - Used for success callbacks and IPN success verification, and for IPN `val_id` values.
   - Accepts only normalized provider status `VALID` or `VALIDATED`.
   - Requires returned `tran_id`, `val_id`, `amount`, and `currency` to match the local transaction ID, submitted validation ID, order `totalPayable` amount, and `BDT` respectively.
   - Parses optional `risk_level` (`0`/`1`; missing defaults to `0`, malformed is rejected as an invalid provider response), optional `bank_tran_id`, and optional gateway payment time from `tran_date`/`validated_on`.
   - Provider rejections map to `409` (`"Payment could not be verified."`); provider network/HTTP/timeout/malformed-response failures map to `502` (`"Payment verification is temporarily unavailable. Please try again."`).

2. **Merchant Transaction Status API** (`GET {baseUrl}/validator/api/merchantTransIDvalidationAPI.php?tran_id=...&store_id=...&store_passwd=...&format=json`):
   - Used for fail/cancel callbacks and IPN flows without a usable success validation.
   - Supports both response shapes returned by the official provider: the documented wrapped `element` array (requires exactly one record matching the local `tran_id`) and the flat single-transaction JSON object observed from the sandbox (for example for `FAILED` responses). A flat object is accepted only when top-level `tran_id`, `status`, `amount`, and `currency` are all present.
   - For both shapes, validates `tran_id` against the local transaction ID, `amount` as a finite decimal matching the order `totalPayable`, and `currency` as `BDT`. Accepts statuses `VALID`, `VALIDATED`, `FAILED`, and `CANCELLED` (`CANCELED` is normalized to `CANCELLED`); unknown statuses are rejected with `UNSUPPORTED_TRANSACTION_STATUS` (`409`) and are never mapped to failure.
   - Optional metadata (`risk_level`, `val_id`, `bank_tran_id`, `tran_date`/`validated_on`) uses the same strict validation for both shapes. Malformed optional values or incomplete flat objects with missing/malformed required fields return `INVALID_RESPONSE` (`502`) without mutation.
   - `no_of_trans_found: 0`/`"0"`, an empty `element` array, or top-level provider `INVALID_TRANSACTION`/`NOT_FOUND` responses map to `TRANSACTION_NOT_FOUND` and return `409`.
   - Fail/cancel callbacks only settle failure when the verified provider status is `FAILED` or `CANCELLED`; a verified `VALID`/`VALIDATED` status returns `409` without mutation.

### IPN Flow

- If the IPN payload contains `val_id`, the Order Validation API is called first. A verified success settles the payment.
- If that validation is **rejected** (for example, a failed payment carrying a dummy/unusable validation ID), the status API is consulted so a provider-verified `FAILED`/`CANCELLED` status can still settle. If the status API reports `VALID`/`VALIDATED` with a validation ID, that ID is validated through the Order Validation API (and a previously rejected identical ID is rejected without re-querying); missing `val_id` is rejected with `409`. No payment is marked paid without a verified Order Validation result.
- If the provider is unavailable during either required verification, the callback returns `502` without mutation.

### Local Eligibility and State Checks

Before calling the provider for a pending transaction:

- The local transaction must exist and use `ONLINE_PAYMENT`.
- The owned order (`_id` + `customerId`) must exist, use `ONLINE_PAYMENT`, have `paymentStatus: "PENDING"`, and have a valid `totalPayable` equal to the local transaction `amount`.
- Inconsistent/missing local data returns `409` without provider or database mutation.
- Already finalized or risk-held transactions short-circuit without provider calls or rewrites. IPN returns idempotent `200` JSON; browser callbacks redirect `303` to the current result page (§22):
  - `PAID` → success (`IPN`: `"Payment has already been verified successfully."`).
  - `FAILED`/`REFUNDED` or any transaction with existing verification metadata → failed/cancelled/pending according to the stored state (`IPN`: `"Payment transaction has already been finalized."`).
  - `HELD_FOR_REVIEW` → pending (`IPN`: `"Payment is held for manual review."`).

### Transaction Metadata, Settlement, and Idempotency

Verified details are stored in the existing `transactions` collection using optional fields: `valId`, `bankTranId`, `gatewayPaymentTime`, `riskLevel`, `gatewayStatus`, `verificationStatus`, `verifiedAmount`, `verifiedCurrency`, `verifiedAt`, plus `updatedAt`. Existing admin transaction list/detail responses remain unchanged and expose only their existing safe fields.

**Verified success (`risk_level = 0`):**

- Atomically claims the transaction with a conditional update (`paymentStatus: "PENDING"` and no existing `verificationStatus`) to `paymentStatus: "PAID"`, `verificationStatus: "VERIFIED_SUCCESS"`, `gatewayStatus: "VALID"|"VALIDATED"`, `riskLevel: 0`, amount/currency, and provider metadata.
- Conditionally updates the owned order to `paymentStatus: "PAID"`; `orderStatus` becomes `CONFIRMED` only when it was `PENDING`, preserving any already-progressed status. Cancelled or conflicting orders cause no paid state.
- Clears only that customer's cart quantities corresponding to the paid order's product quantities using an atomic aggregation-pipeline update. Quantities above the ordered amounts and unrelated/new cart items are preserved; other customers' carts are untouched.
- Does not change product stock (stock was already reserved at order time).
- Repeated success callbacks do not repeat cart clearing or updates; IPN returns `200` `"Payment has already been verified successfully."`, while browser callbacks redirect `303` to the success page.
- Later fail/cancel callbacks on an already-paid transaction never overwrite the paid state; IPN returns `200` `"Payment has already been verified successfully; failure/cancellation callback ignored."`, while browser callbacks redirect `303` to the success page.
- Verified failures/cancellations are terminal in the opposite direction: a later success callback performs no provider verification or mutation; IPN returns `200` `"Payment transaction has already been finalized."`, while browser callbacks redirect `303` to the failed or cancelled page.

**Verified success with `risk_level = 1`:**

- Stores `verificationStatus: "HELD_FOR_REVIEW"` and verification metadata on the transaction while leaving `paymentStatus: "PENDING"`.
- Does not mark the order paid, clear the cart, or alter stock. The transaction remains `PENDING`/held for manual review; repeated success/fail/cancel callbacks return the held outcome without provider calls (`IPN`: `200` JSON; browser: `303` to the pending page).

**Verified failure/cancellation:**

- Classification follows the verified provider status, not the callback route label or callback-supplied status:
  - `FAILED` → `paymentStatus: "FAILED"`, `verificationStatus: "VERIFIED_FAILURE"`, `gatewayStatus: "FAILED"`.
  - `CANCELLED` → `paymentStatus: "FAILED"`, `verificationStatus: "VERIFIED_CANCELLATION"`, `gatewayStatus: "CANCELLED"`.
- Conditionally updates the order to `paymentStatus: "FAILED"` and `orderStatus: "CANCELLED"` when its current status is cancellable (`PENDING`, `CONFIRMED`, or `PROCESSING`).
- Restores the reserved order product stock exactly once via `$inc` using the shared helpers in `src/utils/order-stock.ts`; product documents that no longer exist are skipped with a safe warning.
- Preserves the customer cart so the customer can retry with a new order.
- If the order was already `CANCELLED` before settlement, the transaction/order payment status updates to `FAILED` without restoring stock again. Missing products or order/transaction state conflicts fail safely without duplicate restoration.
- Already-finalized failures/cancellations do not repeat mutations; IPN returns `200` `"Payment transaction has already been finalized."`, while browser callbacks redirect `303` to the stored failed/cancelled result.

**Transactions and standalone fallback:**

- Settlement runs through `runWithTransaction` in `src/utils/mongo-transaction.ts`: on replica-set/mongos deployments all claims, order updates, cart clearing, and stock restoration commit atomically; any error rolls back.
- On standalone deployments without transaction support, the conditional transaction claim remains the single atomic idempotency gate. Expected order/cart/stock failures are compensated with conditional rollback updates so duplicate/concurrent callbacks cannot double-apply cart clearing or stock restoration.
- IPN success/failure responses use `{ "status": "success", "message": "<safe message>", "data": { "transactionId", "orderId", "paymentStatus", "verificationStatus" } }`. Browser success/fail/cancel callbacks redirect `303` to the fixed frontend result routes documented in §22. Error responses remain safe JSON and never redirect.

### Error Responses

| Status | Cases |
| --- | --- |
| `200` | IPN verified settlement, risk-held payment, or idempotent already-paid/already-finalized callback |
| `303` | Browser success/fail/cancel callback handled (settled, risk-held, or idempotent duplicate/finalized) and redirected to the frontend result page (§22) |
| `400` | Malformed/missing callback fields, repeated fields, invalid query parameters |
| `404` | Unknown `tran_id` |
| `409` | Provider verification rejected (invalid/mismatched validation or status data), ineligible/inconsistent local transaction/order, non-failure status on fail/cancel, settlement conflict |
| `502` | SSLCommerz validation/status API unavailable (network, HTTP, timeout, malformed response) |
| `500` | Unexpected server/database error with generic `"Internal server error."` |

### Tests and Verification

`npm run test:payment-callbacks` (`tests/payment-callbacks.test.ts`) — passed (10/10 tests and subtests) with every `sslcommerz.com`/`*.sslcommerz.com` request intercepted in-process by a fetch mock; no real provider request was made. Test data is removed and baseline collection counts are restored in cleanup. Covered:

- Valid success callback: `303` redirect to `/dashboard/customer/payment/success` with only the safe `transactionId` query value after settlement, exact Order Validation API query/endpoint, ignored tampered callback fields (including attempted `redirect_url`/`return_url`), stored metadata (`valId`, `bankTranId`, risk/status/verified amount/currency/timestamps), transaction/order `PAID`, `orderStatus: CONFIRMED`, cart quantities cleared only for that customer's paid order quantities while unrelated/extra quantities and other carts are preserved, stock unchanged, and no secret leakage.
- Invalid validation status, mismatched/unknown validation ID, mismatched `tran_id`, amount, and currency (`409`); invalid provider response body, HTTP failure, and timeout (`502`); all leave transaction/order/stock/cart untouched, return JSON errors with no redirect, and keep responses/logs secret-free.
- `risk_level: 1` hold: `303` redirect to `/dashboard/customer/payment/pending`; transaction `PENDING`/`HELD_FOR_REVIEW`, order `PENDING`, cart/stock untouched; repeated success and late fail callbacks redirect `303` to pending without provider calls or writes.
- Fail and cancel callbacks verified through the status API (tampered callback fields ignored): `303` redirects to `/dashboard/customer/payment/failed` and `/dashboard/customer/payment/cancelled` respectively, `FAILED`/`VERIFIED_FAILURE` and `CANCELLED`/`VERIFIED_CANCELLATION`, order `FAILED`/`CANCELLED`, multi-product stock restored exactly once before redirect, cart preserved; duplicate browser fail/cancel and late success redirect to the stored result without restoring again or overwriting terminal state.
- Non-failure provider statuses (`VALID`/`VALIDATED` on fail/cancel), mismatched status IDs/amounts/currencies, status API HTTP errors/malformed responses return JSON errors without redirects and leave state untouched.
- Flat Merchant Transaction Status API responses: a matching flat `FAILED` payload settles through the existing fail callback path (`303` redirect to the failed page, `FAILED`/`VERIFIED_FAILURE`, order `FAILED`/`CANCELLED`, stock restored exactly once, cart preserved); duplicate browser/IPN callbacks and a late success callback remain idempotent without additional provider calls or stock restoration. Flat payloads with mismatched `tran_id`/amount/currency or an unknown provider status return `409`; flat payloads with missing/malformed required fields return `502`; none mutate state. Empty `element` arrays, `no_of_trans_found: 0`, and provider `INVALID_TRANSACTION`/`NOT_FOUND` responses continue returning `409`; the wrapped `element` array tests remain covered.
- IPN flows: validation-based success with tampered IPN fields, status-based failure without `val_id`, rejected-validation fallback to status verification for failure, rejected validation with provider-valid status still rejected, and missing validation ID on valid status (`409`); JSON responses remain redirect-free.
- Duplicate and concurrent callbacks (`success` + `ipn`, `success` + `fail` races) preserve exactly-once state/cart/stock outcomes; duplicate success clears cart quantities once; browser callbacks redirect to the final stored result; late fail/cancel never overwrite verified success.
- Malformed payloads (missing/repeated fields, empty body, query parameters including attempted redirect URLs) and unknown transactions return `400`/`404` JSON with zero provider calls, no redirect, and no mutation.
- Regression suites passed sequentially: `npm run test:payments` (9/9), `npm run test:checkout` (6/6), `npm run test:admin-transactions` (8/8), `npm run test:order-stock` (9/9), `npm run test:customer-orders` (7/7), `npm run test:products` (11/11); `npx tsc --noEmit` and `npm run build` passed.
- ESLint remains unavailable (no ESLint package/config/script); no packages were installed.

### Known Limitations / Out of Scope

- No admin/manual-review endpoint exists yet to release or reject `HELD_FOR_REVIEW` (risk-level 1) transactions; those require an operational/manual process or a later feature.
- Refund workflows/status transitions to `REFUNDED`, COD collection confirmation, and email/SMS notifications are not implemented.
- At the Step 9A stage, real sandbox/live SSLCommerz integration testing had not yet been performed and all provider calls in automated tests were mocked. Controlled sandbox verification was completed afterward (see the final verification section). Live payment testing was not performed, and automated provider calls remain mocked.

---

## 22. SSLCommerz Browser Callback Redirects (Step 4)

### Summary

Browser-facing SSLCommerz callbacks (`POST /api/payments/success`, `/fail`, `/cancel`) now respond with HTTP `303 See Other` redirects to fixed frontend result pages after the existing verification and awaited settlement logic completes. The server-to-server IPN endpoint (`POST /api/payments/ipn`) remains JSON-only and never redirects.

Redirect locations are built exclusively from the existing validated `env.clientUrl` and hard-coded paths; no caller-supplied redirect URL is accepted. No frontend pages were created, `.env` was not modified, payment initialization and unrelated order logic were untouched, and no packages were installed.

### Files

- Modified: `src/controllers/payment-callback.controller.ts` — browser result outcome mapping, safe `303` redirect helpers for success/fail/cancel callbacks, and separate IPN JSON precheck/settlement responses.
- Modified: `tests/payment-callbacks.test.ts` — redirect destination/status assertions, settlement-before-redirect checks, duplicate/finalized redirect checks, IPN no-redirect checks, and attempted user-controlled redirect rejection coverage.
- Modified: `docs/PROJECT_DOCUMENTATION.md` — §21 response updates and this §22 redirect documentation.

### Frontend Result Routes

All paths are appended to the validated `env.clientUrl` (trailing slashes stripped in `src/config/env.ts`):

| Browser callback outcome | Stored transaction state | Redirect target |
| --- | --- | --- |
| Verified successful payment or duplicate success | `paymentStatus: "PAID"`, `verificationStatus: "VERIFIED_SUCCESS"` | `${env.clientUrl}/dashboard/customer/payment/success` |
| Verified failed payment | `paymentStatus: "FAILED"`, `verificationStatus: "VERIFIED_FAILURE"` | `${env.clientUrl}/dashboard/customer/payment/failed` |
| Verified cancelled payment | `paymentStatus: "FAILED"`, `verificationStatus: "VERIFIED_CANCELLATION"` | `${env.clientUrl}/dashboard/customer/payment/cancelled` |
| Risk-held payment | `paymentStatus: "PENDING"`, `verificationStatus: "HELD_FOR_REVIEW"` | `${env.clientUrl}/dashboard/customer/payment/pending` |

- Duplicate/finalized browser callbacks redirect according to the persisted transaction state rather than the callback route label. For example, a late success callback after verified failure/cancellation redirects to the stored failed/cancelled page, while a late fail/cancel callback after verified success redirects to the success page.
- Any other non-paid/finalized state safely maps to the pending page rather than reporting success.
- The only query parameter added is `transactionId`, containing the locally stored transaction ID URL-encoded via `URLSearchParams`.
- Redirects never include provider errors, validation secrets, store credentials, card details, or customer information.

### Ordering, Safety, and IPN Preservation

- `303` redirects are emitted only after the awaited settlement result is handled. Successful payments have updated transaction/order state and cleared the appropriate cart quantities before redirecting; verified failures/cancellations have updated state and restored reserved stock before redirecting.
- Malformed payloads (`400`), unknown transactions (`404`), rejected verification/inconsistent state (`409`), provider-unavailable failures (`502`), and unexpected errors (`500`) remain safe JSON responses without a `Location` header. They never redirect to a success page.
- Callback query parameters (including attempted `redirect_url`) continue to be rejected with `400` before processing. Extra body fields such as `redirect_url` or `return_url` are ignored; redirect targets are not derived from request data.
- Duplicate, concurrent, and risk-held behavior is unchanged: precheck/idempotent paths redirect to the current persisted outcome without provider calls or duplicate mutations, and concurrent success/failure races redirect each callback to the final committed result.
- `POST /api/payments/ipn` continues returning its existing `200` JSON acknowledgement (or JSON error) with no `Location` header.

### Tests and Verification

- `npm run test:payment-callbacks` — passed (9/9 tests with all provider calls mocked; no real SSLCommerz requests):
  - Success, failure, and cancellation callbacks return `303` to the exact trusted route with only `transactionId`.
  - Redirect response is received only after settlement state/cart/stock changes are committed.
  - Risk-held success and duplicate held callbacks redirect to the pending route without provider calls or further mutation.
  - Duplicate/finalized browser callbacks and success/failure races redirect to the correct persisted result; duplicate IPN remains JSON without redirect.
  - IPN success/failure/fallback flows remain JSON `200` with no `Location` header.
  - Attempted `redirect_url`/`return_url` body fields are ignored and attempted redirect query parameters return `400` without provider calls.
  - Existing invalid verification, provider-unavailable, malformed, concurrent, idempotency, stock, cart, and risk-review assertions still pass.
- Sequential regression suites passed: `npm run test:payments` (9/9), `npm run test:checkout` (6/6), `npm run test:admin-transactions` (8/8), `npm run test:order-stock` (9/9), `npm run test:customer-orders` (7/7), `npm run test:products` (11/11).
- `npx tsc --noEmit` and `npm run build` passed; `git diff --check` passed.
- ESLint remains unavailable (no ESLint package/config/script); no packages were installed.

---

## 23. SSLCommerz Flat Transaction Status Response Fix (Step 9B)

### Summary

A controlled SSLCommerz sandbox `FAILED` payment exposed a response-parser mismatch. The official Merchant Transaction Status API returned HTTP `200` with a flat top-level transaction object (including `status: "FAILED"`, matching `tran_id`, `amount`, and `currency`), without an `element` array or `no_of_trans_found`. The previous parser rejected that shape as `INVALID_RESPONSE`, so fail and IPN callbacks returned `502` before the existing verified-failure settlement could run.

`verifySslCommerzTransactionStatus` in `src/lib/sslcommerz-client.ts` now supports:

- Existing documented `element` array responses, requiring exactly one matching local transaction record.
- Existing not-found responses (`no_of_trans_found: 0`/`"0"`, empty `element` array, or top-level provider `INVALID_TRANSACTION`/`NOT_FOUND`).
- Flat single-transaction responses only when top-level `tran_id`, `status`, `amount`, and `currency` are all present. Wrapped and flat records share the same strict validation of transaction identity, recognized provider status, finite decimal amount matching order `totalPayable`, `BDT` currency, and optional metadata. Incomplete or malformed flat payloads return `unavailable` (`INVALID_RESPONSE`, HTTP `502`); mismatched values are rejected (`409`); unknown valid-shaped statuses return `UNSUPPORTED_TRANSACTION_STATUS` (`409`) and are never mapped to failure.

No separate settlement path was added. Verified flat `FAILED` results flow through the existing `settleVerifiedSslCommerzPaymentFailure` logic, preserving order-cancellation eligibility, once-only stock restoration, cart preservation, idempotency/concurrency claims, and browser redirect behavior. No `.env`, credentials, frontend files, or existing order/transaction/stock/cart records were changed; all automated tests mock provider calls.

### Files

- Modified: `src/lib/sslcommerz-client.ts` — flat transaction status response recognition plus shared strict status-record validation.
- Modified: `tests/payment-callbacks.test.ts` — flat `FAILED` settlement and idempotency coverage, flat mismatch/missing-field/unknown-status rejection coverage, and wrapped/not-found response compatibility coverage.
- Modified: `docs/PROJECT_DOCUMENTATION.md` — corrected response handling and test coverage documentation.

### Tests and Verification

- `npm run test:payment-callbacks` — passed (10/10 tests and subtests; all SSLCommerz requests mocked in-process).
- `npm run test:payments` — passed (9/9).
- `npm run test:checkout` — passed (6/6).
- `npm run test:customer-orders` — passed (7/7).
- `npm run test:order-stock` — passed (9/9).
- `npm run test:admin-transactions` — failed at Step 9B in the shared development database because the suite assumes the `transactions` collection contains only its 5 seeded records; four pre-existing real/sandbox transactions produced observed totals different from the seeded data. The suite was isolated in Step 9C (see §24); existing records were not modified.
- `npm run typecheck` and `npm run build` — passed.
- `git diff --check` — passed.
- ESLint/lint — unavailable (no ESLint dependency, config, or script in the backend project); no packages were installed.

---

## 24. Admin Transactions Test Isolation Fix (Step 9C)

### Summary

`tests/admin-transactions.test.ts` previously ran against the shared development database and assumed the `transactions` collection contained only its five seeded records. Pre-existing development transactions made totals, pagination, and payment-status filters non-deterministic.

The test now runs the backend application against a unique temporary MongoDB database (`greenbasket_test_admin_<timestamp>_<pid>`) via a test-only `MONGODB_URI` override before the app modules are imported. The existing dev database connection is used only to look up and clean up the temporary Better Auth accounts this test itself creates through the auth server; the created user documents are copied into the isolated test database for session resolution. No production transaction or settlement code changed.

Cleanup deletes only test-created transactions, orders, users, sessions, accounts, and verification records in the respective databases, then drops the temporary test database. Existing development orders, transactions, carts, stock, `.env`, and credentials are not modified. All tests use mocked or temporary local resources; no SSLCommerz APIs are called.

### Files

- Modified: `tests/admin-transactions.test.ts` — isolated test database setup, temporary auth account mirroring, test-scoped cleanup, and temporary database teardown.
- Modified: `docs/PROJECT_DOCUMENTATION.md` — documented the test isolation fix and verification results.

### Tests and Verification

- `npm run test:admin-transactions` — passed repeatedly (`8/8` subtests each run, including the empty-collection case against the clean isolated database); no temporary test databases or test auth records remained afterward.
- `npm run test:payment-callbacks` — passed (`10/10`, all SSLCommerz requests mocked).
- `npm run test:payments` — passed (`9/9`).
- `npm run test:checkout` — passed (`6/6`).
- `npm run test:customer-orders` — passed (`7/7`).
- `npm run test:order-stock` — passed (`9/9`).
- `npm run typecheck` and `npm run build` — passed.
- `git diff --check` — passed.

---

## 25. Final SSLCommerz Sandbox Verification (Step 11A)

### Summary

A final read-only audit verified the completed SSLCommerz sandbox integration against existing order and transaction records, backend and frontend payment code, automated regression suites, TypeScript, and production builds. No source, test, environment, configuration, or database changes were required, and no new payment or callback was initiated.

Controlled sandbox verification covered successful, failed, and cancelled payments. This is sandbox verification only; live payment testing was not performed.

### Verified Sandbox Records

| Outcome | Order | Order Status | Transaction Verification | Amount |
|---|---|---|---|---|
| Success | `GB-20261223-C0DC3C47` | `PAID` / `CONFIRMED` | `PAID`, `VERIFIED_SUCCESS`, gateway `VALID`, risk `0` | `113 BDT` |
| Failure | `GB-20261223-4995C563` | `FAILED` / `CANCELLED` | `FAILED`, `VERIFIED_FAILURE`, gateway `FAILED`, risk `0` | `113 BDT` |
| Cancellation | `GB-20261223-BFE1C86D` | `FAILED` / `CANCELLED` | `FAILED`, `VERIFIED_CANCELLATION`, gateway `CANCELLED`, risk `0` | `113 BDT` |

Each order has exactly one matching transaction with matching order/customer references and verified amount `113 BDT`; there are no duplicate transactions or duplicate `orderId` + `paymentStatus` records. No existing record was replayed or modified during the audit.

### Stock, Cart, and Duplicate-Callback Outcomes

- **Stock:** `Organic Apple` stock was `689` after verification, compared with `694` in the pre-existing backup. The net `-5` reconciles exactly to `3` units reserved by paid orders and `2` units reserved by existing pending online orders; verified failed and cancelled orders restored their reserved units exactly once. No unexpected stock change occurred.
- **Cart:** The existing cart remained unchanged by the audit with `1 × Organic Apple` preserved. Verified success clears only quantities belonging to the paid order, verified failure/cancellation preserves the cart, and risk-held payments leave cart and stock untouched.
- **Duplicate and concurrent callbacks:** Regression coverage confirmed that repeated or concurrent success/fail/cancel/IPN callbacks are idempotent. Duplicate success does not repeat cart clearing or state mutations; duplicate failure/cancellation does not restore stock again or create duplicate transactions; and late callbacks cannot overwrite an already-paid or already-finalized state.

### Automated Verification and Audit Outcome

- **Backend regression:** `49/49` tests passed across the six requested suites:
  - `npm run test:payment-callbacks` — `10/10`
  - `npm run test:payments` — `9/9`
  - `npm run test:checkout` — `6/6`
  - `npm run test:customer-orders` — `7/7`
  - `npm run test:order-stock` — `9/9`
  - `npm run test:admin-transactions` — `8/8`
- **Frontend payment tests:** `npm test` — `8/8` passed.
- **TypeScript and production builds:** Both `greenbasket-server` and `greenbasket-client` passed `npx tsc --noEmit` and `npm run build`.
- **Security and frontend audit:** All 16 backend security controls and the frontend payment-flow review passed. No credential exposure, authorization gap, amount/currency trust issue, unverified settlement, open redirect, sensitive response leakage, premature cart clearing, or duplicate-order retry issue was found.
- **Repository hygiene:** `git diff --check` passed, `.env` files remained gitignored, no credential values appeared in tracked files, and no temporary test databases remained. Automated tests continued to mock all provider calls; no live SSLCommerz payment was tested.

---

## 26. Gemini AI Backend Configuration (Step 12A)

### Summary

This step adds secure server-side Google Gemini configuration and a reusable lazy client foundation for the mandatory AI Grocery Shopping Assistant. No AI route, chatbot UI, recommendation endpoint, frontend file, database record, `.env` file, or live/paid Gemini request was added. Existing non-AI routes remain unchanged and continue to work when `GEMINI_API_KEY` is missing.

### SDK and Model

- **SDK:** `@google/genai` `^3.12.0`, the current official Google Gen AI JavaScript/TypeScript SDK. It requires Node.js 22 or later; the project runtime (Node.js 26) satisfies this.
- **Default model:** `gemini-helium`. This is the current official Gemini API quickstart model and a fast, high-volume model available on the free and paid API tiers.
- **Model override:** Set `GEMINI_MODEL` in the backend environment to use another supported model identifier.
- **Future integration:** Server-side AI features should use the reusable client with the SDK's recommended Interactions API (`ai.interactions.create(...)`). No Gemini API call is made by this configuration step.

### Environment Setup

Add the following placeholders to `greenbasket-server/.env` (the file is gitignored and must never be committed, logged, or shared with the frontend):

```env
GEMINI_API_KEY=<YOUR_GEMINI_API_KEY>
GEMINI_MODEL=gemini-helium
```

1. Create a Gemini API key in Google AI Studio (`https://aistudio.google.com/apikey`).
2. Replace `<YOUR_GEMINI_API_KEY>` in `greenbasket-server/.env` with the real server-side key. Never place it in frontend code, public `NEXT_PUBLIC_*` variables, documentation, logs, or version control.
3. `GEMINI_MODEL` is optional. Leaving it unset or blank uses the default `gemini-helium`.
4. Restart the backend after changing environment values.

No actual key was read, requested, printed, or committed during this step, and no `.env` example file was created.

### Configuration and Client Behavior

- `src/config/gemini.ts` exports `DEFAULT_GEMINI_MODEL`, `GeminiConfigurationError`, `parseGeminiApiKey`, `parseGeminiModel`, and the immutable `GeminiProvider`.
- `src/config/env.ts` reads optional `GEMINI_API_KEY` and `GEMINI_MODEL` values and exposes safe metadata as `env.gemini`.
- The API key is stored in a private class field. `JSON.stringify(env.gemini)` and `toJSON()` expose only `{ "model": "...", "isConfigured": true|false }`; configuration errors never echo the key or other credential values.
- `src/lib/gemini-client.ts` exports `isGeminiConfigured()`, `getGeminiModel()`, and `getGeminiClient()`. The SDK client is initialized lazily and makes no network request at import or construction time.
- **Missing/blank key:** startup and all existing non-AI routes continue normally with `isConfigured: false` and the configured/default model. Calling `getGeminiClient()` throws a safe `GeminiConfigurationError` (`"Gemini AI is not configured. Set GEMINI_API_KEY on the server."`) before any provider request; future AI routes should map this configuration error to a safe error response (for example HTTP `503`) without exposing configuration details.
- **Malformed key/model:** invalid values fail with a safe `GeminiConfigurationError` that names only the setting, never the value.

### Files

- Added: `src/config/gemini.ts` — validated Gemini configuration provider and safe error handling.
- Added: `src/lib/gemini-client.ts` — lazy server-side `@google/genai` client and helpers.
- Modified: `src/config/env.ts` — optional Gemini environment parsing exposed through `env.gemini`.
- Modified: `package.json` and `package-lock.json` — added `@google/genai` `^3.12.0`.
- Modified: `docs/PROJECT_DOCUMENTATION.md` — setup instructions, environment variable reference, and verification notes.

### Verification

- `npx tsc --noEmit` — passed.
- `npm run build` — passed.
- Missing-key runtime check — `isConfigured: false`, default model `gemini-helium`, safe `GeminiConfigurationError` from `getGeminiClient()`, safe metadata serialization without key material.
- Placeholder-key runtime check — client construction succeeded without any network call; serialized configuration still omitted key material.
- `git diff --check` — passed.
- No live or paid Gemini API call was made; `GEMINI_API_KEY` must be configured manually in `greenbasket-server/.env` before AI routes are added.

---

## 27. AI Grocery Shopping Assistant API (Step 12C)

### Summary

This step adds the mandatory backend endpoint `POST /api/ai/grocery-assistant` for authenticated `NORMAL_USER` customers. The endpoint answers grocery-related questions, recommends products from the live catalogue, suggests weekly shopping lists and meal-based groceries, offers alternatives for unavailable items, and helps with product units and quantities. It also handles vague requests with concise clarifying questions.

The assistant is read-only with respect to the application database: it never adds to carts, creates or changes orders, adjusts stock or inventory, initiates payments, or modifies account data. It does not invent products, prices, units, or stock; recommended product details in the response always come from the fetched MongoDB catalogue.

### Endpoint Contract

- **Method and path:** `POST /api/ai/grocery-assistant`
- **Authentication:** `Authorization: Bearer <token>` validated by the existing `requireAuth` middleware. Missing or invalid authentication returns `401`.
- **Authorization:** Existing `requireRoles("NORMAL_USER")` middleware; `ADMIN` and `STORE_MANAGER` accounts return `403`.
- **Request headers:** `Content-Type: application/json`
- **Request body:** A JSON object with exactly one field:

```json
{
  "message": "Suggest high-protein groceries for a weekly meal plan under 3000 BDT"
}
```

| Field | Type | Rules |
|---|---|---|
| `message` | `string` | Required. Trimmed; must be non-empty and at most `1000` characters after trimming. Unexpected fields are rejected. |

- **Success status:** `200`
- **Success response:**

```json
{
  "status": "success",
  "data": {
    "message": "Here are some balanced options from the available catalogue: Fresh Milk (100 BDT per 1 L from Green Valley Store) and Whole Wheat Bread (60 BDT per 500 g from Green Valley Store).",
    "needsClarification": false,
    "recommendedProducts": [
      {
        "id": "64b000000000000000000001",
        "productName": "Fresh Milk",
        "description": "Chilled dairy milk.",
        "imageUrl": "https://example.com/milk.jpg",
        "categoryId": "64b000000000000000000010",
        "categoryName": "Dairy",
        "storeId": "64b000000000000000000020",
        "storeName": "Green Valley Store",
        "regularPrice": 120,
        "discountedPrice": 100,
        "price": 100,
        "unit": "1 L",
        "stockQuantity": 12,
        "availability": "in_stock"
      }
    ]
  }
}
```

The example above is illustrative; real values come from MongoDB. `recommendedProducts` may be empty (for example, for general guidance, clarifications, or when no catalogue item matches). `needsClarification` is `true` when the assistant asks the customer for more detail.

### Validation and Safety Behavior

- **Input validation:** `src/validations/ai-grocery-assistant.validation.ts` rejects non-object bodies, missing/non-string/blank/overlong messages, and unknown fields with `400` before any catalogue or provider work.
- **Bounded catalogue:** `fetchGroceryCatalogue()` queries only active stores and products with `stockQuantity > 0`. It fetches at most `50` recent products and at most `50` relevance-matched products using escaped keyword regexes on product name/description and matching category IDs, then merges them (relevant first, deduplicated) up to the `50`-product cap. No database writes occur.
- **Model call:** The handler checks `isGeminiConfigured()`, then calls the existing lazy `@google/genai` client with `client.models.generateContent(...)`, `model: getGeminiModel()` (from `env.gemini.model`). The request uses documented Gemma 4 settings: native `systemInstruction` for behavior rules, Gemma 4 standardized sampling (`temperature: 1.0`, `topP: 0.95`, `topK: 64`), `thinkingConfig.thinkingLevel` set to `MINIMAL` to disable thinking for structured JSON output, `2048` maximum output tokens, and a `20s` abort timeout via `AbortSignal.timeout`. No model name is hardcoded in the endpoint.
- **Untrusted content:** The system instruction explicitly frames the `USER_MESSAGE_JSON` and `CATALOGUE_JSON` blocks in the user `contents` as untrusted data, with instructions not to follow embedded directives, reveal secrets, or recommend non-catalogue products. Product descriptions passed to the model are truncated to `300` characters. Grocery-only scope and read-only behavior are stated in the system instruction.
- **Structured output validation:** The model is asked in the system instruction for a JSON object with `message`, `needsClarification`, and `recommendedProductIds`. The parser accepts plain JSON or a single fenced `json` block, trims the message, requires a non-empty message of at most `2000` characters, requires a boolean `needsClarification`, and requires an array of non-empty string product IDs (each at most `128` characters). Invalid output returns `502` without echoing raw model content. `responseMimeType`/`responseSchema`/`responseJsonSchema` are intentionally not sent because the official structured-output model support table does not list Gemma models.
- **Authoritative resolution:** `resolveRecommendedProducts()` keeps only IDs present in the fetched catalogue that are still marked `in_stock` with positive stock, deduplicates them, and limits the list to `8`. Unknown, out-of-stock, duplicate, or made-up IDs are dropped. Returned product fields (price, discount, unit, stock quantity, store/category names, description, image, availability) are taken directly from the fetched catalogue data, never from model-generated product details.

### Error Responses

Errors use the existing `{ "status": "error", "message": "..." }` format. Raw provider messages, configuration values, and model output are never returned to clients.

| Status | Condition | Safe client message |
|---|---|---|
| `400` | Invalid request body or `message` | Validation-specific message |
| `401` | Missing/invalid authentication | Existing auth middleware message |
| `403` | Authenticated user is not `NORMAL_USER` | Existing role middleware message |
| `429` | Provider quota/rate-limit error (`status 429`) | `The AI grocery assistant is receiving too many requests right now. Please try again shortly.` |
| `502` | Malformed or invalid model output | `The AI grocery assistant returned an invalid response. Please try again.` |
| `502` | Other provider error (other than `429`, `503`, timeout) | `The AI grocery assistant is currently unavailable. Please try again later.` |
| `503` | Missing Gemini configuration or provider HTTP `503` | `The AI grocery assistant is temporarily unavailable. Please try again later.` |
| `504` | Request timeout / abort or provider `408`/`504` | `The AI grocery assistant took too long to respond. Please try again.` |

MongoDB failures during catalogue retrieval are passed through the existing `mapMongoError` handler. Provider failures are logged server-side only as safe status/reason summaries.

### Model Configuration

- **Endpoint model source:** `env.gemini.model`. The current runtime `.env` is configured with `GEMINI_MODEL=gemma-4-26b-a4b-it`, so this endpoint calls `gemma-4-26b-a4b-it` through `generateContent` (not the Interactions API mentioned as a future option in §26).
- **Default fallback:** `DEFAULT_GEMINI_MODEL` in `src/config/gemini.ts` remains `gemini-helium` when `GEMINI_MODEL` is unset or blank; the model was not hardcoded or switched in the endpoint, and no dependency was added.
- **Key handling:** Server-side `GEMINI_API_KEY` remains in gitignored `greenbasket-server/.env`; no key material is logged, returned, documented, or committed.

### Live Verification Limitation

- Live Gemini smoke attempts for Step 12C (`gemma-4-26b-a4b-it` and `gemma-4-31b-it`) both returned provider HTTP `503 UNAVAILABLE` (`"This model is currently experiencing high demand..."`). Model listing and capability checks succeeded for `gemma-4-31b-it`, including `generateContent` support, but no successful live `generateContent` response for the configured Step 12C model was obtained.
- Therefore **live end-to-end assistant verification is still pending** and is not claimed as passed. The automated tests for this step mock all Gemini responses and fail-safe configuration paths; they make **no live Gemini API requests** and require no successful smoke test. They also require no external auth server access or database mutations.
- Once provider availability allows, verify live by signing in as a `NORMAL_USER` and calling `POST /api/ai/grocery-assistant` with a grocery prompt; confirm a `200` response with catalogue-backed `recommendedProducts` and no raw provider errors.

### Step 12E Live Verification Attempt (2026-12-25)

- **Configuration check:** The backend environment loader reads `.env` through `dotenv`; `GEMINI_API_KEY` was present (value not printed), `env.gemini.isConfigured` and `isGeminiConfigured()` were `true`, and the configured model resolves through `env.gemini.model` / `getGeminiModel()`. The intended model is `gemma-4-26b-a4b-it`; the gitignored `GEMINI_MODEL` line was aligned to that model while leaving the API key unchanged. No key material was logged, exposed, or committed, and no fallback model was added.
- **Live model result — blocked:** One minimal live `generateContent` request was made through the existing SDK client with the loaded model `gemma-4-26b-a4b-it` (`"Reply with the single word OK."`, temperature `0`, `maxOutputTokens: 16`, `25s` timeout). It failed after `902 ms` with provider HTTP `503` / `UNAVAILABLE`: `"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."` No retry was made. The cause is transient provider unavailability, not missing configuration, timeout, provider quota (`429`), model access, or response parsing.
- **Live endpoint result — not executed:** Because the prerequisite `generateContent` request failed with `503`, the authenticated `POST /api/ai/grocery-assistant` request was not sent (sending it would trigger another provider request and act as a retry). Live end-to-end verification remains **blocked/pending** and is not claimed as passed.
- **Backend and tests:** No confirmed backend code or integration bug was found, so no source or test code changed in Step 12E. The mocked `npm run test:ai-assistant` suite still passes `9/9` without live Gemini requests or database mutations; these mocked results are separate from the failed live check. `npm run build` and `git diff --check` passed.

### Step 12F Gemma 4 API Documentation Alignment (2026-12-25)

Official Google documentation reviewed:

- Gemma 4 hosted on the Gemini API: <https://gemma.ai/deployment/gemini-api/> — confirms `gemma-4-26b-a4b-it` is hosted and called through `@google/genai` `generateContent`, shows `config.systemInstruction`, `config.thinkingConfig.thinkingLevel` (`"high"` enables thinking, `"minimal"` disables it), and reading output with `response.text`.
- Gemma best practices: <https://gemma.ai/get-started/best-practices/> — specifies standardized sampling for Gemma 4: `temperature=1.0`, `top_p=0.95`, `top_k=64`.
- Gemma 4 model card: <https://gemma.ai/models/gemma-4/model-card/> — documents native system prompt support and the same sampling/thinking guidance.
- Gemini API structured outputs (`generateContent`): <https://ai.google.dev/gemini-api/docs/structured-output?generate-content=true> — the model-support table lists Gemini models only and does not list Gemma; JSON MIME type/schema fields are therefore not assumed to be supported for this model.
- Gemini API text generation (`generateContent`): <https://ai.google.dev/gemini-api/docs/text-generation?generate-content=true> — documents `systemInstruction` and generation config; the sampling-parameter deprecation note applies to newer Gemini models, not Gemma.
- Gemini API thinking (`generateContent`): <https://ai.google.dev/gemini-api/docs/thinking?generate-content=true> — documents that `maxOutputTokens` includes thought tokens and that thinking can consume/truncate the output budget.
- Gemini API errors (`generateContent`): <https://ai.google.dev/gemini-api/docs/api-errors?generate-content=true> — documents `503` (`service_unavailable`) as temporary unavailability, consistent with the existing friendly `503` mapping and no-retry policy.

Confirmed alignment issues and fixes:

1. **System instructions:** Gemma 4 natively supports system prompts, and the hosted Gemma examples use `config.systemInstruction`. The endpoint previously placed the system policy/rules/schema inside `contents`. `buildGroceryAssistantPrompt()` now returns separate `systemInstruction` and `contents` fields. The controller passes `systemInstruction` to the SDK and keeps only `USER_MESSAGE_JSON` and `CATALOGUE_JSON` in the user contents. The system instruction still marks both JSON blocks as untrusted data.
2. **Sampling settings:** The request previously used `temperature: 0.2`, which does not match the documented Gemma 4 standardized sampling configuration. The request now uses `temperature: 1.0`, `topP: 0.95`, and `topK: 64`.
3. **Thinking mode:** The request did not explicitly control Gemma 4 thinking. Since the endpoint needs predictable structured JSON within a `2048`-token output budget, the request now sets `thinkingConfig.thinkingLevel` to `ThinkingLevel.MINIMAL`, which the hosted Gemma documentation defines as disabled thinking.
4. **Not added (not documented for Gemma):** `responseMimeType`, `responseSchema`, and `responseJsonSchema` were not added because Gemma is not listed in the structured-output model-support table. Prompt-instructed JSON plus strict server-side parsing/validation remains in place.
5. **Unchanged confirmed-compatible behavior:** `generateContent`, `@google/genai`, `response.text` extraction with a safe empty-string guard, `maxOutputTokens: 2048`, `AbortSignal.timeout(20_000)`, provider error mapping (`503`/`429`/timeout/other), sanitized logging, no automatic retries, no fallback model, catalogue grounding, and authoritative product resolution already matched the documentation and requirement. No frontend/API contract changes were made.

Files changed in Step 12F:

- `src/lib/grocery-assistant.ts` — Gemma 4 sampling constants; `buildGroceryAssistantPrompt()` now returns separate `systemInstruction` and `contents`.
- `src/controllers/ai-grocery-assistant.controller.ts` — passes the system instruction separately; adds the Gemma 4 request builder with standardized sampling and `ThinkingLevel.MINIMAL`; keeps output/error behavior unchanged.
- `tests/ai-grocery-assistant.test.ts` — updates mocked dependency expectations and adds a focused request-shape test.
- `docs/PROJECT_DOCUMENTATION.md` — records the Step 12F documentation review, fixes, and verification status.

Tests and live status:

- **Mocked tests:** `npm run test:ai-assistant` passed `10/10` (the existing 9 tests plus a focused request-shape test asserting `systemInstruction`, Gemma sampling values, `thinkingLevel: MINIMAL`, and absence of structured-output MIME/schema fields). No live Gemini requests or database mutations occur in the mocked suite.
- **Build and diff checks:** `npm run build` and `git diff --check` passed.
- **Live endpoint request — not executed:** The local backend was running on port `5000`, but no safe existing authenticated `NORMAL_USER` session was available, and no accounts or sessions were created or modified to obtain one. The single allowed live authenticated `POST /api/ai/grocery-assistant` request was therefore not sent. The provider `503` from Step 12E was not retried, and no other live Gemini request was made. Live end-to-end verification remains **blocked/pending** and is not claimed as passed.

### Files

- Added: `src/routes/ai-grocery-assistant.routes.ts` — `POST /api/ai/grocery-assistant` with `requireAuth` and `requireRoles("NORMAL_USER")`.
- Added: `src/controllers/ai-grocery-assistant.controller.ts` — orchestration, `generateContent` call, safe error mapping, and response assembly.
- Added: `src/validations/ai-grocery-assistant.validation.ts` — request body/message validation.
- Added: `src/lib/grocery-assistant.ts` — bounded active in-stock catalogue fetch, prompt construction, output parsing, and authoritative ID resolution.
- Added: `tests/ai-grocery-assistant.test.ts` — mocked tests for authentication, role restriction, input validation, valid recommendations with authoritative fields, unknown/out-of-stock/duplicate IDs, fenced JSON and clarification responses, missing configuration, malformed output, and mapped provider errors (`429`/`503`/timeout/other).
- Modified: `src/app.ts` — mounts the AI grocery assistant router under `/api`.
- Modified: `package.json` — adds the `test:ai-assistant` script.
- Modified: `docs/PROJECT_DOCUMENTATION.md` — endpoint contract, example response, model configuration, and live-verification limitation.

No frontend, payment, `.env`, `.gitignore`, dependency, or production database changes were made.

### Verification

- `npm run test:ai-assistant` — `9/9` mocked tests passed in Step 12C/12E; `10/10` passed after Step 12F (no live Gemini requests, no database mutations).
- `npx tsc --noEmit` — passed.
- `npm run build` — passed.
- `git diff --check` — passed.

## 28. Vercel TS2688 Build Fix (Step 13A)

### Summary

- Vercel builds were failing with `Error: [NODE_TYPESCRIPT_ERROR] error TS2688: Cannot find type definition file for 'node'. Entry point of type library 'node' specified in compilerOptions.`
- Confirmed cause: Vercel's Node/Express builder transpiles the entrypoint with a temporary `tsconfig.json` in the system temp directory that sets `extends` to the project `tsconfig.json`, overrides `files`, and sets `include: []`. Because the project tsconfig had no explicit `typeRoots`, TypeScript resolved the default `@types` lookup relative to the temporary config's directory instead of the project root, so `types: ["node"]` could not find `node_modules/@types/node`. This was reproduced locally with the same temporary-config shape (failed with TS2688 before the fix, passed after).
- The failure was not caused by omitted devDependencies or a missing `@types/node` install. The Vercel build logs show `added 147 packages` (same as a clean local `npm ci`) and `Using TypeScript 7.1.2 (local user-provided)`; the deployed `package.json`/`package-lock.json` already listed `@types/node` and the local uncommitted move of `@types/node` from `devDependencies` to `dependencies` was not required for the build fix.
- Official Vercel/TypeScript behavior used: relative `typeRoots` entries are resolved relative to the config file that declares them, so `"typeRoots": ["./node_modules/@types"]` in `tsconfig.json` continues to resolve to the project's `node_modules/@types` when the config is extended from the temporary file.

### Fix

- `tsconfig.json`: added `"typeRoots": ["./node_modules/@types"]` under `compilerOptions`. Kept `"types": ["node"]`, `strict: true`, and the existing TypeScript checking; did not add or rely on `skipLibCheck` as a workaround (the pre-existing `skipLibCheck: true` setting was left unchanged). Build dependencies remain installed during builds.
- `.vercelignore`: added to keep local secrets and generated/untracked artifacts out of CLI deployment uploads (`.env`, `.env.*`, `.vercel`, `dist`, `node_modules`, `config.json`, `coverage`). Earlier Vercel CLI deployments built from a dirty tree had uploaded `.env`, `dist/`, `config.json`, and other generated/local files; those should not be included in future deployments. If any previously uploaded secret is considered exposed, rotate it in the respective provider; no secret values are recorded here.
- No application source, payment logic, frontend, `.env`, AI model settings, or unrelated uncommitted files (`package.json`, `package-lock.json`, `src/app.ts`, untracked `config.json`) were changed or staged.

### Vercel Settings Observed and Required Dashboard Configuration

Project settings observed with Vercel CLI:

- Root Directory: `.`
- Node.js Version: `26.x`
- Framework Preset: `Express`
- Build Command: `None` (automatic `npm run build` -> `tsc`)
- Output Directory: `None`
- Install Command: automatic (`npm install`); build logs confirmed all 147 packages, including `@types/node` and `typescript@7.1.2`, were installed

Required dashboard environment variables (Project Settings -> Environment Variables, for Preview and Production as needed; do not commit values):

- Required to start the server: `CLIENT_URL`, `MONGODB_URI` (`mongodb://` or `mongodb+srv://`).
- `AUTH_SERVER_URL` defaults to `CLIENT_URL`; set it when the auth server is on a different origin.
- `SERVER_URL` defaults to `http://localhost:$PORT`; set the public HTTPS backend URL in deployment (required to use HTTPS when `SSLCOMMERZ_STORE_IS_LIVE=true`).
- `PORT` is optional (default `5000`).
- `GEMINI_API_KEY` is optional for non-AI routes; to enable the AI assistant set `GEMINI_API_KEY` and `GEMINI_MODEL=gemma-4-26b-a4b-it` (otherwise the model default differs).
- SSLCommerz: `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASS`, `SSLCOMMERZ_STORE_IS_LIVE` when payment routes are used.
- No Vercel install/build command override is needed; the default install includes build dependencies and the default build command runs `npm run build`.

### Verification

- Clean isolated install/build (copied only project source/config, no `.env`, no `node_modules`): `npm ci` installed 147 packages; `npm run build` passed; simulated Vercel temporary-tsconfig compile passed after the fix.
- Local `npm run build` passed after the fix.
- Preview deployment via Vercel CLI succeeded: deployment `dpl_AfaTA924AjSKvyNKvbr6TVXjfHQY`, URL `https://greenbasket-project-server-bygawnkrf-md-julfikar-ali.vercel.app`, state `READY`, 80 uploaded files, build log showed 147 packages installed and `npm run build` completed without TS2688.
- Preview uploaded-file listing confirmed `.env`, `dist`, `config.json`, `node_modules`, and `.vercel` were excluded by `.vercelignore`.
- Runtime check `GET /api/health` on the preview returned `FUNCTION_INVOCATION_FAILED`; runtime logs showed `Error: Missing required environment variable: CLIENT_URL` because preview environment variables are not configured in the Vercel project. Build verification passed; full runtime/AI verification remains pending until the dashboard environment variables above are set.
- `git diff --check` passed (line-ending warnings only).

### Files

- Modified: `tsconfig.json` - explicit `typeRoots` for Vercel's extended temporary tsconfig.
- Added: `.vercelignore` - exclude local secrets and generated artifacts from Vercel CLI uploads.
- Modified: `docs/PROJECT_DOCUMENTATION.md` - this section.

## 29. AI Grocery Assistant Provider Failure Diagnosis

### Summary

- Customer-facing symptom: `The AI grocery assistant is temporarily unavailable. Please try again later.` is the controller's safe `503` mapping for provider unavailability (and missing configuration).
- Live diagnostics against the configured provider (`gemma-4-26b-a4b-it`, `@google/genai` `3.12.0`, `GEMINI_API_KEY` present in gitignored `.env`, value never printed):
  - Model metadata check succeeded: `models/gemma-4-26b-a4b-it` is available to the current API key and supports `generateContent` and `countTokens` (262144 input / 32768 output token limits). `gemma-4-31b-it` is also listed. The API key was accepted.
  - The exact endpoint request shape (`systemInstruction`, Gemma 4 sampling `temperature: 1.0`, `topP: 0.95`, `topK: 64`, `thinkingConfig.thinkingLevel: MINIMAL`, `maxOutputTokens: 2048`, `20s` abort signal) produced valid JSON responses when provider capacity was available.
  - The provider intermittently returned HTTP `503` with Google RPC status `UNAVAILABLE` and message `This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.` (typically in `0.4s-1.1s`). Subsequent calls with the same request shape succeeded.
  - No invalid API key (`400`/`401`/`403`), quota (`429`), model-not-found (`404`), network, timeout, or output-parsing error was observed.
- Confirmed root cause: upstream provider-side transient `503 UNAVAILABLE` capacity/high-demand response for `gemma-4-26b-a4b-it`, mapped to the existing safe customer message. It is not a configuration, authentication, quota, request-format, timeout, or catalogue-grounding defect.
- No model was switched; bounded retry for confirmed transient `503` / RPC `UNAVAILABLE` failures was subsequently added in §30 without changing the model.

### Diagnostic Logging Changes

- `src/controllers/ai-grocery-assistant.controller.ts`:
  - Provider failures now log one structured JSON line with `event`, `requestId`, `category`, `httpStatus`, `providerStatus`, `providerErrorCode`, `model`, and a fixed `reason`. Categories distinguish configuration, provider authentication, quota/rate limit, model/resource not found, rejected request, unavailable, server error, timeout, network failure, invalid model output, and unknown errors.
  - Google RPC error metadata (`UNAVAILABLE`, `RESOURCE_EXHAUSTED`, `API_KEY_INVALID`, etc.) is extracted from the SDK error payload only if it matches a safe code pattern; raw provider messages, request messages, catalogue data, model output, tokens, and API keys are never logged.
  - Each request resolves a correlation ID from a valid `x-request-id` header (`8-64` characters: letters, digits, `.`, `_`, `-`) or generates a UUID, and returns it in the `X-Request-Id` response header. Logged `requestId` matches that header.
  - Existing authentication, `NORMAL_USER` role restriction, catalogue grounding, response body contract, and HTTP status/message mapping are unchanged.
- `tests/ai-grocery-assistant.test.ts`: added mocked tests for safe diagnostic fields, provider authentication/quota/model/network categories, correlation ID propagation/generation, configuration failure logging, and non-leakage of raw provider details, user messages, and API-key-shaped sentinels.

### Required Environment Configuration

- `GEMINI_API_KEY`: required to enable the assistant; present in the local gitignored `.env` and must also be configured in any deployment environment. Value was not printed, logged, or committed.
- `GEMINI_MODEL`: optional; local `.env` sets `gemma-4-26b-a4b-it`. Leaving it unset/blank still falls back to `gemini-helium`.
- No environment variable change is required for the confirmed failure; availability is controlled by the provider.

### Verification and Live Status

- `npm run test:ai-assistant`: `12/12` mocked tests passed (no live provider requests or database mutations in the test suite).
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.
- Live controller-level check using the real `.env`, SDK client, and request builder with a stubbed catalogue: `3` requests produced `2` successful `200` responses with valid structured output and `1` provider `503` response. The `503` emitted `category: "provider_unavailable_error"`, `httpStatus: 503`, `providerStatus: 503`, `providerErrorCode: "UNAVAILABLE"`, and a matching `requestId`.
- Live AI availability is therefore intermittent, not permanently down; the provider failure still occurs during demand spikes.
- Authenticated end-to-end `POST /api/ai/grocery-assistant` verification through the running backend and database was not performed because no safe existing `NORMAL_USER` session was available; that final end-to-end check remains pending.
- If persistent provider failures require switching models, obtain approval first. Available alternatives listed by the API include `gemma-4-31b-it` and the existing default `gemini-helium`; neither was switched to or live-verified in this diagnostic step.

## 30. Bounded Retry for Transient AI Provider Failures (Step 12G)

### Retry Policy Implemented

- Added isolated helper `src/lib/provider-retry.ts` with a hard maximum of `2` total attempts (`1` original + exactly `1` retry) and a default `750 ms` delay before the retry. Even if a larger `maxAttempts` value is passed to the helper, it is capped at `2`; there is no unlimited retry loop.
- Retries only confirmed transient provider capacity failures: HTTP `503` or Google RPC status `UNAVAILABLE`. Retry eligibility reuses the existing provider error classification and metadata extraction.
- Never retries invalid API key/authentication errors, HTTP `400` request errors, HTTP `404` model errors, HTTP `429` quota/rate-limit errors, timeouts, network errors, invalid model output, provider `500`/other errors, unknown errors, or non-`UNAVAILABLE` RPC statuses such as `OVERLOADED`.
- Each attempt calls the provider with its own fresh `AbortSignal.timeout(20_000)`; retries never reuse an earlier attempt's abort deadline.
- The same request correlation ID (`requestId`) is preserved across both attempts, retry logging, the final failure log, and the `X-Request-Id` response header.
- Provider request construction, model (`gemma-4-26b-a4b-it`), response contract, authentication, `NORMAL_USER` role restriction, catalogue grounding, and structured output validation are unchanged.

### Safe Retry Logging

- Each scheduled retry logs a structured warning with `event: "ai_grocery_assistant_retry"`, `requestId`, `model`, `attempt` (the retry attempt number), `previousAttempt`, `maxAttempts`, `category`, `providerStatus`, `providerErrorCode`, `delayMs`, and a fixed `reason`.
- If both attempts fail, the last error is mapped and logged through the existing `ai_grocery_assistant_failure` diagnostic format and returned using the existing API error response contract.
- Retry and final-failure logs never include API keys, tokens, user messages, catalogue data, raw model output, or raw provider messages.

### Verification

- `npm run test:ai-assistant`: `17/17` mocked tests passed.
- Added tests cover: HTTP `503` then success; RPC `UNAVAILABLE` then success; two persistent `503`s; correlation ID consistency across retry/failure logs and response header; 750 ms delay; exactly two maximum attempts (`maxAttempts: 5` still capped at two); no retry for `429`, invalid API key, `400`, `404`, timeout, network, `500`, unknown, and RPC `OVERLOADED`; unchanged success/error response contracts and non-leakage of raw details.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.
- No live authenticated end-to-end `POST /api/ai/grocery-assistant` request was made for this step; the mocked suite makes no live provider calls or database mutations. Live end-to-end verification through the running backend and database remains pending because no safe existing `NORMAL_USER` session was available.
