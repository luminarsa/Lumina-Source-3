import { getTmdbMetadata, imdbToTmdb, resolveTmdbKey, USER_AGENT } from '../utils/helpers.js';

const BASE_URL = 'https://reeflix.st';
const HEADERS = {
    Origin: 'https://reeflix.st',
    Referer: 'https://reeflix.st/',
    'User-Agent': USER_AGENT,
};

let cachedToken = null;
let tokenExpiresAt = 0;

async function getAuthToken() {
    if (cachedToken && Date.now() < tokenExpiresAt) {
        return cachedToken;
    }

    try {
        const res = await fetch(`${BASE_URL}/svc/stream/token`, {
            headers: HEADERS,
            signal: AbortSignal.timeout(5000),
        });

        if (res.ok) {
            const data = await res.json();
            if (data?.key) {
                cachedToken = data.key;
                const ttl = typeof data.expiresInMs === 'number' && data.expiresInMs > 60000
                    ? data.expiresInMs - 60000
                    : 18000000;
                tokenExpiresAt = Date.now() + ttl;
                return cachedToken;
            }
        }
    } catch { }

    return cachedToken || null;
}

export async function getStream(args) {
    const { id, s, e, sdk } = args || {};
    const isTv = s != null && e != null;

    try {
        const apiKey = resolveTmdbKey(args, sdk);
        let tmdbId = id;

        if (typeof id === 'string' && id.startsWith('tt')) {
            tmdbId = await imdbToTmdb(apiKey, id, isTv ? 'tv' : 'movie');
        }

        if (!tmdbId) return null;

        const token = await getAuthToken();
        if (!token) return null;

        const meta = await getTmdbMetadata(tmdbId, isTv, apiKey);
        const title = meta?.title || '';
        const year = meta?.year || '';

        let streamEndpoint;
        if (isTv) {
            const seriesTitle = title ? `${title} - S${s}E${e}` : `S${s}E${e}`;
            const params = new URLSearchParams({
                key: token,
                title: seriesTitle,
                year: String(year),
                season: String(s),
                episode: String(e),
            });
            streamEndpoint = `${BASE_URL}/stream/tv/${tmdbId}?${params.toString()}`;
        } else {
            const params = new URLSearchParams({
                key: token,
                title,
                year: String(year),
            });
            streamEndpoint = `${BASE_URL}/stream/movie/${tmdbId}?${params.toString()}`;
        }

        const res = await fetch(streamEndpoint, {
            headers: HEADERS,
            signal: AbortSignal.timeout(10000),
        });

        if (!res.ok) return null;

        const text = await res.text();
        const rawBlocks = text.split(/\n\s*\n/);
        const sourceBlocks = [];

        for (const block of rawBlocks) {
            if (!block.trim()) continue;
            let eventName = 'message';
            let dataStr = '';
            const lines = block.split('\n');

            for (const line of lines) {
                if (line.startsWith('event:')) {
                    eventName = line.slice(6).trim();
                } else if (line.startsWith('data:')) {
                    dataStr += (dataStr ? '\n' : '') + line.slice(5).trim();
                }
            }

            if (eventName === 'sources' && dataStr) {
                try {
                    sourceBlocks.push(JSON.parse(dataStr));
                } catch { }
            }
        }

        if (!sourceBlocks.length) return null;

        const allUrls = [];
        const seen = new Set();

        for (const blk of sourceBlocks) {
            const list = Array.isArray(blk.sources) ? blk.sources : [];
            for (const item of list) {
                if (!item?.url) continue;
                let streamUrl = item.url.trim();
                if (streamUrl.startsWith('/')) {
                    streamUrl = `${BASE_URL}${streamUrl}`;
                }

                if (seen.has(streamUrl)) continue;
                seen.add(streamUrl);

                let quality = item.quality || 'Auto';
                if (String(quality).toLowerCase() === 'original') quality = '1080p';

                allUrls.push({
                    url: streamUrl,
                    server: `ReeFlix - ${item.name || blk.provider || 'Direct'}`,
                    quality,
                    type: item.type === 'hls' || streamUrl.includes('.m3u8') ? 'hls' : 'mp4',
                    headers: HEADERS,
                });
            }
        }

        if (!allUrls.length) return null;

        return {
            url: allUrls[0].url,
            headers: allUrls[0].headers,
            allUrls,
        };
    } catch {
        return null;
    }
}