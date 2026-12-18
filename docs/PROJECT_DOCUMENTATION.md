# GreenBasket Backend (`greenbasket-server`)

## 1. Backend Setup

`greenbasket-server` is the Express.js + TypeScript backend for GreenBasket. It provides the server foundation, MongoDB connection, Better Auth authentication server, and health check used by `greenbasket-client`.

### Technology Stack

| Layer | Technology |
| --- | --- |
| Runtime | Node.js (ESM, `"type": "module"`) |
| Server | Express.js 5 |
| Language | TypeScript (`strict: true`, `NodeNext` modules) |
| Database | MongoDB native driver (`mongodb`) |
| Authentication | Better Auth 1.7.30 with `@better-auth/mongo-adapter` 1.7.30 |
| Configuration | `dotenv` |
| CORS | `cors` |
| Development runner | `tsx` |

### Folder Structure

```text
greenbasket-server/
├── docs/
│   └── PROJECT_DOCUMENTATION.md
├── src/
│   ├── config/
│   │   ├── db.ts                 # Reusable MongoDB connection
│   │   └── env.ts                # Loads and validates environment variables
│   ├── constants/
│   │   ├── collections.ts        # Domain collection names
│   │   └── domain.ts             # Payment/order constants and types
│   ├── controllers/
│   │   ├── admin-store-manager.controller.ts # Admin Store Manager API handlers
│   │   ├── cart.controller.ts       # Cart Management API handlers
│   │   ├── category.controller.ts  # Category API handlers
│   │   ├── product.controller.ts   # Product API handlers
│   │   └── store.controller.ts     # Store Management API handlers
│   ├── lib/
│   │   └── auth.ts               # Better Auth server configuration
│   ├── middlewares/
│   │   └── auth.middleware.ts    # Session + role guards
│   ├── models/
│   │   ├── collection.utils.ts   # Idempotent collection/index helpers
│   │   ├── store.model.ts        # stores collection access + indexes
│   │   ├── category.model.ts     # categories collection access + indexes
│   │   ├── product.model.ts      # products collection access + indexes
│   │   ├── cart.model.ts         # carts collection access + indexes
│   │   ├── order.model.ts        # orders collection access + indexes
│   │   ├── transaction.model.ts  # transactions collection access + indexes
│   │   └── index.ts              # Model exports + database initializer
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
│   │   ├── cart.routes.ts         # Cart Management API routes
│   │   ├── category.routes.ts    # Category API routes
│   │   ├── product.routes.ts     # Product API routes
│   │   ├── store.routes.ts       # Store Management API routes
│   │   └── health.routes.ts      # GET /api/health
│   ├── utils/
│   │   └── http-error.ts         # HTTP error + safe MongoDB error mapping
│   ├── validations/
│   │   ├── admin-store-manager.validation.ts # Admin Store Manager API validation
│   │   ├── cart.validation.ts     # Cart body, ID, and query validation
│   │   ├── category.validation.ts # Category request validation
│   │   ├── product.validation.ts  # Product body/query validation
│   │   └── store.validation.ts    # Store body, ID, and query validation
│   ├── app.ts                    # Express app, CORS, Better Auth mount, routes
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

The server loads `.env` from the `greenbasket-server` directory, validates required variables, connects to MongoDB, initializes the domain collections and indexes, and only then starts listening. The port comes from the optional `PORT` variable, otherwise the port in `BETTER_AUTH_URL`, otherwise `5000`.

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
| `transactions` | `Transaction` | `transactionId`, `orderId`, `customerId`, `amount`, `paymentMethod`, `paymentStatus`, `transactionTime`, `createdAt`, `updatedAt` |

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
| `products` | `products_search_text_idx` | `{ productName: "text", description: "text" }` | Full-text product search (`productName` weight `10`, `description` weight `1`) |
| `carts` | `carts_customer_id_unique_idx` | `{ customerId: 1 }` | Unique: one cart per customer |
| `carts` | `carts_items_product_id_idx` | `{ "items.productId": 1 }` | Carts referencing a product |
| `orders` | `orders_order_number_unique_idx` | `{ orderNumber: 1 }` | Unique: order number lookup |
| `orders` | `orders_customer_created_at_idx` | `{ customerId: 1, createdAt: -1 }` | Customer order history |
| `orders` | `orders_store_status_created_at_idx` | `{ storeId: 1, orderStatus: 1, createdAt: -1 }` | Store orders filtered by status |
| `orders` | `orders_status_idx` | `{ orderStatus: 1 }` | Orders by status |
| `orders` | `orders_store_manager_created_at_idx` | `{ storeManagerId: 1, createdAt: -1 }` | Store manager order history |
| `transactions` | `transactions_transaction_id_unique_idx` | `{ transactionId: 1 }` | Unique: transaction ID lookup |
| `transactions` | `transactions_order_id_idx` | `{ orderId: 1 }` | Transactions for an order |
| `transactions` | `transactions_customer_time_idx` | `{ customerId: 1, transactionTime: -1 }` | Customer transactions ordered by time |

Unique indexes are used only where uniqueness is required: `carts.customerId`, `orders.orderNumber`, and `transactions.transactionId`.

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

## 4. Better Auth Configuration

Implemented in `src/lib/auth.ts` with `betterAuth()` and `mongodbAdapter()`.

| Setting | Value |
| --- | --- |
| `baseURL` | `BETTER_AUTH_URL` (`http://localhost:5000` for local development) |
| `basePath` | `/api/auth` |
| `secret` | `BETTER_AUTH_SECRET` (never exposed to the frontend) |
| Database adapter | `mongodbAdapter(db, { client, transaction: false })` |
| Trusted origins | `[CLIENT_URL]` (the frontend origin) |
| Email and password | Enabled; minimum password length `6` (matches frontend validation), maximum `128` |
| Google OAuth | Registered only when both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are non-empty |
| Account activation | Additional Better Auth user boolean `isActive` (default `true`, client input disabled) |
| Session management | Handled by Better Auth (`get-session`, sign-out, session cookies); deactivated `STORE_MANAGER` accounts are blocked from session creation |

### User Roles

- Supported roles: `NORMAL_USER` and `STORE_MANAGER`.
- `NORMAL_USER` is the default when no role is provided at registration (including Google sign-in).
- `role` is an additional Better Auth `user` field with a server-side Standard Schema validator; any value other than `NORMAL_USER` or `STORE_MANAGER` (including `ADMIN`) is rejected with HTTP `400`.
- A `databaseHooks.user.create.before` hook re-validates/defaults the role as defense in depth.
- A `databaseHooks.user.update.before` hook rejects attempts to change `role` through `update-user` after registration.
- This role list intentionally does not include `ADMIN`; users cannot register as an administrator.
- Category management endpoints additionally authorize sessions whose stored `user.role` is `ADMIN`. Public registration remains unchanged and no public admin registration endpoint exists; admin accounts are provisioned outside public sign-up (for example, by an operator setting `role: "ADMIN"` on an existing Better Auth `user` document).
- Product management and Admin Store Manager management endpoints authorize server-side session roles through the shared `requireAuth` / `requireRoles(...)` / `requireAdmin` middleware in `src/middlewares/auth.middleware.ts`. `NORMAL_USER` receives `403`.

### Store Manager Account Activation

- Better Auth's `user.additionalFields` declares `isActive` as a boolean field with `defaultValue: true` and `input: false`. New registrations are active by default, and clients cannot set or clear `isActive` through sign-up or `update-user`.
- Existing user documents without an `isActive` field are treated as active (`isActive !== false`) for backward compatibility.
- `databaseHooks.session.create.before` rejects new session creation with `403` when the target user has role `STORE_MANAGER` and `isActive: false`.
- `requireAuth` checks the current database activation status for authenticated `STORE_MANAGER` sessions and returns `403` with `"This store manager account is deactivated."` if the account is deactivated or missing. This protects all protected APIs using `requireAuth`, including Product and Admin routes.
- Admin deactivation updates the Better Auth `user` document (`isActive: false`, `updatedAt`) and deletes that manager's Better Auth `session` documents, invalidating existing cookies immediately. Reactivation sets `isActive: true`; the manager must sign in again to obtain a new session.
- No separate users collection or Better Auth admin plugin was added; the existing Better Auth `user` and `session` collections are reused directly.

### CORS and Cookies

- CORS allows only `CLIENT_URL` and sets `Access-Control-Allow-Credentials: true`. Requests from other origins receive no CORS allow headers, and Better Auth rejects untrusted origins on state-changing requests.
- Cookies are configured through `advanced`:
  - Development (default): `httpOnly: true`, `secure: false`, `sameSite: "lax"`, `path: "/"`.
  - Production (`NODE_ENV=production`): `httpOnly: true`, `secure: true`, `sameSite: "none"`, `path: "/"`.
- The Better Auth handler is mounted with `toNodeHandler(auth)` before `express.json()` so Better Auth receives the raw request body, as required by the official Express integration.

### Google OAuth (Optional)

Google login is disabled by default until credentials are configured. To enable it:

1. Create a Google OAuth Web client and add the authorized redirect URI:
   `http://localhost:5000/api/auth/callback/google` (replace with the production `BETTER_AUTH_URL` when deployed).
2. Set both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`.
3. Restart the backend. Setting only one of the two variables keeps Google disabled and logs a warning.

---

## 5. Environment Variable Names

The backend reads its configuration from the existing `greenbasket-server/.env` file. `.env` is listed in `.gitignore` and must never be committed or shared with the frontend.

| Variable | Required | Description |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string (`mongodb://` or `mongodb+srv://`). May include credentials; never hardcode it. |
| `BETTER_AUTH_SECRET` | Yes | Random secret of at least 32 characters used by Better Auth for signing/encryption. Backend-only. |
| `BETTER_AUTH_URL` | Yes | Public base URL of this backend, e.g. `http://localhost:5000`. |
| `CLIENT_URL` | Yes | Frontend origin allowed by CORS and Better Auth trusted origins, e.g. `http://localhost:3000`. |
| `GOOGLE_CLIENT_ID` | No | Google OAuth client ID; Google login is enabled only when both Google variables are set. |
| `GOOGLE_CLIENT_SECRET` | No | Google OAuth client secret; backend-only. |
| `PORT` | No | Overrides the HTTP port; by default the port is taken from `BETTER_AUTH_URL` (fallback `5000`). |
| `NODE_ENV` | No | Set to `production` to enable secure production cookies. Defaults to `development`. |

Frontend configuration (not stored in this backend) must point its Better Auth client at the same backend URL via `NEXT_PUBLIC_AUTH_BASE_URL=http://localhost:5000`.

---

## 6. Authentication Endpoint

Better Auth is mounted on the Express app at:

```text
/api/auth/*
```

Express 5 route:

```ts
app.all("/api/auth/*splat", toNodeHandler(auth));
```

All authentication features are exposed by Better Auth's built-in handler; no custom authentication endpoints were added. The frontend Better Auth client (`baseURL = http://localhost:5000`) uses these standard routes:

| Method and Path | Purpose |
| --- | --- |
| `POST /api/auth/sign-up/email` | Email/password registration (accepts `name`, `email`, `password`, `image`, and optional `role`) |
| `POST /api/auth/sign-in/email` | Email/password login and session cookie creation |
| `POST /api/auth/sign-in/social` | Social sign-in start (for example `{ "provider": "google", "callbackURL": "/" }`) |
| `GET /api/auth/callback/google` | Google OAuth callback (only functional when Google credentials are configured) |
| `GET /api/auth/get-session` | Returns the current session and user (including `role` and `isActive`), or `null` |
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

Browser requests must include credentials (`credentials: "include"`, already configured in the frontend auth client) so the Better Auth session cookie is stored and sent.

---

## 7. Category Management API

Category endpoints are implemented in `src/routes/category.routes.ts` and `src/controllers/category.controller.ts`, mounted under `/api` in `src/app.ts`. They reuse the existing `Category` type, `getCategoriesCollection()` getter, and `getProductsCollection()` getter.

### Access Control

| Guard | Behavior |
| --- | --- |
| `requireAuth` (`src/middlewares/auth.middleware.ts`) | Resolves the Better Auth session from request cookies with `auth.api.getSession()` and `fromNodeHeaders(request.headers)`. Returns `401` with `{ "status": "error", "message": "Authentication is required." }` when no valid session exists. For `STORE_MANAGER` sessions, it also checks the current `isActive` value in MongoDB and returns `403` with `{ "status": "error", "message": "This store manager account is deactivated." }` when deactivated. |
| `requireAdmin` (`src/middlewares/auth.middleware.ts`) | Runs after `requireAuth` and checks that the server-side session user has `role === "ADMIN"`. Returns `401` if authentication did not run, or `403` with `{ "status": "error", "message": "Admin access is required." }` for any non-admin role. |

- Role values supplied in the request body or request headers are never used for authorization.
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
- No seed data or Product APIs were added in this step; the product reference used for verification was a temporary test document removed after testing.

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

- `requireAuth` resolves the Better Auth session from request cookies server-side and returns `401` when no valid session exists.
- For `STORE_MANAGER` sessions, `requireAuth` also checks the current `isActive` value in MongoDB and returns `403` when the account is deactivated. Deactivated managers also cannot create new sessions, and their existing sessions are revoked on deactivation.
- `requireRoles` checks the server-side session user's `role`. Any role other than `ADMIN` or `STORE_MANAGER` (including `NORMAL_USER`) receives `403` with `"Insufficient permissions for this operation."`.
- Role values and ownership identifiers supplied in request bodies, headers, or query strings are never trusted for authorization.

### Role-Based Rules

#### `ADMIN`

- Can list, retrieve, create, update, and delete products across all stores.
- `POST /api/products` requires `storeId`. The supplied `storeId` must reference an existing store (`404` otherwise), and `storeManagerId` is derived from that store's `storeManagerId`. A client-supplied `storeManagerId` is rejected as an unexpected field (`400`).
- `PATCH /api/products/:id` validates `categoryId` and `storeId` when supplied. If `storeId` changes, the new store must exist and `storeManagerId` is re-derived from it. Client-supplied `storeManagerId` is rejected (`400`).

#### `STORE_MANAGER`

- The assigned store is resolved on the server from the authenticated session user's ID (`session.user.id`) by querying `stores` for `{ storeManagerId: <authenticated user ObjectId> }`. Ownership is never taken from the request.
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
| `search` | string | none | Trimmed; non-empty when provided; maximum 200 characters. Searches product names and descriptions using MongoDB `$text` with the existing `products_search_text_idx` index (`productName` weight `10`, `description` weight `1`). |
| `categoryId` | ObjectId string | none | Valid 24-character hexadecimal ObjectId (`400` otherwise). Filters products by category. |
| `storeId` | ObjectId string | none | Valid 24-character hexadecimal ObjectId (`400` otherwise). Filters products by store. Inactive stores never return public products. |
| `minPrice` | number | none | Non-negative number; filters by effective price (`discountedPrice` when present, otherwise `regularPrice`) using MongoDB `$expr`. |
| `maxPrice` | number | none | Non-negative number; filters by effective price. If both price bounds are given, `minPrice` must not exceed `maxPrice` (`400` otherwise). |
| `availability` | string | none | Accepts `in_stock` or `available` (`stockQuantity > 0`) and `out_of_stock` or `unavailable` (`stockQuantity === 0`). Any other value returns `400`. |
| `page` | integer | `1` | Positive integer; invalid values return `400`. |
| `limit` | integer | `10` | Positive integer between `1` and `100`; invalid values return `400`. |

- All supported filters combine with AND.
- Unknown query parameters, repeated multi-value parameters, empty search values, malformed numbers, and invalid availability values return `400`.
- Filtering uses MongoDB queries (`countDocuments`, `find`, `$text`, `$expr`, and existing indexes) rather than loading all products into memory.
- Public listings and details exclude products whose store is missing or has `isActive: false`. A public detail request for an inactive-store product returns `404` to avoid exposing it.
- Listing order is consistent: newest first by `createdAt` descending, then `_id` ascending as a tie-breaker.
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
| `400` | Invalid product/category/store ObjectId; non-object body; missing, blank, non-string, or too-long fields; invalid `imageUrl`; invalid prices or stock quantity; `discountedPrice` not lower than `regularPrice`; unexpected body fields; empty `PATCH`; invalid/unknown query parameters; empty or oversized search |
| `401` | Missing or invalid session on a protected product route |
| `403` | Authenticated role is not `ADMIN` or `STORE_MANAGER`; `STORE_MANAGER` has no assigned store; `STORE_MANAGER` attempts to create for, update, delete, or move a product outside the assigned store |
| `404` | Valid ObjectId does not match a product, category, or store; public detail for a product belonging to an inactive or missing store |
| `500` | Unexpected server/database error; returns the generic `"Internal server error."` message without exposing stack traces, MongoDB internals, or credentials |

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
- Roles supplied in request bodies, headers, or query parameters are never used for authorization; only the server-side Better Auth session user's `role` is checked.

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
- `requireAuth` performs a fresh database activation check for `STORE_MANAGER` sessions, so even a stale session row (for example if session revocation were bypassed) receives `403` with `"This store manager account is deactivated."` from protected routes.
- Deactivation affects only `STORE_MANAGER` accounts and does not affect public endpoints or other roles.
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

### Better Auth Configuration Changes

- Added `isActive` to `user.additionalFields` in `src/lib/auth.ts` (`type: "boolean"`, `required: false`, `defaultValue: true`, `input: false`). This is additive; existing role behavior and public registration roles are unchanged.
- Added `databaseHooks.session.create.before` in `src/lib/auth.ts` to reject session creation for deactivated `STORE_MANAGER` accounts while leaving all other sign-ins unchanged.
- Updated `requireAuth` in `src/middlewares/auth.middleware.ts` to check the current activation status for `STORE_MANAGER` sessions. Existing `requireRoles` and `requireAdmin` behavior and all existing Category, Product, and Authentication APIs remain intact.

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
- Roles, manager IDs, and ownership data supplied in request bodies, headers, or query parameters are never trusted for authorization. Admin access comes only from the server-side Better Auth session; the assigned manager comes only from the validated `storeManagerId`.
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

Cart endpoints are implemented in `src/routes/cart.routes.ts` and `src/controllers/cart.controller.ts`, with body, ID, and query validation in `src/validations/cart.validation.ts`. The router is mounted under `/api` in `src/app.ts`. The APIs reuse the existing `Cart` type, `getCartsCollection()`, `getProductsCollection()`, `getStoresCollection()`, `requireAuth`, `requireRoles`, `HttpError`, and `mapMongoError`. No duplicate models, collections, fields, indexes, seed data, or dependencies were added. Checkout, order creation, payment, and delivery flows are not part of this API.

### Endpoints and Access

| Method and Path | Access | Success |
| --- | --- | --- |
| `GET /api/cart` | `NORMAL_USER` session | `200` authenticated customer's cart with current product/store data and totals |
| `POST /api/cart/items` | `NORMAL_USER` session | `201` add a product or increase its existing quantity in the customer's cart |
| `PATCH /api/cart/items/:productId` | `NORMAL_USER` session | `200` set the quantity of an existing cart item |
| `DELETE /api/cart/items/:productId` | `NORMAL_USER` session | `200` remove an item from the customer's cart |

Every Cart route runs `requireAuth` followed by `requireRoles("NORMAL_USER")`:

- Unauthenticated requests return `401` with `{ "status": "error", "message": "Authentication is required." }`.
- Authenticated sessions whose server-side role is not `NORMAL_USER` (including `ADMIN` and `STORE_MANAGER`) return `403` with `{ "status": "error", "message": "Insufficient permissions for this operation." }`.
- The customer ID is derived only from the authenticated Better Auth session (`session.user.id`) as a MongoDB `ObjectId`. `customerId` is never accepted from request bodies, query parameters, or headers.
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
- Customer isolation is enforced by scoping every query to the session-derived `customerId`; another customer's cart cannot be read or modified through any Cart endpoint.
- Existing Auth, Category, Product, Admin Store Manager, and Store Management APIs are unchanged and remain functional.
- Checkout, order creation/management, payments, and delivery information are intentionally out of scope and were not implemented.
- No seed or fake cart records were added; verification data was created temporarily and removed after tests.
