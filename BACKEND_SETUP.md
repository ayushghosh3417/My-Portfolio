# Contact Backend Setup

The contact form stores messages in MongoDB and sends the notification through the Resend HTTPS API. Do not put the Resend key in frontend files.

## Local setup

1. Create `backend/.env` from `backend/.env.example`.
2. Set `MONGODB_URI`, `RESEND_API_KEY`, `EMAIL_FROM`, and `ADMIN_EMAIL`.
3. Verify the sender domain/address in Resend before sending real messages.
4. Start MongoDB, then run:

```bash
cd backend
npm install
npm run dev
```

The API listens on `http://localhost:5000`. `GET /api/health` returns `200` only when MongoDB and the required email settings are present.

## Production setup

Deploy the backend using the root `render.yaml`. In the Render service environment, set:

- `MONGODB_URI`
- `RESEND_API_KEY`
- `EMAIL_FROM` (a sender verified with Resend)
- `ADMIN_EMAIL` (the inbox that receives contact messages)

The API key must remain in Render’s environment settings. The included Render Free plan blocks outbound SMTP ports; the backend uses HTTPS for email delivery instead.

After deployment, open `https://portfolio-contact-backend.onrender.com/api/health`. It should return HTTP 200 with `status: "ready"` before testing the contact form.
