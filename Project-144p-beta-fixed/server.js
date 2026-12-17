require('dotenv').config();

const path = require('node:path');
const express = require('express');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');
const mongoose = require('mongoose');
const { connectDatabase } = require('./config/db');
const authRoutes = require('./routes/auth');
const editHistoryRoutes = require('./routes/edit-history');

const app = express();
const port = Number(process.env.PORT) || 3000;
const sessionSecret = process.env.SESSION_SECRET;

const PAGES = {
    '/': 'index.html',
    '/index.html': 'index.html',
    '/login.html': 'login.html',
    '/register.html': 'register.html',
    '/forgot-password.html': 'forgot-password.html',
    '/reset-password.html': 'reset-password.html',
};

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
app.use((request, response, next) => {
    response.set('X-Content-Type-Options', 'nosniff');
    response.set('X-Frame-Options', 'SAMEORIGIN');
    response.set('Referrer-Policy', 'same-origin');
    next();
});
app.use(express.json({ limit: '12kb' }));
app.use('/api', (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
});

function configureApp() {
    app.use(session({
        name: '144p.sid',
        secret: sessionSecret,
        resave: false,
        saveUninitialized: false,
        store: MongoStore.create({
            client: mongoose.connection.getClient(),
            dbName: mongoose.connection.name,
            collectionName: 'sessions',
            ttl: 60 * 60 * 24,
        }),
        cookie: {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 1000 * 60 * 60 * 24,
        },
    }));

    app.use('/api/auth', authRoutes);
    app.use('/api/edit-history', editHistoryRoutes);

    app.get('/riwayat.html', (request, response) => {
        response.set('Cache-Control', 'no-store');
        if (!request.session.user) {
            return response.redirect('/login.html');
        }
        return response.sendFile(path.join(__dirname, 'riwayat.html'));
    });

    for (const [route, file] of Object.entries(PAGES)) {
        app.get(route, (request, response) => {
            response.set('Cache-Control', 'no-store');
            response.sendFile(path.join(__dirname, file));
        });
    }

    app.use('/assets', express.static(path.join(__dirname, 'assets'), { fallthrough: false }));
    app.use('/css-js', express.static(path.join(__dirname, 'css-js'), { fallthrough: false }));

    app.use((request, response) => {
        response.status(404).json({ message: 'Halaman tidak ditemukan.' });
    });

    app.use((error, request, response, next) => {
        if (response.headersSent) {
            return next(error);
        }

        if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
            return response.status(400).json({ message: 'Format JSON tidak valid.' });
        }

        if (error.status === 413) {
            return response.status(413).json({ message: 'Berkas gambar terlalu besar. Batas ukuran adalah 20 MB.' });
        }

        if (['MongoServerSelectionError', 'MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoTimeoutError'].includes(error.name)) {
            console.error('Database error:', error.name);
            return response.status(503).json({ message: 'Layanan database sedang tidak tersedia. Coba lagi beberapa saat.' });
        }

        console.error('Request error:', error.message);
        return response.status(500).json({ message: 'Terjadi kesalahan server.' });
    });
}

async function startServer() {
    if (!sessionSecret || Buffer.byteLength(sessionSecret) < 32 || sessionSecret.startsWith('replace-with-')) {
        throw new Error('SESSION_SECRET harus diatur ke nilai acak minimal 32 karakter. Buat nilai dengan crypto.randomBytes(32).toString("hex").');
    }

    await connectDatabase(process.env.MONGODB_URI);
    configureApp();

    return new Promise((resolve) => {
        const server = app.listen(port, () => {
            console.log(`144p tersedia di http://localhost:${port}`);
            resolve(server);
        });
    });
}

if (require.main === module) {
    startServer().catch((error) => {
        console.error(`Gagal menjalankan 144p: ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = { app, configureApp, startServer };
