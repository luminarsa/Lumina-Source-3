import { createServer } from 'node:http';
import VylaSDK from './src/sdk.js';

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.API_KEY || '';
// Only put providers here when you have permission to test/use them.
// Default is Cinezo; add other authorized source keys as a comma-separated list.
const BULK_ALLOWED_SOURCES = new Set(
    (process.env.BULK_ALLOWED_SOURCES || 'cinezo,arrowtv')
        .split(',')
        .map(value => value.trim().toLowerCase())
        .filter(Boolean)
);
function boundedInteger(value, fallback, min, max) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

const BULK_CONCURRENCY = boundedInteger(process.env.BULK_CONCURRENCY, 3, 1, 5);
const BULK_TIMEOUT_MS = boundedInteger(process.env.BULK_TIMEOUT_MS, 20000, 1000, 60000);

const sdk = new VylaSDK({
    tmdbApiKey: process.env.TMDB_API_KEY,
    febboxUiToken: process.env.FEBBOX_UI_TOKEN,
    penguManifest: process.env.PENGU_MANIFEST,
    flareSolverrUrl: process.env.FLARESOLVERR_URL,
});

function sendJson(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
    });
    res.end(body);
}

function authorized(req) {
    if (!API_KEY) return true; // Set API_KEY in Render before exposing this service.
    const bearer = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    return bearer === API_KEY || req.headers['x-api-key'] === API_KEY;
}

function positiveInteger(value, name) {
    if (!/^\d+$/.test(String(value || ''))) {
        const error = new Error(`${name} must be a positive integer`);
        error.status = 400;
        throw error;
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        const error = new Error(`${name} must be a positive integer`);
        error.status = 400;
        throw error;
    }
    return parsed;
}

function withTimeout(promise, timeoutMs) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Source timed out after ${timeoutMs}ms`)), timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function toStreamList(stream) {
    if (!stream) return [];
    if (Array.isArray(stream.allUrls) && stream.allUrls.length) return stream.allUrls;
    if (Array.isArray(stream.streams) && stream.streams.length) return stream.streams;
    return stream.url ? [stream] : [];
}

async function resolveBulkSource(source, tmdbId, season, episode, clientIP) {
    const startedAt = Date.now();
    try {
        const stream = await withTimeout(
            sdk.getStream(source.key, tmdbId, season, episode, clientIP),
            BULK_TIMEOUT_MS,
        );
        const streams = toStreamList(stream);
        if (!streams.length) {
            return {
                source: source.key,
                label: source.label,
                success: false,
                durationMs: Date.now() - startedAt,
                streams: [],
                error: 'No stream candidates returned',
            };
        }
        return {
            source: source.key,
            label: source.label,
            success: true,
            durationMs: Date.now() - startedAt,
            streams,
        };
    } catch (error) {
        return {
            source: source.key,
            label: source.label,
            success: false,
            durationMs: Date.now() - startedAt,
            streams: [],
            error: error.message || 'Source resolution failed',
        };
    }
}

async function resolveBulk(sources, tmdbId, season, episode, clientIP) {
    const results = new Array(sources.length);
    let nextIndex = 0;

    async function worker() {
        while (true) {
            const index = nextIndex++;
            if (index >= sources.length) return;
            results[index] = await resolveBulkSource(
                sources[index], tmdbId, season, episode, clientIP
            );
        }
    }

    const workerCount = Math.min(BULK_CONCURRENCY, sources.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    const successfulSources = results.filter(item => item.success).length;
    const uniqueStreamUrls = new Set(
        results.flatMap(item => item.streams.map(candidate => candidate?.url).filter(Boolean))
    );
    return {
        success: successfulSources > 0,
        tmdbId,
        ...(season !== null ? { season, episode } : {}),
        totalSources: results.length,
        successfulSources,
        failedSources: results.length - successfulSources,
        uniqueStreamCount: uniqueStreamUrls.size,
        results,
    };
}

async function handle(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (req.method === 'GET' && (pathname === '/health' || pathname === '/')) {
        return sendJson(res, 200, {
            status: 'ok',
            service: 'Lumina Source',
            version: '1.0.0',
        });
    }

    if (!authorized(req)) {
        return sendJson(res, 401, { error: 'Unauthorized' });
    }

    if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'Method not allowed' });
    }

    if (pathname === '/api/v1/sources') {
        const sources = sdk.getSources(false).map(source => ({
            key: source.key,
            label: source.label,
            disabled: Boolean(source.disabled),
            dedicated: Boolean(source.dedicated),
            bulkAllowed: BULK_ALLOWED_SOURCES.has(source.key.toLowerCase()),
        }));
        return sendJson(res, 200, { count: sources.length, sources });
    }

    const movieMatch = pathname.match(/^\/api\/v1\/stream\/movie\/(\d+)$/);
    const tvMatch = pathname.match(/^\/api\/v1\/stream\/tv\/(\d+)\/(\d+)\/(\d+)$/);
    const bulkMovieMatch = pathname.match(/^\/api\/v1\/streams\/movie\/(\d+)$/);
    const bulkTvMatch = pathname.match(/^\/api\/v1\/streams\/tv\/(\d+)\/(\d+)\/(\d+)$/);

    if (!movieMatch && !tvMatch && !bulkMovieMatch && !bulkTvMatch) {
        return sendJson(res, 404, {
            error: 'Route not found',
            routes: [
                'GET /health',
                'GET /api/v1/sources',
                'GET /api/v1/stream/movie/:tmdbId?source=:sourceKey',
                'GET /api/v1/stream/tv/:tmdbId/:season/:episode?source=:sourceKey',
                'GET /api/v1/streams/movie/:tmdbId',
                'GET /api/v1/streams/tv/:tmdbId/:season/:episode',
            ],
        });
    }

    const match = movieMatch || tvMatch || bulkMovieMatch || bulkTvMatch;
    const tmdbId = positiveInteger(match[1], 'tmdbId');
    const season = (tvMatch || bulkTvMatch) ? positiveInteger(match[2], 'season') : null;
    const episode = (tvMatch || bulkTvMatch) ? positiveInteger(match[3], 'episode') : null;
    const clientIP = req.socket.remoteAddress || null;

    if (bulkMovieMatch || bulkTvMatch) {
        const requested = url.searchParams.get('sources');
        const requestedKeys = requested
            ? requested.split(',').map(value => value.trim().toLowerCase()).filter(Boolean)
            : [...BULK_ALLOWED_SOURCES];

        const notAllowed = requestedKeys.filter(key => !BULK_ALLOWED_SOURCES.has(key));
        if (notAllowed.length) {
            return sendJson(res, 403, {
                error: 'One or more requested sources are not enabled for bulk resolution',
                notAllowed,
                hint: 'Add authorized provider keys to BULK_ALLOWED_SOURCES in the Render environment.',
            });
        }

        const uniqueKeys = [...new Set(requestedKeys)];
        const availableSources = sdk.getSources(true);
        const sourceMap = new Map(availableSources.map(source => [source.key.toLowerCase(), source]));
        const sources = uniqueKeys.map(key => sourceMap.get(key)).filter(Boolean);

        if (!sources.length) {
            return sendJson(res, 400, {
                error: 'No enabled, authorized sources selected for bulk resolution',
                allowedSources: [...BULK_ALLOWED_SOURCES],
            });
        }

        const payload = await resolveBulk(sources, tmdbId, season, episode, clientIP);
        return sendJson(res, payload.success ? 200 : 502, payload);
    }

    const sourceKey = url.searchParams.get('source');
    if (!sourceKey) {
        return sendJson(res, 400, { error: 'Missing required query parameter: source' });
    }

    try {
        const result = await sdk.getStream(sourceKey, tmdbId, season, episode, clientIP);
        if (!result) {
            return sendJson(res, 404, {
                success: false,
                source: sourceKey,
                tmdbId,
                ...(season !== null ? { season, episode } : {}),
                error: 'No stream found',
            });
        }

        return sendJson(res, 200, {
            success: true,
            source: sourceKey,
            tmdbId,
            ...(season !== null ? { season, episode } : {}),
            stream: result,
        });
    } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : 502;
        return sendJson(res, status, {
            success: false,
            source: sourceKey,
            tmdbId,
            ...(season !== null ? { season, episode } : {}),
            error: error.message || 'Source resolution failed',
        });
    }
}

const server = createServer((req, res) => {
    handle(req, res).catch(error => {
        console.error('[request-error]', error);
        if (!res.headersSent) {
            sendJson(res, error.status || 500, { error: error.message || 'Internal server error' });
        } else {
            res.destroy();
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Lumina Source listening on port ${PORT}`);
});
