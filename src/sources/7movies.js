import { formatStreamResult } from '../utils/helpers.js';

const EMBEDS = ['https://embed.vidrift.in', 'https://embed.vidrift.net'];
const PARENT = 'https://7movies.ac';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const REQUEST_TIMEOUT_MS = 12000;

function embedHeaders(embed) {
    return {
        'User-Agent': USER_AGENT,
        Accept: '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: `${embed}/embed2/play`,
        'x-embed-parent': PARENT,
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin',
        'sec-fetch-dest': 'empty',
    };
}

function bootPath(isTv, tmdbId, season, episode) {
    if (isTv) {
        return `/api/boot/tv/${encodeURIComponent(tmdbId)}/${parseInt(season, 10) || 1}/${parseInt(episode, 10) || 1}`;
    }
    return `/api/boot/movie/${encodeURIComponent(tmdbId)}`;
}

async function boot(isTv, tmdbId, season, episode) {
    const path = bootPath(isTv, tmdbId, season, episode);
    let last = {};
    for (const host of EMBEDS) {
        try {
            const res = await fetch(`${host}${path}`, {
                headers: embedHeaders(host),
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });
            if (!res.ok) continue;
            const json = await res.json();
            const meta = json?.meta || {};
            if (meta.bigbangUrl) return meta;
            last = meta;
        } catch { }
    }
    return last;
}

function topHeight(master) {
    let h = 0;
    const re = /#EXT-X-STREAM-INF:[^\n]*RESOLUTION=\d+x(\d+)/g;
    let m;
    while ((m = re.exec(master)) !== null) {
        h = Math.max(h, Number(m[1]) || 0);
    }
    return h;
}

function heightText(h) {
    if (h >= 2000) return '4K';
    if (h >= 1000) return '1080p';
    if (h >= 700) return '720p';
    if (h > 0) return `${h}p`;
    return 'Auto';
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    const isTv = s != null && e != null;

    try {
        const meta = await boot(isTv, id, s, e);
        if (!meta?.bigbangUrl) return null;

        const masterRes = await fetch(meta.bigbangUrl, {
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!masterRes.ok) return null;

        const master = await masterRes.text();
        if (!master || !master.startsWith('#EXTM3U')) return null;

        const quality = heightText(topHeight(master));

        return formatStreamResult([{
            url: meta.bigbangUrl,
            server: '7Movies - BigBang',
            quality,
            type: 'hls',
            headers: { 'User-Agent': USER_AGENT },
        }]);
    } catch {
        return null;
    }
}