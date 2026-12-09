// API Service for Contact Form
const LOCAL_API_BASE_URL = 'http://localhost:5000/api';
const PROD_API_BASE_URL = 'https://portfolio-contact-backend.onrender.com/api';
const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname)
    ? LOCAL_API_BASE_URL
    : PROD_API_BASE_URL;
const CONTACT_REQUEST_TIMEOUT_MS = 30000;

async function sendContactMessage(name, email, subject, message, submissionId) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), CONTACT_REQUEST_TIMEOUT_MS);

    try {
        const response = await fetch(`${API_BASE_URL}/contact`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Idempotency-Key': submissionId
            },
            body: JSON.stringify({ name, email, subject, message }),
            signal: controller.signal
        });

        const responseData = await response.json().catch(() => null);
        if (!response.ok) {
            throw new Error(responseData?.error || `The message service returned an error (${response.status}).`);
        }

        if (responseData?.success !== true) {
            throw new Error('The message service did not confirm that your message was accepted.');
        }

        return responseData;
    } catch (error) {
        if (error.name === 'AbortError') {
            throw new Error('The request timed out. Your message may still be processing; retrying with the same form contents is safe.');
        }

        if (error instanceof TypeError) {
            if (API_BASE_URL === LOCAL_API_BASE_URL) {
                throw new Error('Cannot reach the backend server. Start the backend on http://localhost:5000 and try again.');
            }
            throw new Error('Cannot reach the deployed backend. Check that the backend is deployed and that its API URL is correct.');
        }

        throw error;
    } finally {
        window.clearTimeout(timeoutId);
    }
}
