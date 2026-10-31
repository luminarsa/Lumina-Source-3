import { cleanTitle, fetchJson, getTmdbMetadata, resolveTmdbKey, USER_AGENT } from '../utils/helpers.js';

const ENC_API = 'https://enc-dec.app/api';
const BASE_URL = 'https://kisskh.do';

const HEADERS = { 'User-Agent': USER_AGENT, Accept: 'application/json' };

async function encKey(episodeId, type) {
    try {
        const data = await fetchJson(`${ENC_API}/enc-kisskh?text=${episodeId}&type=${type}`, { signal: AbortSignal.timeout(6000) });
        return data?.status === 200 ? data.result : null;
    } catch {
        return null;
    }
}

export async function getStream(args) {
    const { id, s, e, sdk } = args || {};
    const isTv = s != null && e != null;
    const apiKey = resolveTmdbKey(args, sdk);

    try {
        const meta = await getTmdbMetadata(id, isTv, apiKey);
        if (!meta?.titles?.length) return null;

        let drama = null;
        let bestScore = -1;
        const searchTitles = meta.titles.length > 1 ? [...meta.titles].reverse() : meta.titles;

        for (const title of searchTitles) {
            const results = await fetchJson(`${BASE_URL}/api/DramaList/Search?q=${encodeURIComponent(title)}`, {
                headers: HEADERS,
                signal: AbortSignal.timeout(6000),
            }).catch(() => []);

            const targetClean = cleanTitle(title);
            for (const item of results) {
                const parts = (item.title || '').split(/\s*-\s*/).map(cleanTitle);
                let score = 0;
                if (parts.some(p => p === targetClean)) score += 5;
                else if (parts.some(p => p.includes(targetClean) || targetClean.includes(p))) score += 3;
                else continue;
                if (score > bestScore) {
                    bestScore = score;
                    drama = item;
                }
            }
            if (drama && bestScore >= 5) break;
        }

        if (!drama) return null;

        const detail = await fetchJson(`${BASE_URL}/api/DramaList/Drama/${drama.id}`, {
            headers: HEADERS,
            signal: AbortSignal.timeout(8000),
        });

        const episodeId = detail?.episodes?.find(ep => Math.floor(ep.number) === Number(e || 1))?.id;
        if (!episodeId) return null;

        const vidKey = await encKey(episodeId, 'vid');
        if (!vidKey) return null;

        const videoData = await fetchJson(`${BASE_URL}/api/DramaList/Episode/${episodeId}.png?err=false&ts=&time=&kkey=${vidKey}`, {
            headers: HEADERS,
            signal: AbortSignal.timeout(10000),
        });
        if (!videoData?.Video) return null;

        let subtitles = [];
        const subKey = await encKey(episodeId, 'sub');
        if (subKey) {
            try {
                const subList = await fetchJson(`${BASE_URL}/api/Sub/${episodeId}?kkey=${subKey}`, {
                    headers: HEADERS,
                    signal: AbortSignal.timeout(8000),
                });
                if (Array.isArray(subList)) {
                    subtitles = subList.map(sub => ({
                        url: sub.src,
                        label: sub.label,
                        lang: sub.land,
                        default: Boolean(sub.default),
                    }));
                }
            } catch { }
        }

        const streamUrl = videoData.Video;
        const allUrls = [{
            url: streamUrl,
            type: streamUrl.includes('.m3u8') ? 'hls' : 'mp4',
            audio: 'sub',
            server: 'KissKH',
            quality: 'Auto',
            headers: HEADERS,
            skipProxy: false,
            subtitles,
        }];

        return {
            url: streamUrl,
            headers: HEADERS,
            allUrls,
            subtitles,
        };
    } catch {
        return null;
    }
}

export async function getSources(args) {
    const stream = await getStream(args);
    return stream?.allUrls ? [...new Set(stream.allUrls.map(u => u.server))] : ['KissKH'];
}