# Portfolio Contact Backend

This Express service validates contact requests, stores them in MongoDB, and sends the notification through the Resend HTTPS API. It returns success only after Resend accepts the notification.

## Configuration

Create `backend/.env` from `.env.example` and set:

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://localhost:27017/portfolio-contacts
RESEND_API_KEY=your_resend_api_key
EMAIL_FROM=Portfolio <contact@your-verified-domain.com>
ADMIN_EMAIL=your_inbox@example.com
```

Verify the sender domain in Resend. Keep `RESEND_API_KEY` on the backend only. The Render Free plan blocks SMTP ports, so this service uses Resend over HTTPS.

## Run locally

```bash
cd backend
npm install
npm run dev
```

The service listens on `http://localhost:5000`. `GET /api/health` reports readiness and returns HTTP 503 if MongoDB or required email settings are missing.

## Contact API

`POST /api/contact` accepts JSON fields `name`, `email`, `subject`, and `message`, and requires an `Idempotency-Key` header. The frontend reuses that key when retrying an unchanged form so timeouts do not create duplicate messages.

The API returns `success: true` only after the email provider accepts the notification. Validation errors return HTTP 400; unavailable database/email services return a failure status and a clear error.

## Render deployment

Deploy from the root `render.yaml`, then set `MONGODB_URI`, `RESEND_API_KEY`, `EMAIL_FROM`, and `ADMIN_EMAIL` in the Render service environment. The `EMAIL_FROM` address must be verified with Resend. The deployment health check uses `/api/health`.
