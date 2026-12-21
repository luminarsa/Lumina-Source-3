import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import VylaSDK from './src/sdk.js';
import { runConcurrent } from './src/concurrent.js';

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.API_KEY || '';
// Bulk resolution automatically includes every enabled source exposed by the SDK.
// Disabled sources remain excluded. No BULK_ALLOWED_SOURCES environment variable is needed.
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

const PRIORITY_SOURCE_ORDER = new Map([['cno', 0], ['hdhub', 1]]);

function prioritizeSources(sources) {
    return [...sources].sort((a, b) =>
        (PRIORITY_SOURCE_ORDER.get(a.key.toLowerCase()) ?? 2)
        - (PRIORITY_SOURCE_ORDER.get(b.key.toLowerCase()) ?? 2)
    );
}

async function resolveBulk(sources, tmdbId, season, episode, clientIP, options = {}) {
    const orderedSources = prioritizeSources(sources);
    const { results } = await runConcurrent(
        orderedSources,
        source => resolveBulkSource(source, tmdbId, season, episode, clientIP),
        {
            concurrency: BULK_CONCURRENCY,
            onResult: options.onResult,
            shouldContinue: options.shouldContinue,
        },
    );

    const completedResults = results.filter(Boolean);
    const successfulSources = completedResults.filter(item => item.success).length;
    const uniqueStreamUrls = new Set(
        completedResults.flatMap(item => item.streams.map(candidate => candidate?.url).filter(Boolean))
    );
    return {
        success: successfulSources > 0,
        tmdbId,
        ...(season !== null ? { season, episode } : {}),
        totalSources: results.length,
        successfulSources,
        failedSources: results.length - successfulSources,
        uniqueStreamCount: uniqueStreamUrls.size,
        results: completedResults,
    };
}

async function writeSseEvent(res, event, payload) {
    if (res.destroyed || res.writableEnded) return false;
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    if (res.write(frame)) return true;

    await new Promise(resolve => {
        const cleanup = () => {
            res.off('drain', onDrain);
            res.off('close', onClose);
            res.off('error', onClose);
        };
        const onDrain = () => {
            cleanup();
            resolve();
        };
        const onClose = () => {
            cleanup();
            resolve();
        };
        res.once('drain', onDrain);
        res.once('close', onClose);
        res.once('error', onClose);
    });

    return !res.destroyed && !res.writableEnded;
}

async function streamBulk(req, res, sources, tmdbId, season, episode, clientIP) {
    const requestId = randomUUID();
    let clientConnected = true;
    res.once('close', () => {
        clientConnected = false;
    });

    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();

    const heartbeat = setInterval(() => {
        if (clientConnected && !res.destroyed && !res.writableEnded) {
            res.write(': keep-alive\n\n');
        }
    }, 15000);
    heartbeat.unref?.();

    try {
        const started = await writeSseEvent(res, 'request_started', {
            requestId,
            provider: 'vyla-sdk',
            tmdbId,
            ...(season !== null ? { season, episode } : {}),
            totalResolvers: sources.length,
            concurrency: BULK_CONCURRENCY,
        });
        if (!started) {
            clientConnected = false;
            return;
        }

        const payload = await resolveBulk(
            sources,
            tmdbId,
            season,
            episode,
            clientIP,
            {
                shouldContinue: () => clientConnected,
                onResult: async (result, progress) => {
                    const event = await writeSseEvent(res, 'resolver_result', {
                        requestId,
                        provider: 'vyla-sdk',
                        resolverId: result.source,
                        sequence: progress.completed,
                        completedResolvers: progress.completed,
                        totalResolvers: progress.total,
                        result,
                    });
                    if (!event) clientConnected = false;
                },
            },
        );

        if (!clientConnected || res.destroyed || res.writableEnded) return;

        await writeSseEvent(res, 'complete', {
            requestId,
            provider: 'vyla-sdk',
            tmdbId,
            ...(season !== null ? { season, episode } : {}),
            totalResolvers: payload.totalSources,
            completedResolvers: payload.results.length,
            successfulResolvers: payload.successfulSources,
            failedResolvers: payload.failedSources,
            uniqueStreamCount: payload.uniqueStreamCount,
            success: payload.success,
        });
        if (clientConnected && !res.destroyed && !res.writableEnded) res.end();
    } catch (error) {
        console.error('[stream-error]', error);
        if (clientConnected && !res.destroyed && !res.writableEnded) {
            await writeSseEvent(res, 'stream_error', {
                requestId,
                provider: 'vyla-sdk',
                error: error.message || 'Incremental source resolution failed',
            });
            res.end();
        }
    } finally {
        clearInterval(heartbeat);
    }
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
            bulkAllowed: !Boolean(source.disabled),
        }));
        return sendJson(res, 200, { count: sources.length, sources });
    }

    const movieMatch = pathname.match(/^\/api\/v1\/stream\/movie\/(\d+)$/);
    const tvMatch = pathname.match(/^\/api\/v1\/stream\/tv\/(\d+)\/(\d+)\/(\d+)$/);
    const bulkMovieMatch = pathname.match(/^\/api\/v1\/streams\/movie\/(\d+)$/);
    const bulkTvMatch = pathname.match(/^\/api\/v1\/streams\/tv\/(\d+)\/(\d+)\/(\d+)$/);
    const streamMovieMatch = pathname.match(/^\/api\/v1\/streams\/movie\/(\d+)\/events$/);
    const streamTvMatch = pathname.match(/^\/api\/v1\/streams\/tv\/(\d+)\/(\d+)\/(\d+)\/events$/);

    if (!movieMatch && !tvMatch && !bulkMovieMatch && !bulkTvMatch && !streamMovieMatch && !streamTvMatch) {
        return sendJson(res, 404, {
            error: 'Route not found',
            routes: [
                'GET /health',
                'GET /api/v1/sources',
                'GET /api/v1/stream/movie/:tmdbId?source=:sourceKey',
                'GET /api/v1/stream/tv/:tmdbId/:season/:episode?source=:sourceKey',
                'GET /api/v1/streams/movie/:tmdbId',
                'GET /api/v1/streams/tv/:tmdbId/:season/:episode',
                'GET /api/v1/streams/movie/:tmdbId/events (incremental SSE)',
                'GET /api/v1/streams/tv/:tmdbId/:season/:episode/events (incremental SSE)',
            ],
        });
    }

    const match = movieMatch || tvMatch || bulkMovieMatch || bulkTvMatch || streamMovieMatch || streamTvMatch;
    const tmdbId = positiveInteger(match[1], 'tmdbId');
    const isTvRequest = Boolean(tvMatch || bulkTvMatch || streamTvMatch);
    const season = isTvRequest ? positiveInteger(match[2], 'season') : null;
    const episode = isTvRequest ? positiveInteger(match[3], 'episode') : null;
    const clientIP = req.socket.remoteAddress || null;

    if (bulkMovieMatch || bulkTvMatch || streamMovieMatch || streamTvMatch) {
        // The SDK's enabled-source list is the complete bulk source pool.
        // With no "sources" query parameter, resolve every enabled source.
        // If specific keys are requested, they must exist and be enabled in the SDK.
        const availableSources = sdk.getSources(true);
        const sourceMap = new Map(availableSources.map(source => [source.key.toLowerCase(), source]));
        const requested = url.searchParams.get('sources');
        const uniqueKeys = requested
            ? [...new Set(requested.split(',').map(value => value.trim().toLowerCase()).filter(Boolean))]
            : null;

        if (uniqueKeys) {
            const unavailable = uniqueKeys.filter(key => !sourceMap.has(key));
            if (unavailable.length) {
                return sendJson(res, 400, {
                    error: 'One or more requested sources do not exist or are disabled',
                    unavailable,
                });
            }
        }

        const sources = uniqueKeys
            ? uniqueKeys.map(key => sourceMap.get(key))
            : availableSources;

        if (!sources.length) {
            return sendJson(res, 400, {
                error: 'The SDK has no enabled sources available for bulk resolution',
            });
        }

        if (streamMovieMatch || streamTvMatch) {
            return streamBulk(req, res, sources, tmdbId, season, episode, clientIP);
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
