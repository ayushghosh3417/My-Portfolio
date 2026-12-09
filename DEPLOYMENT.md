# Deployment Guide

## Services

- Frontend: Vercel static site
- Contact API: Render web service
- Message storage: MongoDB Atlas or another reachable MongoDB deployment
- Email delivery: Resend HTTPS API

## Render backend

Deploy using the repository's `render.yaml`. Set these secrets/settings in the Render service environment:

- `MONGODB_URI`
- `RESEND_API_KEY`
- `EMAIL_FROM` (must be a verified sender in Resend)
- `ADMIN_EMAIL` (the inbox that should receive contact messages)

Do not put `RESEND_API_KEY` in `index.html`, `script.js`, or any other frontend file. The API sends email over HTTPS, which works with the Render Free plan; outbound SMTP ports are blocked on Free web services.

The backend listens on Render's `PORT` and has a health check at `/api/health`. Confirm that the service returns HTTP 200 with `status: "ready"` before testing the form.

The production API base URL is set in `api-service.js`:

```javascript
const PROD_API_BASE_URL = 'https://portfolio-contact-backend.onrender.com/api';
```

If Render shows a different service URL in its dashboard, update this value to that exact URL and redeploy the frontend.

## Verify the deployment

1. Check `https://portfolio-contact-backend.onrender.com/api/health`.
2. Submit a short test message from the contact form.
3. Confirm the form reports that the email provider accepted the message and check `ADMIN_EMAIL` for delivery.
4. Check Render logs and Resend email logs if the provider rejects a message.
