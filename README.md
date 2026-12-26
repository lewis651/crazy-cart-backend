# CrazyCart API

Express API scaffold for the CrazyCart storefront.

## Development

Copy `.env.example` to `.env`, set `DATABASE_URL` to your PostgreSQL connection
string. Set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` together to
bootstrap the admin account; the password must be at least 12 characters.
Credentials stay in the private `.env` file and are never committed. The admin
account is securely hashed and refreshed from these settings at API startup.
`APP_ORIGIN` must match the deployed frontend origin.

```sh
npm install
npm run dev
npm test
```

The health endpoint is `GET /api/health`. Account endpoints are:

- `POST /api/auth/register` — name, email, password (12 characters minimum)
- `POST /api/auth/login` — email and password
- `GET /api/auth/me` — current signed-in account
- `POST /api/auth/logout` — revoke the current session
- `POST /api/orders` — create an authenticated order for the admin dashboard
- `POST /api/contact` — submit a contact message for admin review
- `GET /api/chat` and `POST /api/chat/messages` — signed-in customer support chat
- `/api/admin/*` — protected dashboard, submissions, design images, and chat

The Vite frontend proxies its `/api` requests to this server on port `3001`.
Passwords are hashed with Node's scrypt, and sessions are stored in PostgreSQL
with only a hash of the random session token. Orders use server-side catalog
prices and are stored in PostgreSQL for admin review. Selecting Apple Pay,
Bitcoin, or Chime records a requested payment method; the site does not collect
payment. Customer live chat requires sign-in. Contact forms are rate-limited.

Set `PORT` to use a different port.
