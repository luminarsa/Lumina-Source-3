import { fetchJson, fetchText, getRandomHex } from '../utils/helpers.js';

const API_BASE = 'https://enc-dec.app/api';
const BASE_URL = 'https://hexa.su';
const TMDB_PROXY_BASE = 'https://theemoviedb.hexa.su';

export async function getStream(args) {
    const { id, s, e } = args || {};
    const isTv = s != null && e != null;
    const key = getRandomHex(32);

    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36',
        Referer: `${BASE_URL}/`,
        Accept: 'text/plain',
        'X-Fingerprint-Lite': 'e9136c41504646444',
        'X-Api-Key': key,
    };

    const encHexaRes = await fetchJson(`${API_BASE}/enc-hexa`);
    if (!encHexaRes || encHexaRes.status !== 200) return null;
    headers['X-Cap-Token'] = encHexaRes.result.token;

    const url = isTv
        ? `${TMDB_PROXY_BASE}/api/tmdb/tv/${id}/season/${s}/episode/${e}/images`
        : `${TMDB_PROXY_BASE}/api/tmdb/movie/${id}/images`;

    const encrypted = await fetchText(url, { headers });
    if (!encrypted) return null;

    const decRes = await fetchJson(`${API_BASE}/dec-hexa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: encrypted, key }),
    });

    if (!decRes || decRes.status !== 200 || !decRes.result) return null;

    const data = decRes.result;
    const streamUrl = data.url || data.file || (Array.isArray(data.sources) ? data.sources[0]?.url : null);
    if (!streamUrl) return null;

    const streamHeaders = {
        Referer: `${BASE_URL}/`,
        Origin: BASE_URL,
    };

    const allUrls = [{
        url: streamUrl,
        server: 'Hexa',
        quality: 'Auto',
        type: streamUrl.includes('.m3u8') ? 'hls' : 'mp4',
        headers: streamHeaders,
    }];

    return {
        url: streamUrl,
        headers: streamHeaders,
        allUrls,
    };
}