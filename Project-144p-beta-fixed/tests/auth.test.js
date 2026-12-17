const { createHash } = require('node:crypto');
const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef0123456789abcdef';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { app, configureApp } = require('../server');
const mailer = require('../lib/mailer');
const User = require('../models/User');

let mongo;
let server;
let baseUrl;
const sentMail = [];

function createClient() {
    let cookie = '';
    let csrfToken = '';

    async function request(method, path, options = {}) {
        const headers = { Accept: 'application/json', Origin: baseUrl, ...(options.headers || {}) };
        if (cookie) {
            headers.Cookie = cookie;
        }
        if (options.body !== undefined) {
            headers['Content-Type'] = 'application/json';
        }
        if (options.csrfToken) {
            headers['X-CSRF-Token'] = options.csrfToken;
        }

        const response = await fetch(baseUrl + path, {
            method,
            headers,
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        });

        const setCookie = response.headers.get('set-cookie');
        if (setCookie) {
            if (/^144p\.sid=;/.test(setCookie)) {
                cookie = '';
            } else {
                cookie = setCookie.split(';')[0];
            }
        }

        let json = null;
        try {
            json = await response.json();
        } catch {
            json = null;
        }
        return { status: response.status, json, headers: response.headers };
    }

    return {
        request,
        get cookie() { return cookie; },
        get csrfToken() { return csrfToken; },
        async init() {
            const result = await request('GET', '/api/auth/me');
            csrfToken = result.json.csrfToken;
            return result;
        },
        async submit(path, body, extraHeaders = {}) {
            return request('POST', path, { body, csrfToken, headers: extraHeaders });
        },
    };
}

before(async () => {
    mailer.sendPasswordResetEmail = async (payload) => {
        sentMail.push(payload);
        return { sent: true };
    };

    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    configureApp();
    await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
});

const baseUser = {
    name: 'Pengguna 144p',
    email: 'user@example.com',
    password: 'password-lama-123',
    confirmPassword: 'password-lama-123',
};

test('GET /api/auth/me returns JSON with csrf token and session cookie', async () => {
    const client = createClient();
    const result = await client.init();
    assert.equal(result.status, 200);
    assert.equal(result.json.authenticated, false);
    assert.equal(result.json.user, null);
    assert.match(result.json.csrfToken, /^[a-f0-9]{64}$/);
    assert.match(client.cookie, /^144p\.sid=/);
});

test('POST /api/auth/register rejects missing or wrong CSRF token and cross-origin requests', async () => {
    const client = createClient();
    await client.init();

    const withoutToken = await client.request('POST', '/api/auth/register', { body: baseUser, headers: { Origin: baseUrl } });
    assert.equal(withoutToken.status, 403);

    const wrongToken = await client.request('POST', '/api/auth/register', { body: baseUser, csrfToken: 'f'.repeat(64) });
    assert.equal(wrongToken.status, 403);

    const crossOrigin = await client.submit('/api/auth/register', baseUser, { Origin: 'http://evil.example' });
    assert.equal(crossOrigin.status, 403);
});

test('POST /api/auth/register rejects invalid data with clear messages', async () => {
    const client = createClient();
    await client.init();
    const result = await client.submit('/api/auth/register', {
        name: '',
        email: 'bukan-email',
        password: 'pendek',
        confirmPassword: 'beda',
    });
    assert.equal(result.status, 400);
    assert.equal(result.json.errors.length, 4);
    assert.match(result.json.message, /Nama wajib diisi/);
});

test('POST /api/auth/register creates user with bcrypt hash and normalized email', async () => {
    const client = createClient();
    await client.init();
    const result = await client.submit('/api/auth/register', { ...baseUser, email: '  USER@Example.com ' });
    assert.equal(result.status, 201);
    assert.equal(result.json.user.email, 'user@example.com');
    assert.equal(result.json.user.password, undefined);

    const stored = await User.findOne({ email: 'user@example.com' }).select('+password');
    assert.ok(stored);
    assert.notEqual(stored.password, baseUser.password);
    assert.match(stored.password, /^\$2[aby]\$/);
    assert.equal(await bcrypt.compare(baseUser.password, stored.password), true);
});

test('POST /api/auth/register rejects duplicate email', async () => {
    const client = createClient();
    await client.init();
    const result = await client.submit('/api/auth/register', baseUser);
    assert.equal(result.status, 409);
    assert.equal(result.json.message, 'Email tersebut sudah terdaftar.');
});

test('POST /api/auth/login rejects wrong password and unknown email', async () => {
    const client = createClient();
    await client.init();
    const wrong = await client.submit('/api/auth/login', { email: baseUser.email, password: 'salah-password' });
    assert.equal(wrong.status, 401);
    const unknown = await client.submit('/api/auth/login', { email: 'tidakada@example.com', password: 'salah-password' });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.json.message, wrong.json.message);
});

test('login creates a fresh session, logout destroys it', async () => {
    const client = createClient();
    await client.init();
    const beforeLogin = client.cookie;

    const login = await client.submit('/api/auth/login', { email: baseUser.email, password: baseUser.password });
    assert.equal(login.status, 200);
    assert.equal(login.json.user.email, baseUser.email);
    assert.notEqual(client.cookie, beforeLogin, 'session ID must be regenerated after login');

    const me = await client.init();
    assert.equal(me.json.authenticated, true);
    assert.equal(me.json.user.name, baseUser.name);

    const logout = await client.submit('/api/auth/logout', undefined);
    assert.equal(logout.status, 200);
    assert.equal(client.cookie, '', 'session cookie must be cleared');

    const afterLogout = await client.request('GET', '/api/auth/me');
    assert.equal(afterLogout.json.authenticated, false);
});

test('forgot password stores only token hash and sends reset link for existing email', async () => {
    const client = createClient();
    await client.init();
    const before = sentMail.length;
    const result = await client.submit('/api/auth/forgot-password', { email: baseUser.email });
    assert.equal(result.status, 200);
    assert.match(result.json.message, /Jika email tersebut terdaftar/);

    assert.equal(sentMail.length, before + 1);
    const mail = sentMail[sentMail.length - 1];
    assert.equal(mail.to, baseUser.email);
    const match = mail.resetUrl.match(/\/reset-password\.html\?token=([a-f0-9]{64})$/);
    assert.ok(match, 'reset link must contain a 64 char hex token');
    const rawToken = match[1];

    const stored = await User.findOne({ email: baseUser.email }).select('+passwordResetTokenHash +passwordResetExpires');
    assert.notEqual(stored.passwordResetTokenHash, rawToken);
    assert.equal(stored.passwordResetTokenHash, createHash('sha256').update(rawToken).digest('hex'));
    const ttl = stored.passwordResetExpires.getTime() - Date.now();
    assert.ok(ttl > 14 * 60 * 1000 && ttl <= 15 * 60 * 1000, 'token must expire in about 15 minutes');
});

test('forgot password gives the same response for unknown email and sends no mail', async () => {
    const client = createClient();
    await client.init();
    const before = sentMail.length;
    const result = await client.submit('/api/auth/forgot-password', { email: 'tidakada@example.com' });
    assert.equal(result.status, 200);
    assert.match(result.json.message, /Jika email tersebut terdaftar/);
    assert.equal(sentMail.length, before);
});

test('reset password rejects wrong token and validates input', async () => {
    const client = createClient();
    await client.init();
    const invalidToken = await client.submit('/api/auth/reset-password', {
        token: 'bukan-token',
        password: 'password-baru-123',
        confirmPassword: 'password-baru-123',
    });
    assert.equal(invalidToken.status, 400);

    const shortPassword = await client.submit('/api/auth/reset-password', {
        token: 'a'.repeat(64),
        password: 'pendek',
        confirmPassword: 'pendek',
    });
    assert.equal(shortPassword.status, 400);

    const wrongToken = await client.submit('/api/auth/reset-password', {
        token: 'a'.repeat(64),
        password: 'password-baru-123',
        confirmPassword: 'password-baru-123',
    });
    assert.equal(wrongToken.status, 400);
    assert.match(wrongToken.json.message, /tidak valid atau sudah kedaluwarsa/);
});

test('valid reset token changes password once and is then invalidated', async () => {
    const client = createClient();
    await client.init();

    const before = sentMail.length;
    await client.submit('/api/auth/forgot-password', { email: baseUser.email });
    const resetUrl = sentMail[sentMail.length - 1].resetUrl;
    const token = resetUrl.match(/token=([a-f0-9]{64})$/)[1];
    assert.equal(sentMail.length, before + 1);

    const reset = await client.submit('/api/auth/reset-password', {
        token,
        password: 'password-baru-456',
        confirmPassword: 'password-baru-456',
    });
    assert.equal(reset.status, 200);

    const reuse = await client.submit('/api/auth/reset-password', {
        token,
        password: 'password-lain-789',
        confirmPassword: 'password-lain-789',
    });
    assert.equal(reuse.status, 400, 'token must work only once');

    const oldLogin = await client.submit('/api/auth/login', { email: baseUser.email, password: baseUser.password });
    assert.equal(oldLogin.status, 401);

    const newLogin = await client.submit('/api/auth/login', { email: baseUser.email, password: 'password-baru-456' });
    assert.equal(newLogin.status, 200);

    const stored = await User.findOne({ email: baseUser.email }).select('+passwordResetTokenHash +passwordResetExpires');
    assert.equal(stored.passwordResetTokenHash, undefined);
    assert.equal(stored.passwordResetExpires, undefined);
});

test('expired reset token is rejected', async () => {
    const client = createClient();
    await client.init();
    await client.submit('/api/auth/forgot-password', { email: baseUser.email });
    const resetUrl = sentMail[sentMail.length - 1].resetUrl;
    const token = resetUrl.match(/token=([a-f0-9]{64})$/)[1];

    await User.updateOne(
        { email: baseUser.email },
        { $set: { passwordResetExpires: new Date(Date.now() - 1000) } }
    );

    const result = await client.submit('/api/auth/reset-password', {
        token,
        password: 'password-kedaluwarsa-1',
        confirmPassword: 'password-kedaluwarsa-1',
    });
    assert.equal(result.status, 400);
    const stored = await User.findOne({ email: baseUser.email }).select('+password');
    assert.equal(await bcrypt.compare('password-baru-456', stored.password), true, 'password must not change');
});

test('login rate limit blocks repeated attempts', async () => {
    const client = createClient();
    await client.init();
    const statuses = [];
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const result = await client.submit('/api/auth/login', { email: baseUser.email, password: 'password-salah' });
        statuses.push(result.status);
    }
    assert.ok(statuses.includes(429), `expected HTTP 429 in ${statuses.join(',')}`);
});

test('auth pages are served and unknown API routes return JSON 404', async () => {
    for (const page of ['/login.html', '/register.html', '/forgot-password.html', '/reset-password.html']) {
        const response = await fetch(baseUrl + page);
        assert.equal(response.status, 200, page);
        const html = await response.text();
        assert.match(html, /css-js\/auth\.css/);
    }
    const missing = await fetch(baseUrl + '/api/tidak-ada');
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('content-type').includes('application/json'), true);
});
