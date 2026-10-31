import { formatBytes, USER_AGENT } from '../utils/helpers.js';

const BASE_URL = 'https://vidvault.to';
const API_BASE = `${BASE_URL}/api`;
const DL_PROXY_BASE = 'https://dl.gemlelispe.workers.dev';
const SUB_PROXY_BASE = 'https://sub.k5s7sjozpn.workers.dev';

const HEADERS = {
    Referer: `${BASE_URL}/`,
    Origin: BASE_URL,
    'User-Agent': USER_AGENT,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
};

async function getToken() {
    const res = await fetch(`${API_BASE}/get-token`, {
        method: 'GET',
        headers: HEADERS,
        signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Token fetch failed: ${res.status}`);
    const data = await res.json();
    return data?.t;
}

function getCaptionType(url) {
    return String(url).toLowerCase().includes('.vtt') ? 'vtt' : 'srt';
}

async function fetchJson(url, options = {}) {
    try {
        const res = await fetch(url, options);
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
}

async function resolveDirect(directPath, headers) {
    const fullUrl = directPath.startsWith('http') ? directPath : `${BASE_URL}${directPath}`;
    try {
        const res = await fetch(fullUrl, {
            method: 'HEAD',
            redirect: 'manual',
            headers,
        });
        const loc = res.headers.get('location');
        if (loc) return loc;
    } catch { }
    return fullUrl;
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    const isTv = s != null && e != null;

    const mediaPath = isTv
        ? `${BASE_URL}/media/tv/${id}/${s}/${e}`
        : `${BASE_URL}/media/movie/${id}`;

    const [mediaData, tokenData] = await Promise.all([
        fetchJson(mediaPath, { headers: HEADERS }).catch(() => null),
        fetchJson(`${BASE_URL}/api/get-token`, { headers: HEADERS }).catch(() => null),
    ]);

    const allUrls = [];
    const seen = new Set();

    if (Array.isArray(mediaData?.direct)) {
        await Promise.all(
            mediaData.direct.map(async (item) => {
                if (!item?.path) return;
                const streamUrl = await resolveDirect(item.path, HEADERS);
                if (streamUrl && !seen.has(streamUrl)) {
                    seen.add(streamUrl);
                    const format = item.format || (streamUrl.includes('.mkv') ? 'mkv' : 'mp4');
                    allUrls.push({
                        url: streamUrl,
                        server: `VidVault - Direct ${format.toUpperCase()} (${item.quality || item.size || 'Auto'})`,
                        quality: item.quality || 'Auto',
                        type: format,
                        headers: HEADERS,
                    });
                }
            })
        );
    }

    const token = tokenData?.t;
    if (token) {
        const payload = isTv
            ? { type: 'tv', tmdbId: String(id), season: String(s), episode: String(e) }
            : { type: 'movie', tmdbId: String(id) };

        const proxyData = await fetchJson(`${BASE_URL}/api/download-proxy`, {
            method: 'POST',
            headers: {
                ...HEADERS,
                'Content-Type': 'application/json',
                'x-request-token': token,
            },
            body: JSON.stringify(payload),
        }).catch(() => null);

        const candidates = [
            { data: proxyData?.mp4Data, type: 'mp4', label: 'MP4' },
            { data: proxyData?.mkvData, type: 'mkv', label: 'MKV' },
            { data: proxyData?.mkvV2Data, type: 'mkv', label: 'MKV V2' },
        ];

        for (const { data, type, label } of candidates) {
            if (data?.url && !seen.has(data.url)) {
                seen.add(data.url);
                allUrls.push({
                    url: data.url,
                    server: `VidVault - ${label} (${data.quality || data.size || 'Auto'})`,
                    quality: data.quality || 'Auto',
                    type,
                    headers: HEADERS,
                });
            }
        }
    }

    if (!allUrls.length) return null;

    return {
        url: allUrls[0].url,
        headers: allUrls[0].headers,
        allUrls,
    };
}