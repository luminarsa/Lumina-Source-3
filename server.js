import { createServer } from 'node:http';
import VylaSDK from './src/sdk.js';

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.API_KEY || '';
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
    const bearer = req.headers.authorization?.replace(/^Bearer\\s+/i, '');
    return bearer === API_KEY || req.headers['x-api-key'] === API_KEY;
}

function positiveInteger(value, name) {
    if (!/^\\d+$/.test(String(value || ''))) {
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

async function handle(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname.replace(/\\/+$/, '') || '/';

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
        }));
        return sendJson(res, 200, { count: sources.length, sources });
    }

    const movieMatch = pathname.match(/^\\/api\\/v1\\/stream\\/movie\\/(\\d+)$/);
    const tvMatch = pathname.match(/^\\/api\\/v1\\/stream\\/tv\\/(\\d+)\\/(\\d+)\\/(\\d+)$/);

    if (!movieMatch && !tvMatch) {
        return sendJson(res, 404, {
            error: 'Route not found',
            routes: [
                'GET /health',
                'GET /api/v1/sources',
                'GET /api/v1/stream/movie/:tmdbId?source=:sourceKey',
                'GET /api/v1/stream/tv/:tmdbId/:season/:episode?source=:sourceKey',
            ],
        });
    }

    const sourceKey = url.searchParams.get('source');
    if (!sourceKey) {
        return sendJson(res, 400, { error: 'Missing required query parameter: source' });
    }

    const tmdbId = positiveInteger((movieMatch || tvMatch)[1], 'tmdbId');
    const season = tvMatch ? positiveInteger(tvMatch[2], 'season') : null;
    const episode = tvMatch ? positiveInteger(tvMatch[3], 'episode') : null;

    try {
        const clientIP = req.socket.remoteAddress || null;
        const result = await sdk.getStream(sourceKey, tmdbId, season, episode, clientIP);
        if (!result) {
            return sendJson(res, 404, {
                success: false,
                source: sourceKey,
                tmdbId,
                season,
                episode,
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
