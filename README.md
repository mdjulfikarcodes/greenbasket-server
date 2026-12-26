# GreenBasket Server

GreenBasket Server is the REST API for the GreenBasket grocery platform. It handles products, categories, orders, payments, role-based dashboards, and the grocery AI assistant.

## Features

- Product and category APIs
- Product search, filtering, sorting, and pagination
- Order creation, status updates, and cancellation
- Inventory and stock reconciliation
- Customer, store manager, and admin access control
- Store manager overview and order management
- Admin store manager and transaction management
- SSLCommerz payment initiation and callback handling
- AI grocery recommendations using Google GenAI
- Automated backend tests

## Tech Stack

- Node.js
- Express 5
- TypeScript
- MongoDB
- Better Auth session verification
- SSLCommerz
- Google GenAI SDK

## Getting Started

### Prerequisites

- Node.js and npm
- MongoDB connection string
- GreenBasket frontend with Better Auth configured
- SSLCommerz sandbox credentials for payment testing
- Gemini API key for the grocery assistant

### Installation

```bash
git clone <backend-repository-url>
cd greenbasket-server
npm install
```

### Environment Variables

Create a `.env` file in the project root and configure:

- MongoDB connection
- Server port and frontend URL
- Frontend authentication/session verification URL
- SSLCommerz store credentials and sandbox/live mode
- Public server URL for payment callbacks
- Gemini API key and model

Use the exact variable names defined in the server's environment configuration. Keep all secrets out of Git.

### Run Locally

```bash
npm run dev
```

The local API runs on https://greenbasket-server-steel.vercel.app/.

## Authentication and Authorization

The server verifies sessions with the frontend's Better Auth integration. Protected routes enforce the required roles, including `NORMAL_USER`, `STORE_MANAGER`, and `ADMIN`.

## Payments

SSLCommerz supports payment initiation and success, failure, cancellation, and IPN callbacks.

For local sandbox testing, expose the backend through a public HTTPS tunnel and configure the server URL accordingly. The callback paths are:

- `/api/payments/success`
- `/api/payments/fail`
- `/api/payments/cancel`
- `/api/payments/ipn`

Sandbox success, failure, and cancellation flows have been tested. Live payment processing has not been verified.

## AI Grocery Assistant

`POST /api/ai/grocery-assistant`

Requires an authenticated customer with the `NORMAL_USER` role.

Example request body:

```json
{
  "message": "Recommend groceries for a healthy breakfast."
}
```

The message must be non-empty and at most 1,000 characters. The response includes a message, a clarification flag, and recommended products.

## Testing

Run the backend test suite using the scripts defined in `package.json`.

For isolated admin transaction tests:

```bash
npm run test:admin-transactions
```

## Deployment

Deploy the API to a public Node.js hosting service. Configure production environment variables, allowed frontend origins, authentication URLs, and public payment callback URLs.

## Security

- Keep API keys, database credentials, and payment secrets on the server.
- Enforce authentication and role checks on protected routes.
- Validate request data and payment callbacks.
- Do not commit `.env` files.