import { createServer } from 'node:http';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import VylaSDK, { isProviderProxyUrl } from './src/sdk.js';
import { runConcurrent } from './src/concurrent.js';
import { WebSocketServer, WebSocket } from 'ws';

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
const PROXY_TTL_SECONDS = boundedInteger(process.env.PROXY_URL_TTL_SECONDS, 3600, 60, 86400);
const PROXY_SECRET = process.env.PROXY_SIGNING_SECRET || API_KEY;
const PROXY_BLOCKED_HEADERS = new Set(['host', 'content-length', 'connection', 'range']);

function publicBaseUrl(req) {
    const configured = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
    if (configured) return configured;
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const host = forwardedHost || req.headers.host || '';
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const protocol = forwardedProto || 'https';
    return host ? `${protocol}://${host}` : '';
}

function normalizedProxyHeaders(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([key, item]) =>
        !PROXY_BLOCKED_HEADERS.has(key.toLowerCase())
        && (typeof item === 'string' || item === null)
    ));
}

function proxySignature(target, headersJson, expires) {
    return createHmac('sha256', PROXY_SECRET)
        .update(`${target}\n${headersJson}\n${expires}`)
        .digest('hex');
}

function buildResolverProxyUrl(target, headers, baseUrl) {
    const headersJson = JSON.stringify(normalizedProxyHeaders(headers));
    const params = new URLSearchParams({ url: target });
    if (headersJson !== '{}') params.set('headers', headersJson);
    if (PROXY_SECRET) {
        const expires = String(Math.floor(Date.now() / 1000) + PROXY_TTL_SECONDS);
        params.set('expires', expires);
        params.set('sig', proxySignature(target, headersJson, expires));
    }
    return `${baseUrl}/api/v1/proxy?${params.toString()}`;
}

function decorateStream(stream) {
    // VYLA is a source discovery adapter, not a playback relay.
    // Preserve the exact direct URL and any proxy URL returned by the
    // upstream provider. Never synthesize a Lumina proxy URL from headers,
    // requires_proxy flags, or a provider's direct media URL.
    return stream;
}

function proxyRequestHeaders(target, extraHeaders, rangeHeader) {
    const origin = new URL(target).origin;
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        Referer: `${origin}/`,
    };
    for (const [key, value] of Object.entries(normalizedProxyHeaders(extraHeaders))) {
        for (const current of Object.keys(headers)) {
            if (current.toLowerCase() === key.toLowerCase()) delete headers[current];
        }
        if (value !== null) headers[key] = value;
    }
    if (rangeHeader) headers.Range = rangeHeader;
    return headers;
}

function validProxySignature(target, headersJson, expires, signature) {
    if (!PROXY_SECRET) return true;
    const expiry = Number(expires);
    if (!Number.isSafeInteger(expiry) || expiry < Math.floor(Date.now() / 1000)
        || expiry > Math.floor(Date.now() / 1000) + PROXY_TTL_SECONDS + 60) return false;
    const expected = Buffer.from(proxySignature(target, headersJson, String(expires)), 'hex');
    let supplied;
    try { supplied = Buffer.from(String(signature || ''), 'hex'); } catch { return false; }
    return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function isSafeProxyTarget(value) {
    try {
        const parsed = new URL(value);
        if (!['http:', 'https:'].includes(parsed.protocol)) return false;
        const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
        if (host === 'localhost' || host.endsWith('.localhost') || host === '::1'
            || host === '0.0.0.0' || host.startsWith('127.')
            || host.startsWith('10.') || host.startsWith('192.168.')
            || host.startsWith('169.254.')) return false;
        const match = host.match(/^172\.(\d+)\./);
        if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return false;
        return true;
    } catch { return false; }
}

async function handleResolverProxy(req, res, requestUrl) {
    const target = requestUrl.searchParams.get('url') || '';
    const headersJson = requestUrl.searchParams.get('headers') || '{}';
    const expires = requestUrl.searchParams.get('expires') || '';
    const signature = requestUrl.searchParams.get('sig') || '';
    if (!isSafeProxyTarget(target)) return sendJson(res, 400, { error: 'Invalid proxy target URL' });
    if (PROXY_SECRET && !validProxySignature(target, headersJson, expires, signature)) {
        return sendJson(res, 403, { error: 'Invalid or expired resolver proxy URL' });
    }

    let extraHeaders;
    try {
        extraHeaders = JSON.parse(headersJson);
    } catch {
        return sendJson(res, 400, { error: 'Invalid proxy headers' });
    }
    if (!extraHeaders || typeof extraHeaders !== 'object' || Array.isArray(extraHeaders)) {
        return sendJson(res, 400, { error: 'Invalid proxy headers' });
    }

    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try {
        const upstream = await fetch(target, {
            headers: proxyRequestHeaders(target, extraHeaders, req.headers.range),
            redirect: 'follow',
            signal: controller.signal,
        });
        const contentType = upstream.headers.get('content-type') || '';
        const baseUrl = publicBaseUrl(req);
        const reader = upstream.body?.getReader();
        const first = reader ? await reader.read() : { done: true };
        const head = first.value
            ? new TextDecoder().decode(first.value.subarray(0, 128)).trimStart()
            : '';
        const isPlaylist = contentType.toLowerCase().includes('mpegurl')
            || contentType.toLowerCase().includes('m3u8')
            || head.startsWith('#EXTM3U');

        if (upstream.ok && isPlaylist) {
            const chunks = first.value ? [Buffer.from(first.value)] : [];
            if (reader) {
                for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
                    chunks.push(Buffer.from(chunk.value));
                }
            }
            const body = Buffer.concat(chunks).toString('utf8');
            const wrap = (reference) => {
                const child = new URL(reference, upstream.url || target).href;
                return buildResolverProxyUrl(child, extraHeaders, baseUrl);
            };
            const rewritten = body
                .replace(/^(?!#)(\S+)$/gm, line => wrap(line))
                .replace(/URI="([^"]+)"/g, (_match, reference) => `URI="${wrap(reference)}"`);
            res.writeHead(200, {
                'Content-Type': 'application/vnd.apple.mpegurl',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-store',
            });
            return res.end(rewritten);
        }

        const passHeaders = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, Content-Type, ETag, Last-Modified',
        };
        // Preserve the upstream media type and byte-range contract. Never pass
        // Content-Disposition: attachment through to the browser media element.
        for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
            const value = upstream.headers.get(name);
            if (value) passHeaders[name] = value;
        }
        passHeaders['Access-Control-Allow-Origin'] = '*';
        res.writeHead(upstream.status, passHeaders);
        if (first.done) return res.end();
        res.write(first.value);
        if (reader) {
            for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
                if (!res.write(chunk.value)) {
                    await new Promise(resolve => res.once('drain', resolve));
                }
            }
        }
        return res.end();
    } catch (error) {
        if (!res.headersSent) return sendJson(res, 502, { error: error.message || 'Resolver proxy request failed' });
        res.destroy();
    }
}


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

async function resolveBulkSource(source, tmdbId, season, episode, clientIP, proxyBaseUrl) {
    const startedAt = Date.now();
    try {
        const stream = await withTimeout(
            sdk.getStream(source.key, tmdbId, season, episode, clientIP),
            BULK_TIMEOUT_MS,
        );
        const streams = toStreamList(stream).map(candidate => decorateStream(candidate, proxyBaseUrl));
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

async function resolveBulk(sources, tmdbId, season, episode, clientIP, proxyBaseUrl, options = {}) {
    const orderedSources = prioritizeSources(sources);
    const { results } = await runConcurrent(
        orderedSources,
        source => resolveBulkSource(source, tmdbId, season, episode, clientIP, proxyBaseUrl),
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
            publicBaseUrl(req),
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

    if (req.method === 'OPTIONS' && pathname === '/api/v1/proxy') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            'Access-Control-Allow-Headers': 'Range, Content-Type, Authorization',
            'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, Content-Type, ETag, Last-Modified',
            'Access-Control-Max-Age': '86400',
        });
        return res.end();
    }

    if (req.method === 'GET' && pathname === '/api/v1/proxy') {
        return sendJson(res, 410, {
            error: 'VYLA no longer provides a media proxy. Use the direct URL and any proxy URL returned by the upstream source.',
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

        const payload = await resolveBulk(sources, tmdbId, season, episode, clientIP, publicBaseUrl(req));
        return sendJson(res, payload.success ? 200 : 502, payload);
    }

    const sourceKey = url.searchParams.get('source');
    if (!sourceKey) {
        return sendJson(res, 400, { error: 'Missing required query parameter: source' });
    }

    try {
        const rawResult = await sdk.getStream(sourceKey, tmdbId, season, episode, clientIP);
        const result = rawResult && typeof rawResult === 'object' ? { ...rawResult } : rawResult;
        if (result && typeof result === 'object') {
            for (const key of ['allUrls', 'streams', 'sources']) {
                if (Array.isArray(result[key])) result[key] = result[key].map(candidate => decorateStream(candidate, publicBaseUrl(req)));
            }
            if (typeof result.url === 'string') Object.assign(result, decorateStream(result, publicBaseUrl(req)));
        }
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


async function streamBulkWebSocket(ws, sources, tmdbId, season, episode, clientIP, proxyBaseUrl) {
    const requestId = randomUUID();
    let connected = true;
    ws.once('close', () => { connected = false; });
    const send = (type, payload = {}) => {
        if (!connected || ws.readyState !== WebSocket.OPEN) return false;
        ws.send(JSON.stringify({ type, ...payload }));
        return true;
    };
    send('request_started', {
        requestId, provider: 'vyla-sdk', tmdbId,
        ...(season !== null ? { season, episode } : {}),
        totalResolvers: sources.length, concurrency: BULK_CONCURRENCY,
    });
    const heartbeat = setInterval(() => send('heartbeat'), 15000);
    try {
        const payload = await resolveBulk(
            sources, tmdbId, season, episode, clientIP, proxyBaseUrl,
            {
                shouldContinue: () => connected,
                onResult: async (result, progress) => {
                    send('resolver_result', {
                        requestId, provider: 'vyla-sdk',
                        resolverId: result.source,
                        sequence: progress.completed,
                        completedResolvers: progress.completed,
                        totalResolvers: progress.total,
                        result,
                    });
                },
            },
        );
        if (connected) send('complete', {
            requestId, provider: 'vyla-sdk', tmdbId,
            ...(season !== null ? { season, episode } : {}),
            totalResolvers: payload.totalSources,
            completedResolvers: payload.results.length,
            successfulResolvers: payload.successfulSources,
            failedResolvers: payload.failedSources,
            uniqueStreamCount: payload.uniqueStreamCount,
            success: payload.success,
        });
    } catch (error) {
        send('stream_error', {
            requestId, provider: 'vyla-sdk',
            error: error.message || 'Incremental source resolution failed',
        });
    } finally {
        clearInterval(heartbeat);
        if (connected && ws.readyState === WebSocket.OPEN) ws.close(1000, 'complete');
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


const websocketServer = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
    let url;
    try { url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); }
    catch { socket.destroy(); return; }
    const movie = url.pathname.match(/^\\/api\\/v1\\/ws\\/streams\\/movie\\/(\\d+)$/);
    const tv = url.pathname.match(/^\\/api\\/v1\\/ws\\/streams\\/tv\\/(\\d+)\\/(\\d+)\\/(\\d+)$/);
    if (!movie && !tv) { socket.destroy(); return; }
    if (!authorized(req)) {
        socket.write('HTTP/1.1 401 Unauthorized\\r\\nConnection: close\\r\\n\\r\\n');
        socket.destroy();
        return;
    }
    const match = movie || tv;
    let tmdbId, season = null, episode = null;
    try {
        tmdbId = positiveInteger(match[1], 'tmdbId');
        if (tv) {
            season = positiveInteger(match[2], 'season');
            episode = positiveInteger(match[3], 'episode');
        }
    } catch {
        socket.write('HTTP/1.1 400 Bad Request\\r\\nConnection: close\\r\\n\\r\\n');
        socket.destroy();
        return;
    }
    websocketServer.handleUpgrade(req, socket, head, ws => {
        const available = sdk.getSources(true);
        const sourceMap = new Map(available.map(source => [source.key.toLowerCase(), source]));
        const requested = url.searchParams.get('sources');
        const keys = requested
            ? [...new Set(requested.split(',').map(value => value.trim().toLowerCase()).filter(Boolean))]
            : null;
        if (keys && keys.some(key => !sourceMap.has(key))) {
            ws.send(JSON.stringify({ type: 'stream_error', error: 'One or more requested sources do not exist or are disabled' }));
            ws.close(1008, 'Invalid sources');
            return;
        }
        const sources = keys ? keys.map(key => sourceMap.get(key)) : available;
        if (!sources.length) {
            ws.send(JSON.stringify({ type: 'stream_error', error: 'The SDK has no enabled sources available' }));
            ws.close(1008, 'No sources');
            return;
        }
        streamBulkWebSocket(ws, sources, tmdbId, season, episode, req.socket.remoteAddress || null, publicBaseUrl(req));
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Lumina Source listening on port ${PORT}`);
});
