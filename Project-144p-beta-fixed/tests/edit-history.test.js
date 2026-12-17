const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef0123456789abcdef';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { app, configureApp } = require('../server');
const User = require('../models/User');
const EditHistory = require('../models/EditHistory');

const testPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);
const testJpeg = Buffer.from([0xff, 0xd8, 0xff, 0x01, 0xd9]);
const settings = {
    quality: 42,
    saturation: 125,
    hue: 18,
    rotation: 90,
    flipHorizontal: -1,
    flipVertical: 1,
    cropAspect: 'square',
    cropZoom: 1.5,
    cropOffsetX: 12,
    cropOffsetY: -8,
    upscale: 2,
    caption: '',
    captionSize: 96,
    text: '',
    textPosition: 'center',
    textColor: '#ffffff',
    textSize: 48,
    textApplied: true,
};

let mongo;
let server;
let baseUrl;

function createClient() {
    let cookie = '';
    let csrfToken = '';

    async function request(method, route, { body, headers = {} } = {}) {
        const requestHeaders = { Accept: 'application/json', Origin: baseUrl, ...headers };
        if (cookie) {
            requestHeaders.Cookie = cookie;
        }
        if (csrfToken && !Object.hasOwn(requestHeaders, 'X-CSRF-Token')) {
            requestHeaders['X-CSRF-Token'] = csrfToken;
        }
        if (body !== undefined && !requestHeaders['Content-Type']) {
            requestHeaders['Content-Type'] = 'application/json';
        }

        const response = await fetch(baseUrl + route, {
            method,
            headers: requestHeaders,
            body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
        });
        const setCookie = response.headers.get('set-cookie');
        if (setCookie) {
            cookie = /^144p\.sid=;/.test(setCookie) ? '' : setCookie.split(';')[0];
        }

        const contentType = response.headers.get('content-type') || '';
        const result = contentType.includes('application/json')
            ? await response.json()
            : Buffer.from(await response.arrayBuffer());
        return { status: response.status, result, headers: response.headers };
    }

    return {
        request,
        async init() {
            const response = await request('GET', '/api/auth/me');
            csrfToken = response.result.csrfToken;
            return response;
        },
        async login(email) {
            const response = await request('POST', '/api/auth/login', {
                body: { email, password: 'testing-password-144p' },
            });
            assert.equal(response.status, 200);
            await this.init();
        },
        async upload(kind, image = testPng) {
            return request('POST', `/api/edit-history/assets/${kind}`, {
                body: image,
                headers: { 'Content-Type': kind === 'result' ? 'image/jpeg' : 'image/png' },
            });
        },
        async createProject() {
            const source = await this.upload('source');
            const thumbnail = await this.upload('thumbnail');
            const result = await this.upload('result', testJpeg);
            assert.equal(source.status, 201);
            assert.equal(thumbnail.status, 201);
            assert.equal(result.status, 201);
            return request('POST', '/api/edit-history', {
                body: {
                    projectName: 'Proyek Uji',
                    sourceFilename: 'gambar.png',
                    sourceAssetId: source.result.assetId,
                    thumbnailAssetId: thumbnail.result.assetId,
                    resultAssetId: result.result.assetId,
                    settings,
                },
            });
        },
    };
}

before(async () => {
    mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
    await mongoose.connect(mongo.getUri());
    configureApp();
    await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const password = await bcrypt.hash('testing-password-144p', 4);
    await User.create([
        { name: 'Pengguna A', email: 'history-a@example.com', password },
        { name: 'Pengguna B', email: 'history-b@example.com', password },
    ]);
});

after(async () => {
    if (server) {
        await new Promise((resolve) => server.close(resolve));
    }
    if (mongoose.connection.readyState) {
        await mongoose.disconnect();
    }
    if (mongo) {
        await mongo.stop();
    }
});

test('riwayat dan berkas privat menolak pengguna yang belum masuk', async () => {
    const client = createClient();
    await client.init();

    const list = await client.request('GET', '/api/edit-history');
    assert.equal(list.status, 401);
    const upload = await client.upload('source');
    assert.equal(upload.status, 401);
    const page = await fetch(baseUrl + '/riwayat.html', { redirect: 'manual' });
    assert.equal(page.status, 302);
    assert.equal(page.headers.get('location'), '/login.html');
});

test('riwayat tersimpan lintas sesi, hanya pemilik dapat mengakses, memperbarui, dan menghapus', async () => {
    const owner = createClient();
    await owner.init();
    await owner.login('history-a@example.com');

    const created = await owner.createProject();
    assert.equal(created.status, 201);
    const projectId = created.result.entry.id;

    const firstList = await owner.request('GET', '/api/edit-history');
    assert.equal(firstList.status, 200);
    assert.equal(firstList.result.entries.length, 1);
    assert.equal(firstList.result.entries[0].status, 'saved');

    const details = await owner.request('GET', `/api/edit-history/${projectId}`);
    assert.equal(details.status, 200);
    assert.deepEqual(details.result.entry.settings, settings);
    const source = await owner.request('GET', `/api/edit-history/${projectId}/source`);
    assert.equal(source.status, 200);
    assert.deepEqual(source.result, testPng);
    const resultImage = await owner.request('GET', `/api/edit-history/${projectId}/result`);
    assert.equal(resultImage.status, 200);
    assert.deepEqual(resultImage.result, testJpeg);

    const outsider = createClient();
    await outsider.init();
    await outsider.login('history-b@example.com');
    assert.deepEqual((await outsider.request('GET', '/api/edit-history')).result.entries, []);
    assert.equal((await outsider.request('GET', `/api/edit-history/${projectId}`)).status, 404);
    assert.equal((await outsider.request('GET', `/api/edit-history/${projectId}/source`)).status, 404);
    assert.equal((await outsider.request('GET', `/api/edit-history/${projectId}/result`)).status, 404);
    assert.equal((await outsider.request('DELETE', `/api/edit-history/${projectId}`)).status, 404);

    await owner.request('POST', '/api/auth/logout');
    await owner.init();
    await owner.login('history-a@example.com');
    const afterLogin = await owner.request('GET', '/api/edit-history');
    assert.equal(afterLogin.result.entries.length, 1);

    const replacementThumbnail = await owner.upload('thumbnail');
    const replacementResult = await owner.upload('result', testJpeg);
    const updated = await owner.request('PUT', `/api/edit-history/${projectId}`, {
        body: {
            projectName: 'Proyek Uji',
            sourceFilename: 'gambar.png',
            thumbnailAssetId: replacementThumbnail.result.assetId,
            resultAssetId: replacementResult.result.assetId,
            settings: { ...settings, rotation: 180 },
        },
    });
    assert.equal(updated.status, 200);
    assert.equal((await EditHistory.findById(projectId)).settings.rotation, 180);

    assert.equal((await outsider.request('DELETE', `/api/edit-history/${projectId}`)).status, 404);
    const removed = await owner.request('DELETE', `/api/edit-history/${projectId}`);
    assert.equal(removed.status, 200);
    assert.deepEqual((await owner.request('GET', '/api/edit-history')).result.entries, []);
    assert.equal((await owner.request('GET', `/api/edit-history/${projectId}/source`)).status, 404);
});

test('endpoint menolak CSRF dan konfigurasi proyek yang tidak valid', async () => {
    const client = createClient();
    await client.init();
    await client.login('history-a@example.com');

    const withoutCsrf = await client.request('POST', '/api/edit-history', {
        body: {},
        headers: { 'X-CSRF-Token': '' },
    });
    assert.equal(withoutCsrf.status, 403);

    const invalid = await client.request('POST', '/api/edit-history', {
        body: { projectName: 'invalid', settings: { quality: 999 } },
    });
    assert.equal(invalid.status, 400);
});
