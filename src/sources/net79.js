import { USER_AGENT, fetchJson } from '../utils/helpers.js';

const BASE_URL = 'https://net78.cc';

const HEADERS = {
    Accept: 'application/json',
    Referer: `${BASE_URL}/`,
    Origin: BASE_URL,
    'User-Agent': USER_AGENT,
};

function formatSize(sizeBytes) {
    if (!sizeBytes || typeof sizeBytes !== 'number') return '';
    const gb = sizeBytes / (1024 * 1024 * 1024);
    return gb >= 1 ? `${gb.toFixed(2)} GB` : `${Math.round(sizeBytes / (1024 * 1024))} MB`;
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const season = isTv ? (parseInt(s, 10) || 1) : 1;
    const episode = isTv ? (parseInt(e, 10) || 1) : 1;

    const url = isTv
        ? `${BASE_URL}/api/embed-tmdb/${id}?type=tv&se=${season}&ep=${episode}&pf=1`
        : `${BASE_URL}/api/embed-tmdb/${id}?type=movie&pf=1`;

    try {
        const res = await fetchJson(url, {
            headers: HEADERS,
            signal: AbortSignal.timeout(10000),
        });

        if (!res || !res.ok || res.noSource) return null;

        const streamList = Array.isArray(res.streams) && res.streams.length > 0
            ? res.streams
            : (res.mp4 ? [{ url: res.mp4, resolution: res.resolution || 720, size: res.size }] : []);

        if (!streamList.length) return null;

        const allUrls = [];
        const seen = new Set();

        for (const stream of streamList) {
            const streamUrl = stream?.url;
            if (!streamUrl || typeof streamUrl !== 'string' || !streamUrl.startsWith('http') || seen.has(streamUrl)) {
                continue;
            }
            seen.add(streamUrl);

            const resolution = stream.resolution ? `${stream.resolution}p` : '720p';
            const sizeStr = stream.size ? formatSize(parseInt(stream.size, 10)) : '';
            const sizeLabel = sizeStr ? ` [${sizeStr}]` : '';

            allUrls.push({
                url: streamUrl,
                quality: resolution,
                server: `Net79 ${resolution}${sizeLabel}`,
                type: streamUrl.includes('.m3u8') ? 'hls' : 'mp4',
                headers: {
                    Referer: `${BASE_URL}/`,
                    Origin: BASE_URL,
                },
            });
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