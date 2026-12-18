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
│   │   └── category.controller.ts # Category API handlers
│   ├── lib/
│   │   └── auth.ts               # Better Auth server configuration
│   ├── middlewares/
│   │   └── auth.middleware.ts    # Session + ADMIN role guards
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
│   │   ├── category.routes.ts    # Category API routes
│   │   └── health.routes.ts      # GET /api/health
│   ├── utils/
│   │   └── http-error.ts         # HTTP error + safe MongoDB error mapping
│   ├── validations/
│   │   └── category.validation.ts # Category request validation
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
| Session management | Handled by Better Auth (`get-session`, sign-out, session cookies) |

### User Roles

- Supported roles: `NORMAL_USER` and `STORE_MANAGER`.
- `NORMAL_USER` is the default when no role is provided at registration (including Google sign-in).
- `role` is an additional Better Auth `user` field with a server-side Standard Schema validator; any value other than `NORMAL_USER` or `STORE_MANAGER` (including `ADMIN`) is rejected with HTTP `400`.
- A `databaseHooks.user.create.before` hook re-validates/defaults the role as defense in depth.
- A `databaseHooks.user.update.before` hook rejects attempts to change `role` through `update-user` after registration.
- This role list intentionally does not include `ADMIN`; users cannot register as an administrator.
- Category management endpoints additionally authorize sessions whose stored `user.role` is `ADMIN`. Public registration remains unchanged and no public admin registration endpoint exists; admin accounts are provisioned outside public sign-up (for example, by an operator setting `role: "ADMIN"` on an existing Better Auth `user` document).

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
| `GET /api/auth/get-session` | Returns the current session and user (including `role`), or `null` |
| `POST /api/auth/sign-out` | Ends the current session and clears the session cookie |
| `POST /api/auth/update-user` | Updates allowed profile fields (role changes are rejected) |
| `GET /api/auth/ok` | Better Auth health/readiness check |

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
| `requireAuth` (`src/middlewares/auth.middleware.ts`) | Resolves the Better Auth session from request cookies with `auth.api.getSession()` and `fromNodeHeaders(request.headers)`. Returns `401` with `{ "status": "error", "message": "Authentication is required." }` when no valid session exists. |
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
