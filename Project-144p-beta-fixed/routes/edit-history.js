const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Router, raw } = require('express');
const mongoose = require('mongoose');
const EditHistory = require('../models/EditHistory');
const { verifyCsrf } = require('../middleware/csrf');
const { requireAuthenticated } = require('../middleware/require-auth');

const router = Router();
const storageRoot = path.join(__dirname, '..', 'data', 'edit-history');
const assetTypes = {
    'image/jpeg': { extension: 'jpg', signature: (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
    'image/png': { extension: 'png', signature: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
    'image/webp': { extension: 'webp', signature: (buffer) => buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP' },
};
const assetIdPattern = /^[a-f0-9-]{36}\.(?:jpg|png|webp)$/u;

router.use(requireAuthenticated);

function isValidAssetId(assetId) {
    return typeof assetId === 'string' && assetIdPattern.test(assetId);
}

function assetPath(userId, assetId) {
    if (!isValidAssetId(assetId)) {
        return null;
    }
    return path.join(storageRoot, userId, assetId);
}

function validText(value, maxLength) {
    return typeof value === 'string'
        && value.trim().length > 0
        && value.trim().length <= maxLength
        && !/[\u0000-\u001f\u007f]/u.test(value);
}

function validateSettings(settings) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
        return false;
    }

    const numberInRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
    return numberInRange(settings.quality, 0, 100)
        && numberInRange(settings.saturation, 0, 200)
        && numberInRange(settings.hue, 0, 360)
        && [0, 90, 180, 270].includes(settings.rotation)
        && [-1, 1].includes(settings.flipHorizontal)
        && [-1, 1].includes(settings.flipVertical)
        && ['original', 'square', '3:4', '9:16'].includes(settings.cropAspect)
        && numberInRange(settings.cropZoom, 1, 4)
        && numberInRange(settings.cropOffsetX, -100000, 100000)
        && numberInRange(settings.cropOffsetY, -100000, 100000)
        && [1, 2, 4, 8].includes(settings.upscale)
        && validTextAllowEmpty(settings.caption, 160)
        && numberInRange(settings.captionSize, 24, 180)
        && validTextAllowEmpty(settings.text, 80)
        && ['top', 'center', 'bottom'].includes(settings.textPosition)
        && /^#[0-9a-f]{6}$/iu.test(settings.textColor)
        && numberInRange(settings.textSize, 24, 180)
        && typeof settings.textApplied === 'boolean';
}

function validTextAllowEmpty(value, maxLength) {
    return typeof value === 'string'
        && value.length <= maxLength
        && !/[\u0000-\u001f\u007f]/u.test(value);
}

function validateProjectBody(body, { creating = false } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)
        || !validText(body.projectName, 120)
        || !validText(body.sourceFilename, 180)
        || !validateSettings(body.settings)
        || !isValidAssetId(body.thumbnailAssetId)
        || !/^[a-f0-9-]{36}\.jpg$/u.test(body.resultAssetId)
        || body.thumbnailAssetId === body.resultAssetId
        || (creating && !isValidAssetId(body.sourceAssetId))) {
        return false;
    }
    return true;
}

async function ensureOwnedAsset(userId, assetId, requiredType) {
    const filePath = assetPath(userId, assetId);
    if (!filePath || (requiredType && !assetId.endsWith(`.${assetTypes[requiredType].extension}`))) {
        return false;
    }

    try {
        const stats = await fs.stat(filePath);
        return stats.isFile() && stats.size > 0;
    } catch (error) {
        if (error.code === 'ENOENT') {
            return false;
        }
        throw error;
    }
}

function sendAsset(request, response, next, assetId) {
    const filePath = assetPath(request.session.user.id, assetId);
    if (!filePath) {
        return response.status(404).json({ message: 'Berkas tidak ditemukan.' });
    }

    const extension = path.extname(assetId);
    const mimeType = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[extension];
    response.set('Content-Type', mimeType);
    response.set('Content-Disposition', 'inline');
    response.set('Cache-Control', 'private, no-store');
    return response.sendFile(filePath, (error) => {
        if (error) {
            next(error);
        }
    });
}

router.post(
    '/assets/:kind',
    verifyCsrf,
    (request, response, next) => {
        if (!['source', 'thumbnail', 'result'].includes(request.params.kind)) {
            return response.status(400).json({ message: 'Jenis berkas tidak valid.' });
        }
        return expressRawImage(request, response, next);
    },
    async (request, response) => {
        const mimeType = request.get('content-type');
        const assetType = assetTypes[mimeType];
        const image = request.body;
        const isThumbnail = request.params.kind === 'thumbnail';
        const isResult = request.params.kind === 'result';
        const maxThumbnailBytes = 200 * 1024;
        if (!assetType || !Buffer.isBuffer(image) || image.length === 0
            || (isThumbnail && image.length > maxThumbnailBytes)
            || (isResult && mimeType !== 'image/jpeg')
            || !assetType.signature(image)) {
            return response.status(400).json({ message: 'Berkas gambar tidak valid atau terlalu besar.' });
        }

        const userId = request.session.user.id;
        const assetId = `${randomUUID()}.${assetType.extension}`;
        const userStorage = path.join(storageRoot, userId);
        await fs.mkdir(userStorage, { recursive: true });
        await fs.writeFile(path.join(userStorage, assetId), image, { flag: 'wx', mode: 0o600 });
        return response.status(201).json({ assetId, mimeType });
    }
);

function expressRawImage(request, response, next) {
    return raw({
        type: Object.keys(assetTypes),
        limit: '20mb',
    })(request, response, next);
}

router.delete('/assets/:assetId', verifyCsrf, async (request, response) => {
    const filePath = assetPath(request.session.user.id, request.params.assetId);
    if (!filePath) {
        return response.status(400).json({ message: 'Referensi berkas tidak valid.' });
    }

    const referenced = await EditHistory.exists({
        userId: request.session.user.id,
        $or: [
            { sourceAssetId: request.params.assetId },
            { thumbnailAssetId: request.params.assetId },
            { resultAssetId: request.params.assetId },
        ],
    });
    if (referenced) {
        return response.status(409).json({ message: 'Berkas sedang digunakan oleh riwayat edit.' });
    }

    try {
        await fs.unlink(filePath);
    } catch (error) {
        if (error.code !== 'ENOENT') {
            throw error;
        }
    }
    return response.json({ message: 'Berkas sementara dihapus.' });
});

router.get('/', async (request, response) => {
    const entries = await EditHistory.find({ userId: request.session.user.id })
        .sort({ updatedAt: -1 })
        .limit(100)
        .select('_id projectName sourceFilename sourceAssetId thumbnailAssetId sourceMime format status createdAt updatedAt')
        .lean();

    return response.json({
        entries: entries.map((entry) => ({
            ...entry,
            thumbnailUrl: `/api/edit-history/${entry._id}/thumbnail`,
        })),
    });
});

router.post('/', verifyCsrf, async (request, response) => {
    if (!validateProjectBody(request.body, { creating: true })) {
        return response.status(400).json({ message: 'Data proyek edit tidak valid.' });
    }

    const { sourceAssetId, thumbnailAssetId } = request.body;
    if (new Set([sourceAssetId, thumbnailAssetId, request.body.resultAssetId]).size !== 3) {
        return response.status(400).json({ message: 'Referensi berkas proyek harus unik.' });
    }
    const userId = request.session.user.id;
    const ownedAssets = await Promise.all([
        ensureOwnedAsset(userId, sourceAssetId),
        ensureOwnedAsset(userId, thumbnailAssetId),
        ensureOwnedAsset(userId, request.body.resultAssetId, 'image/jpeg'),
    ]);
    if (!ownedAssets.every(Boolean)) {
        return response.status(400).json({ message: 'Berkas proyek tidak ditemukan.' });
    }
    const reusedAsset = await EditHistory.exists({
        userId,
        $or: [
            { sourceAssetId: { $in: [sourceAssetId, thumbnailAssetId, request.body.resultAssetId] } },
            { thumbnailAssetId: { $in: [sourceAssetId, thumbnailAssetId, request.body.resultAssetId] } },
            { resultAssetId: { $in: [sourceAssetId, thumbnailAssetId, request.body.resultAssetId] } },
        ],
    });
    if (reusedAsset) {
        return response.status(400).json({ message: 'Berkas proyek sudah digunakan.' });
    }

    const sourceMime = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(sourceAssetId)];
    const entry = await EditHistory.create({
        userId,
        projectName: request.body.projectName.trim(),
        sourceFilename: request.body.sourceFilename.trim(),
        sourceAssetId,
        thumbnailAssetId,
        resultAssetId: request.body.resultAssetId,
        sourceMime,
        format: 'jpeg',
        status: 'saved',
        settings: request.body.settings,
    });
    return response.status(201).json({ entry: { id: entry.id, projectName: entry.projectName, status: entry.status } });
});

router.get('/:id', async (request, response) => {
    if (!mongoose.isValidObjectId(request.params.id)) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    const entry = await EditHistory.findOne({ _id: request.params.id, userId: request.session.user.id }).lean();
    if (!entry) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    return response.json({ entry: { ...entry, id: String(entry._id) } });
});

router.get('/:id/thumbnail', async (request, response, next) => {
    if (!mongoose.isValidObjectId(request.params.id)) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    const entry = await EditHistory.findOne({ _id: request.params.id, userId: request.session.user.id })
        .select('thumbnailAssetId')
        .lean();
    if (!entry) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    return sendAsset(request, response, next, entry.thumbnailAssetId);
});

router.get('/:id/source', async (request, response, next) => {
    if (!mongoose.isValidObjectId(request.params.id)) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    const entry = await EditHistory.findOne({ _id: request.params.id, userId: request.session.user.id })
        .select('sourceAssetId')
        .lean();
    if (!entry) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    return sendAsset(request, response, next, entry.sourceAssetId);
});

router.get('/:id/result', async (request, response, next) => {
    if (!mongoose.isValidObjectId(request.params.id)) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    const entry = await EditHistory.findOne({ _id: request.params.id, userId: request.session.user.id })
        .select('resultAssetId')
        .lean();
    if (!entry) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    return sendAsset(request, response, next, entry.resultAssetId);
});

router.put('/:id', verifyCsrf, async (request, response) => {
    if (!mongoose.isValidObjectId(request.params.id)) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    if (!validateProjectBody(request.body)) {
        return response.status(400).json({ message: 'Data proyek edit tidak valid.' });
    }

    const userId = request.session.user.id;
    const assetsExist = await Promise.all([
        ensureOwnedAsset(userId, request.body.thumbnailAssetId),
        ensureOwnedAsset(userId, request.body.resultAssetId, 'image/jpeg'),
    ]);
    if (!assetsExist.every(Boolean)) {
        return response.status(400).json({ message: 'Berkas hasil proyek tidak ditemukan.' });
    }

    const entry = await EditHistory.findOne({ _id: request.params.id, userId });
    if (!entry) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    if (new Set([entry.sourceAssetId, request.body.thumbnailAssetId, request.body.resultAssetId]).size !== 3) {
        return response.status(400).json({ message: 'Referensi berkas proyek harus unik.' });
    }
    const reusedAsset = await EditHistory.exists({
        _id: { $ne: entry._id },
        userId,
        $or: [
            { sourceAssetId: { $in: [request.body.thumbnailAssetId, request.body.resultAssetId] } },
            { thumbnailAssetId: { $in: [request.body.thumbnailAssetId, request.body.resultAssetId] } },
            { resultAssetId: { $in: [request.body.thumbnailAssetId, request.body.resultAssetId] } },
        ],
    });
    if (reusedAsset) {
        return response.status(400).json({ message: 'Berkas proyek sudah digunakan.' });
    }
    const previousThumbnail = entry.thumbnailAssetId;
    const previousResult = entry.resultAssetId;
    entry.projectName = request.body.projectName.trim();
    entry.sourceFilename = request.body.sourceFilename.trim();
    entry.thumbnailAssetId = request.body.thumbnailAssetId;
    entry.resultAssetId = request.body.resultAssetId;
    entry.settings = request.body.settings;
    entry.status = 'saved';
    await entry.save();

    if (previousThumbnail !== entry.thumbnailAssetId) {
        await fs.unlink(assetPath(userId, previousThumbnail)).catch(ignoreMissingFile);
    }
    if (previousResult !== entry.resultAssetId) {
        await fs.unlink(assetPath(userId, previousResult)).catch(ignoreMissingFile);
    }
    return response.json({ entry: { id: entry.id, projectName: entry.projectName, status: entry.status } });
});

router.delete('/:id', verifyCsrf, async (request, response) => {
    if (!mongoose.isValidObjectId(request.params.id)) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }
    const entry = await EditHistory.findOneAndDelete({ _id: request.params.id, userId: request.session.user.id });
    if (!entry) {
        return response.status(404).json({ message: 'Riwayat edit tidak ditemukan.' });
    }

    const remainingReferences = await EditHistory.exists({
        userId: request.session.user.id,
        $or: [
            { sourceAssetId: entry.sourceAssetId },
            { thumbnailAssetId: entry.sourceAssetId },
            { sourceAssetId: entry.thumbnailAssetId },
            { resultAssetId: entry.sourceAssetId },
            { sourceAssetId: entry.resultAssetId },
            { thumbnailAssetId: entry.resultAssetId },
            { resultAssetId: entry.thumbnailAssetId },
            { resultAssetId: entry.resultAssetId },
            { thumbnailAssetId: entry.thumbnailAssetId },
        ],
    });
    if (!remainingReferences) {
        await Promise.all([entry.sourceAssetId, entry.thumbnailAssetId, entry.resultAssetId].map(async (assetId) => {
            try {
                await fs.unlink(assetPath(request.session.user.id, assetId));
            } catch (error) {
                ignoreMissingFile(error);
            }
        }));
    }

    return response.json({ message: 'Riwayat edit berhasil dihapus.' });
});

function ignoreMissingFile(error) {
    if (error.code !== 'ENOENT') {
        throw error;
    }
}

module.exports = router;
