import {
    formatStreamResult,
    getTmdbMetadata,
    resolveTmdbKey,
    USER_AGENT,
} from '../utils/helpers.js';

const BASE_URL = 'https://nflixtv.cc';

function makeTelemetry() {
    const obj = {
        scr: '1920x1080x24',
        gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
        plat: 'Win32',
        cores: 8,
        touch: 0,
        wd: false,
        lang: 'en-US',
        t: Date.now(),
    };
    return Buffer.from(JSON.stringify(obj)).toString('base64');
}

function captureCookieHeader(res) {
    const setCookie = typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie')].filter(Boolean);
    return setCookie.map(c => String(c).split(';')[0].trim()).filter(Boolean).join('; ');
}

function isSyntheticGcdn(url) {
    if (!url || typeof url !== 'string') return false;
    try {
        const u = new URL(url);
        return /gcdn\.(?:jsdzf|vkwzd)\.ltd$/i.test(u.hostname) &&
            /\/(movie|tv)\/\d+\/vod\.m3u8$/i.test(u.pathname) &&
            u.searchParams.has('last');
    } catch {
        return false;
    }
}

function buildGcdnDataUri(rawUrl) {
    try {
        const u = new URL(rawUrl);
        const m = u.pathname.match(/\/(movie|tv)\/(\d+)\//i);
        if (!m) return rawUrl;
        const kind = m[1].toLowerCase() === 'movie' ? 'movie' : 'tv';
        const id = m[2];
        const last = Math.max(0, parseInt(u.searchParams.get('last') || '0', 10) || 0);
        if (!u.searchParams.has('last')) return rawUrl;
        const segRaw = parseFloat(u.searchParams.get('seg') || '4.2');
        const seg = Number.isFinite(segRaw) && segRaw > 0.5 && segRaw < 30 ? segRaw : 4.2;
        const base = `${u.origin}/${kind}/${id}`;
        const lines = [
            '#EXTM3U',
            '#EXT-X-VERSION:3',
            `#EXT-X-TARGETDURATION:${Math.max(1, Math.ceil(seg))}`,
            '#EXT-X-MEDIA-SEQUENCE:0',
            '#EXT-X-PLAYLIST-TYPE:VOD',
        ];
        for (let i = 0; i <= last; i++) {
            lines.push(`#EXTINF:${seg.toFixed(3)},`);
            lines.push(`${base}/${String(i).padStart(5, '0')}.ts`);
        }
        lines.push('#EXT-X-ENDLIST');
        return `data:application/vnd.apple.mpegurl;base64,${Buffer.from(lines.join('\n') + '\n').toString('base64')}`;
    } catch {
        return rawUrl;
    }
}

function detectType(url, explicitType) {
    const t = String(explicitType || '').toLowerCase();
    if (t === 'dash' || t === 'mpd' || /\.mpd(\?|$)/i.test(url)) return 'dash';
    if (t === 'mp4' || t === 'file' || /\.mp4(\?|$)/i.test(url)) return 'mp4';
    if (t === 'mkv' || /\.mkv(\?|$)/i.test(url)) return 'mkv';
    return 'hls';
}

function extractQuality(q, label) {
    const s = `${q || ''} ${label || ''}`.trim();
    const m = s.match(/\b(2160p|1440p|1080p|720p|480p|360p|4k)\b/i);
    if (m) return m[1].toLowerCase() === '4k' ? '2160p' : m[1].toLowerCase();
    return q || 'Auto';
}

async function requestLease(id) {
    try {
        const res = await fetch(`${BASE_URL}/api/play-lease?id=${encodeURIComponent(id)}`, {
            headers: {
                'User-Agent': USER_AGENT,
                Accept: 'application/json',
                Referer: `${BASE_URL}/`,
                'X-Nflix-Telemetry': makeTelemetry(),
                'Cache-Control': 'no-store',
            },
            signal: AbortSignal.timeout(6000),
        });
        const cookie = captureCookieHeader(res);
        if (!res.ok) return { token: '', cookie };
        const json = await res.json().catch(() => null);
        return { token: json?.token || '', cookie };
    } catch {
        return { token: '', cookie: '' };
    }
}

export async function getStream(args) {
    const { id, s, e, sdk } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const type = isTv ? 'tv' : 'movie';
    const apiKey = resolveTmdbKey(args, sdk);
    const meta = await getTmdbMetadata(id, isTv, apiKey).catch(() => null);

    const title = meta?.title || '';
    const year = meta?.year ? String(meta.year) : '';

    const { token: leaseToken, cookie } = await requestLease(id);

    const referer = isTv
        ? `${BASE_URL}/#/watch/tv/${id}/${s}/${e}`
        : `${BASE_URL}/#/watch/movie/${id}`;

    const headers = {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/plain, */*',
        Referer: referer,
        Origin: BASE_URL,
        'X-Nflix-Play': '1',
        ...(leaseToken ? { 'X-Nflix-Lease': leaseToken } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
    };

    const baseParams = new URLSearchParams({
        id: String(id),
        type,
    });
    if (isTv) {
        baseParams.set('season', String(s));
        baseParams.set('episode', String(e));
    }
    if (title) baseParams.set('title', title);
    if (year) baseParams.set('year', year);

    const lanes = [
        `${BASE_URL}/api/mint-direct/api/v1/play?${baseParams.toString()}&providers=movieboxtv`,
        `${BASE_URL}/api/nflix-direct/api/v1/play?${baseParams.toString()}&providers=nflixmovies`,
        `${BASE_URL}/api/delta-direct/api/v1/play?${baseParams.toString()}&providers=dulopengu&lane=dulo`,
        `${BASE_URL}/api/elite-direct/api/v1/play?${baseParams.toString()}&eb_menu=5`,
        `${BASE_URL}/api/antova-direct/api/v1/play?${baseParams.toString()}&providers=antova`,
        `${BASE_URL}/api/nflix-direct/api/v1/mkv?${baseParams.toString()}&providers=mkv`,
        `${BASE_URL}/api/titan/play?${baseParams.toString()}&public_embed=1`,
    ];

    const responses = await Promise.allSettled(
        lanes.map(async url => {
            const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
            if (!res.ok) return null;
            return await res.json().catch(() => null);
        })
    );

    const allUrls = [];
    const seen = new Set();

    const addStream = (rawUrl, serverLabel, quality, explicitType, srcHeaders) => {
        if (!rawUrl || typeof rawUrl !== 'string') return;
        const finalUrl = isSyntheticGcdn(rawUrl) ? buildGcdnDataUri(rawUrl) : rawUrl;
        if (!finalUrl.startsWith('http') && !finalUrl.startsWith('data:')) return;
        if (seen.has(finalUrl)) return;
        seen.add(finalUrl);

        allUrls.push({
            url: finalUrl,
            server: `NFlix - ${serverLabel || 'Server'}`,
            quality: extractQuality(quality, serverLabel),
            type: detectType(finalUrl, explicitType),
            headers: srcHeaders || {
                'User-Agent': USER_AGENT,
                Referer: `${BASE_URL}/`,
                Origin: BASE_URL,
            },
        });
    };

    for (const r of responses) {
        if (r.status !== 'fulfilled' || !r.value || !r.value.ok) continue;
        const data = r.value;

        const candidateLists = [
            ...(Array.isArray(data.menuSources) ? data.menuSources : []),
            ...(Array.isArray(data.sources) ? data.sources : []),
        ];

        for (const item of candidateLists) {
            const streamUrl = item?.url || item?.directUrl || item?.hlsUrl || item?.progressiveUrl;
            const label = item?.label || item?.server || item?.provider || data.label || data.provider;
            addStream(streamUrl, label, item?.quality, item?.type || item?.kind);
        }

        const mainUrl = data.url || data.directUrl || data.hlsUrl || data.progressiveUrl;
        if (mainUrl) {
            const label = data.label || data.server || data.provider;
            addStream(mainUrl, label, data.quality, data.type || data.kind);
        }
    }

    if (!allUrls.length) return null;

    return formatStreamResult(allUrls);
}