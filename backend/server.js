require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { emailConfigurationIsReady } = require('./controllers/contactController');

const app = express();

app.use(cors());
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: true }));

if (process.env.MONGODB_URI) {
    mongoose.connect(process.env.MONGODB_URI, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 5000,
        socketTimeoutMS: 10000
    })
        .then(() => console.log('MongoDB connected'))
        .catch(error => console.error('MongoDB connection failed:', error.name || 'UnknownError'));
} else {
    console.error('MongoDB connection unavailable: MONGODB_URI is not configured.');
}

app.use('/api/contact', require('./routes/contact'));

app.get('/api/health', (req, res) => {
    const databaseReady = mongoose.connection.readyState === 1;
    const emailReady = emailConfigurationIsReady();
    const ready = databaseReady && emailReady;

    res.status(ready ? 200 : 503).json({
        status: ready ? 'ready' : 'not_ready',
        database: databaseReady ? 'connected' : 'unavailable',
        emailProvider: 'resend',
        emailConfigured: emailReady
    });
});

app.use((err, req, res, next) => {
    console.error('Request handling failed:', err.name || 'UnknownError');
    res.status(err.status || 500).json({ error: 'The request could not be completed.' });
});

app.use((req, res) => {
    res.status(404).json({ error: 'Route not found.' });
});

const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on port ${PORT}`);
});
server.on('error', error => {
    console.error('HTTP server failed to start:', error.code || error.name || 'UnknownError');
    process.exitCode = 1;
});
