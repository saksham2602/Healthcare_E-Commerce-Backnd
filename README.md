# Prakritify Backend

Production-grade NestJS ecommerce API for Prakritify.

## Stack

- NestJS + TypeScript (strict mode)
- PostgreSQL + Prisma ORM
- Redis cache (`cache-manager` + `ioredis`)
- JWT auth (access + refresh token rotation)
- Swagger/OpenAPI docs
- Validation + throttling + global exception formatting
- Winston logger

## Setup

1. Install dependencies:

```bash
npm install
```

2. Configure environment:

```bash
cp .env.example .env
```

3. Update your DB and Redis values in `.env`.

4. Generate Prisma client:

```bash
npx prisma generate
```

5. Run migrations:

```bash
npx prisma migrate dev --name init
```

6. Start dev server:

```bash
npm run start:dev
```

## Scripts

- `npm run start:dev` - dev server
- `npm run build` - production build
- `npm run start:prod` - run built app
- `npm run prisma:generate` - generate Prisma client
- `npm run prisma:migrate` - run development migration
- `npm run test` - unit tests
- `npm run test:cov` - coverage

## API Base

- Prefix: `/api`
- Version: `/v1`
- Example: `/api/v1/products`
- Swagger: `/docs`

## Implemented Modules

- `auth`: register, login, refresh, logout
- `users`: profile + address management + admin promotion endpoint
- `products`: public listing/details + admin CRUD
- `cart`: add/update/remove/clear items
- `orders`: create from cart, list own orders, admin status updates
- `payments`: mock checkout flow + payment history
- `reviews`: create/update/delete own review + public product reviews

## Auth Notes

- Access token: bearer token in `Authorization` header
- Refresh token: also supported via HTTP-only cookie (`refreshToken`)
- Refresh rotation is enabled and token hashes are stored in DB

## Key Endpoints

### Auth
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`

### Products
- `GET /api/v1/products`
- `GET /api/v1/products/:id`
- `POST /api/v1/products` (admin)
- `PATCH /api/v1/products/:id` (admin)
- `DELETE /api/v1/products/:id` (admin)

### Cart
- `GET /api/v1/cart`
- `POST /api/v1/cart/items`
- `PATCH /api/v1/cart/items/:itemId`
- `DELETE /api/v1/cart/items/:itemId`
- `DELETE /api/v1/cart/clear`

### Orders
- `POST /api/v1/orders`
- `GET /api/v1/orders/me`
- `GET /api/v1/orders/:orderId`
- `PATCH /api/v1/orders/:orderId/status` (admin)

### Payments
- `POST /api/v1/payments`
- `GET /api/v1/payments/me`

### Reviews
- `GET /api/v1/reviews/products/:productId`
- `POST /api/v1/reviews`
- `PATCH /api/v1/reviews/:reviewId`
- `DELETE /api/v1/reviews/:reviewId`
