import { fetchCloudflare, formatStreamResult, USER_AGENT } from '../utils/helpers.js';

const BASE_URL = 'https://subzero.pw';

const PROVIDERS = [
    'febbox',
    'arc018',
    'primesrc',
    'play4u',
    'movieplex',
    'xpass',
];

const PROVIDER_NAMES = {
    febbox: 'Febbox',
    arc018: 'Kraken',
    primesrc: 'Loot',
    play4u: 'Anchor',
    movieplex: 'Yarr',
    xpass: 'JollyRoger',
};

const SKIP_PROVIDERS = [
    'xpass/fil1',
    'xpass/fil2',
    'xpass/fil3',
];

function parseJsonResponse(text) {
    if (!text) return null;
    const preMatch = text.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
    const raw = preMatch ? preMatch[1] : text;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function shouldSkipProvider(provider) {
    const low = String(provider || '').toLowerCase();
    return SKIP_PROVIDERS.some(skip => low === skip || low.startsWith(skip));
}

function formatServerLabel(providerFallback, src) {
    const rawProv = String(src?.provider || providerFallback || 'Server');
    const fam = rawProv.toLowerCase().split('/')[0];
    const baseName = PROVIDER_NAMES[fam] || rawProv;
    const suffix = src?.label && !/^auto$/i.test(String(src.label).trim())
        ? ` (${src.label})`
        : '';
    return `SubZero - ${baseName}${suffix}`;
}

function mapSources(data, providerFallback) {
    if (!Array.isArray(data?.sources) || !data.sources.length) return [];

    return data.sources
        .filter(src => {
            if (!src) return false;
            if (shouldSkipProvider(src.provider)) return false;
            const rawFile = src.file || src.url;
            return typeof rawFile === 'string' && (rawFile.startsWith('http') || rawFile.startsWith('/'));
        })
        .map(src => {
            const rawFile = src.file || src.url;
            const fileUrl = rawFile.startsWith('http')
                ? rawFile
                : `${BASE_URL}${rawFile.startsWith('/') ? '' : '/'}${rawFile}`;
            const mime = String(src.type || '').toLowerCase();
            const type = mime.includes('mpegurl') || mime === 'hls' || fileUrl.includes('.m3u8') || /\/hls\//i.test(fileUrl)
                ? 'hls'
                : (mime.includes('dash') || fileUrl.includes('.mpd') ? 'dash' : 'mp4');

            return {
                url: fileUrl,
                server: formatServerLabel(providerFallback, src),
                quality: src.label || 'Auto',
                type,
                headers: {
                    'User-Agent': USER_AGENT,
                    Referer: `${BASE_URL}/`,
                    Origin: BASE_URL,
                },
            };
        });
}

export async function getStream(args) {
    const { id, s, e, sdk } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const referer = isTv
        ? `${BASE_URL}/ajax/tvplayer.php?tmdb=${encodeURIComponent(id)}&s=${encodeURIComponent(s)}&e=${encodeURIComponent(e)}`
        : `${BASE_URL}/ajax/movplayer.php?tmdb=${encodeURIComponent(id)}`;

    const headers = {
        'User-Agent': USER_AGENT,
        Accept: '*/*',
        Referer: referer,
    };

    const buildUrl = provider => isTv
        ? `${BASE_URL}/ajax/tvplayer.php?action=sources&provider=${encodeURIComponent(provider)}&tmdb=${encodeURIComponent(id)}&s=${encodeURIComponent(s)}&e=${encodeURIComponent(e)}`
        : `${BASE_URL}/ajax/movplayer.php?action=sources&provider=${encodeURIComponent(provider)}&tmdb=${encodeURIComponent(id)}`;

    try {
        let gotAnyJson = false;

        const directResults = await Promise.allSettled(
            PROVIDERS.map(async provider => {
                const res = await fetch(buildUrl(provider), {
                    headers,
                    signal: AbortSignal.timeout(10000),
                });
                if (!res.ok) return [];
                const data = parseJsonResponse(await res.text());
                if (data && typeof data === 'object') gotAnyJson = true;
                return mapSources(data, provider);
            })
        );

        const allUrls = [];
        const seen = new Set();

        for (const r of directResults) {
            if (r.status !== 'fulfilled' || !Array.isArray(r.value)) continue;
            for (const item of r.value) {
                if (!item?.url || seen.has(item.url)) continue;
                seen.add(item.url);
                allUrls.push(item);
            }
        }

        if (!allUrls.length && !gotAnyJson && sdk?.flareSolverrUrl) {
            const cfResults = await Promise.allSettled(
                PROVIDERS.map(async provider => {
                    const cf = await fetchCloudflare(sdk, buildUrl(provider), { headers });
                    const data = cf?.response ? parseJsonResponse(cf.response) : null;
                    return mapSources(data, provider);
                })
            );

            for (const r of cfResults) {
                if (r.status !== 'fulfilled' || !Array.isArray(r.value)) continue;
                for (const item of r.value) {
                    if (!item?.url || seen.has(item.url)) continue;
                    seen.add(item.url);
                    allUrls.push(item);
                }
            }
        }

        if (!allUrls.length) return null;

        return formatStreamResult(allUrls);
    } catch {
        return null;
    }
}