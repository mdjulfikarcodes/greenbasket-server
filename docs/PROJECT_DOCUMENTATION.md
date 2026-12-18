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
│   ├── lib/
│   │   └── auth.ts               # Better Auth server configuration
│   ├── routes/
│   │   └── health.routes.ts      # GET /api/health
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

The server loads `.env` from the `greenbasket-server` directory, validates required variables, connects to MongoDB, and only then starts listening. The port comes from the optional `PORT` variable, otherwise the port in `BETTER_AUTH_URL`, otherwise `5000`.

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

## 3. Better Auth Configuration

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

## 4. Environment Variable Names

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

## 5. Authentication Endpoint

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
