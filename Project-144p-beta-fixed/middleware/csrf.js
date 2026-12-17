const { randomBytes, timingSafeEqual } = require('node:crypto');

function createCsrfToken(request) {
    if (!request.session.csrfToken) {
        request.session.csrfToken = randomBytes(32).toString('hex');
    }

    return request.session.csrfToken;
}

function verifyCsrf(request, response, next) {
    const token = request.get('x-csrf-token');
    const expected = request.session.csrfToken;

    if (!token || !expected) {
        return response.status(403).json({ message: 'Sesi keamanan tidak valid. Muat ulang halaman.' });
    }

    const received = Buffer.from(token);
    const stored = Buffer.from(expected);
    if (received.length !== stored.length || !timingSafeEqual(received, stored)) {
        return response.status(403).json({ message: 'Sesi keamanan tidak valid. Muat ulang halaman.' });
    }

    const fetchSite = request.get('sec-fetch-site');
    if (fetchSite === 'cross-site') {
        return response.status(403).json({ message: 'Permintaan lintas situs ditolak.' });
    }

    const origin = request.get('origin');
    if (origin) {
        try {
            const requestOrigin = new URL(`${request.protocol}://${request.get('host')}`).origin;
            if (new URL(origin).origin !== requestOrigin) {
                return response.status(403).json({ message: 'Permintaan lintas situs ditolak.' });
            }
        } catch {
            return response.status(403).json({ message: 'Asal permintaan tidak valid.' });
        }
    }

    return next();
}

module.exports = { createCsrfToken, verifyCsrf };
