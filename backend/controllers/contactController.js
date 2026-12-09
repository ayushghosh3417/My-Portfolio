const Contact = require('../models/Contact');

const EMAIL_API_URL = 'https://api.resend.com/emails';
const EMAIL_API_TIMEOUT_MS = 10000;

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
}

function emailConfigurationIsReady() {
    const apiKey = process.env.RESEND_API_KEY || '';
    const sender = process.env.EMAIL_FROM || '';
    const senderAddress = sender.match(/<([^>]+)>/)?.[1] || sender;

    return Boolean(
        /^re_[A-Za-z0-9_]+$/.test(apiKey) &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderAddress) &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.ADMIN_EMAIL || '') &&
        !senderAddress.includes('your-verified-domain') &&
        !process.env.ADMIN_EMAIL?.includes('example.com')
    );
}

async function sendEmail({ to, subject, html, replyTo, idempotencyKey }) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), EMAIL_API_TIMEOUT_MS);

    try {
        const response = await fetch(EMAIL_API_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
                'Content-Type': 'application/json',
                'Idempotency-Key': idempotencyKey
            },
            body: JSON.stringify({
                from: process.env.EMAIL_FROM,
                to: [to],
                subject,
                html,
                ...(replyTo ? { reply_to: replyTo } : {})
            }),
            signal: controller.signal
        });

        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.id) {
            const providerCode = result?.name || result?.code;
            const retryable = response.status === 429 ||
                response.status >= 500 ||
                providerCode === 'concurrent_idempotent_requests';
            const error = new Error(
                response.status === 401 || response.status === 403
                    ? 'Email delivery is not configured correctly. Please try again later.'
                    : response.status === 429
                        ? 'The email service is temporarily rate-limited. Please try again shortly.'
                        : response.status === 409
                            ? 'This message is still being processed. Retry shortly to check its status.'
                            : 'The email service did not accept your message. Please try again.'
            );
            error.status = response.status === 401 || response.status === 403 || response.status === 429
                ? 503
                : response.status === 409
                    ? 409
                    : response.status >= 500
                        ? 502
                        : 422;
            error.providerStatus = response.status;
            error.providerCode = providerCode;
            error.retryable = retryable;
            throw error;
        }

        return result.id;
    } catch (error) {
        if (error.name === 'AbortError') {
            const timeoutError = new Error('The email service timed out. Retry using the same form contents.');
            timeoutError.status = 504;
            timeoutError.retryable = true;
            throw timeoutError;
        }
        if (error instanceof TypeError) {
            const networkError = new Error('The email service is temporarily unreachable. Please retry shortly.');
            networkError.status = 502;
            networkError.retryable = true;
            throw networkError;
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}

function submissionMatches(contact, fields) {
    return contact.name === fields.name &&
        contact.email.toLowerCase() === fields.email.toLowerCase() &&
        contact.subject === fields.subject &&
        contact.message === fields.message;
}

function sendAcceptedResponse(res, name, statusCode = 200) {
    return res.status(statusCode).json({
        success: true,
        message: `Your message was accepted for delivery, ${name}.`
    });
}

// @route   POST /api/contact
// @desc    Save and submit a contact message through the HTTPS email API
// @access  Public
exports.submitContact = async (req, res) => {
    const fields = {
        name: typeof req.body?.name === 'string' ? req.body.name.trim() : '',
        email: typeof req.body?.email === 'string' ? req.body.email.trim() : '',
        subject: typeof req.body?.subject === 'string' ? req.body.subject.trim() : '',
        message: typeof req.body?.message === 'string' ? req.body.message.trim() : ''
    };

    if (!fields.name || !fields.email || !fields.subject || !fields.message) {
        return res.status(400).json({ error: 'All fields are required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (fields.name.length > 100 || fields.subject.length > 200 || fields.message.length < 10 || fields.message.length > 5000) {
        return res.status(400).json({ error: 'Please check the length of your name, subject, or message.' });
    }

    const submissionId = req.get('Idempotency-Key')?.trim();
    if (!submissionId || submissionId.length > 200 || !/^[\w-]+$/.test(submissionId)) {
        return res.status(400).json({ error: 'A valid submission ID is required. Please try submitting again.' });
    }

    if (!emailConfigurationIsReady()) {
        return res.status(503).json({
            error: 'The email service is not configured. Please try again later.'
        });
    }

    if (Contact.db.readyState !== 1) {
        return res.status(503).json({
            error: 'Message storage is temporarily unavailable. Please retry shortly.'
        });
    }

    try {
        let contact = await Contact.findOne({ submissionId });
        if (contact) {
            if (!submissionMatches(contact, fields)) {
                return res.status(409).json({
                    error: 'This retry key is already associated with a different message. Please edit the form and submit again.'
                });
            }
            if (contact.deliveryStatus === 'sent') {
                return sendAcceptedResponse(res, fields.name);
            }

            if (contact.deliveryStatus === 'failed') {
                contact = await Contact.findOneAndUpdate(
                    { _id: contact._id, deliveryStatus: 'failed' },
                    { $set: { deliveryStatus: 'pending' } },
                    { new: true }
                );
                if (!contact) {
                    return res.status(409).json({
                        error: 'This message is still being processed. Retry shortly to check its status.'
                    });
                }
            }
        } else {
            try {
                contact = await Contact.create({
                    ...fields,
                    submissionId,
                    deliveryStatus: 'pending'
                });
            } catch (createError) {
                if (createError.code !== 11000) throw createError;
                contact = await Contact.findOne({ submissionId });
                if (!contact) {
                    return res.status(409).json({
                        error: 'This message is already being processed. Retry shortly to check its status.'
                    });
                }
                if (!submissionMatches(contact, fields)) {
                    return res.status(409).json({
                        error: 'This retry key is already associated with a different message. Please edit the form and submit again.'
                    });
                }
                if (contact.deliveryStatus === 'sent') {
                    return sendAcceptedResponse(res, fields.name);
                }
                if (contact.deliveryStatus === 'failed') {
                    contact = await Contact.findOneAndUpdate(
                        { _id: contact._id, deliveryStatus: 'failed' },
                        { $set: { deliveryStatus: 'pending' } },
                        { new: true }
                    );
                    if (!contact) {
                        return res.status(409).json({
                            error: 'This message is still being processed. Retry shortly to check its status.'
                        });
                    }
                }
            }
        }

        const safeName = escapeHtml(fields.name);
        const safeEmail = escapeHtml(fields.email);
        const safeSubject = escapeHtml(fields.subject);
        const safeMessage = escapeHtml(fields.message).replace(/\n/g, '<br>');
        const emailSubject = `New Portfolio Contact: ${fields.subject.replace(/[\r\n]+/g, ' ').slice(0, 200)}`;

        let providerMessageId;
        try {
            providerMessageId = await sendEmail({
                to: process.env.ADMIN_EMAIL,
                subject: emailSubject,
                replyTo: fields.email,
                idempotencyKey: `${submissionId}-admin`,
                html: `
                    <h2>New Contact Message</h2>
                    <p><strong>From:</strong> ${safeName} (${safeEmail})</p>
                    <p><strong>Subject:</strong> ${safeSubject}</p>
                    <p><strong>Message:</strong></p>
                    <p>${safeMessage}</p>
                    <p style="color:#999;font-size:12px;margin-top:20px;">Received on: ${new Date().toISOString()}</p>
                `
            });
        } catch (emailError) {
            await Contact.updateOne(
                { _id: contact._id },
                { $set: { deliveryStatus: emailError.retryable ? 'pending' : 'failed' } }
            ).catch(() => {});
            console.error('Contact email delivery failed:', emailError.providerStatus || emailError.providerCode || emailError.name);
            return res.status(emailError.status || 502).json({ error: emailError.message });
        }

        await Contact.updateOne(
            { _id: contact._id },
            {
                $set: {
                    deliveryStatus: 'sent',
                    providerMessageId,
                    deliveredAt: new Date()
                }
            }
        );

        const response = sendAcceptedResponse(res, fields.name, 201);

        try {
            await sendEmail({
                to: fields.email,
                subject: 'Thank you for contacting me!',
                idempotencyKey: `${submissionId}-confirmation`,
                html: `
                    <h2>Message Received</h2>
                    <p>Thank you for reaching out, ${safeName}!</p>
                    <p>I have received your message and will get back to you as soon as possible.</p>
                    <p style="margin-top:20px;"><strong>Your message:</strong></p>
                    <p>${safeMessage}</p>
                    <p style="color:#999;font-size:12px;margin-top:20px;border-top:1px solid #ccc;padding-top:10px;">Best regards</p>
                `
            });
        } catch (error) {
            console.error('Contact confirmation email failed:', error.providerStatus || error.providerCode || error.name);
        }

        return response;
    } catch (error) {
        console.error('Contact submission failed:', error.name || 'UnknownError');
        return res.status(500).json({ error: 'The message could not be submitted. Please retry.' });
    }
};

// @route   GET /api/contact
// @desc    Get all contact messages (for admin)
// @access  Public (can be protected later)
exports.getAllMessages = async (req, res) => {
    try {
        if (Contact.db.readyState !== 1) {
            return res.status(503).json({ error: 'Message storage is temporarily unavailable.' });
        }
        const messages = await Contact.find().sort({ createdAt: -1 });
        return res.json({ count: messages.length, messages });
    } catch (error) {
        console.error('Contact list failed:', error.name || 'UnknownError');
        return res.status(500).json({ error: 'Unable to load contact messages.' });
    }
};

exports.emailConfigurationIsReady = emailConfigurationIsReady;
