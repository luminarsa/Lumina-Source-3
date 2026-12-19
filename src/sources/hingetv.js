import { formatStreamResult, USER_AGENT } from '../utils/helpers.js';

const BASE_URL = 'https://hingetv.fun';

const HEADERS = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json, text/plain, */*',
    Referer: `${BASE_URL}/`,
    Origin: BASE_URL,
    'Accept-Language': 'en-US,en;q=0.9',
};

const PLAYBACK_HEADERS = {
    'User-Agent': USER_AGENT,
    Referer: `${BASE_URL}/`,
    Origin: BASE_URL,
};

const DEFAULT_PROVIDERS = [
    { provider: 'cinezo', server: '', name: 'Cinezo · Punkflix' },
    { provider: 'cinevids', server: '', name: 'CineVids · Castle' },
    { provider: 'fprime', server: '', name: 'FPrime · Astra' },
    { provider: 'vidy', server: '', name: 'Vidy' },
    { provider: 'cinesrc', server: '', name: 'CineSrc · Nebula' },
    { provider: 'vidnext', server: '', name: 'VidNext' },
];

function extractInitialStream(html) {
    if (!html) return null;
    const match = html.match(/window\.__INITIAL_STREAM__\s*=\s*(\{[\s\S]*?\});/);
    if (!match?.[1]) return null;
    try {
        return JSON.parse(match[1]);
    } catch {
        return null;
    }
}

function extractProviders(html) {
    if (!html) return DEFAULT_PROVIDERS;
    const match = html.match(/const\s+PROVIDERS\s*=\s*(\[\s*\{[\s\S]*?\}\s*\]);/i);
    if (!match?.[1]) return DEFAULT_PROVIDERS;
    try {
        const parsed = (new Function(`return ${match[1]}`))();
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch { }
    return DEFAULT_PROVIDERS;
}

function resolveStreamUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('http')) return trimmed;
    if (trimmed.startsWith('/api/')) return `${BASE_URL}/embed${trimmed}`;
    return new URL(trimmed, BASE_URL).href;
}

function detectType(url, explicitType) {
    const t = String(explicitType || '').toLowerCase();
    if (t === 'dash' || t === 'mpd' || /\.mpd(\?|$)/i.test(url)) return 'dash';
    if (t === 'mp4' || /\.mp4(\?|$)/i.test(url)) return 'mp4';
    return 'hls';
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const type = isTv ? 'tv' : 'movie';
    const embedPath = isTv
        ? `/embed/tv/${encodeURIComponent(id)}/${encodeURIComponent(s)}/${encodeURIComponent(e)}`
        : `/embed/movie/${encodeURIComponent(id)}`;
    const embedUrl = `${BASE_URL}${embedPath}`;

    try {
        const pageRes = await fetch(embedUrl, {
            headers: {
                'User-Agent': USER_AGENT,
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                Referer: `${BASE_URL}/`,
            },
            signal: AbortSignal.timeout(8000),
        });

        if (!pageRes.ok) return null;
        const html = await pageRes.text();

        const allUrls = [];
        const seen = new Set();

        const initialStream = extractInitialStream(html);
        if (initialStream?.success && initialStream.streamUrl) {
            const rawUrl = resolveStreamUrl(initialStream.streamUrl);
            if (rawUrl && !seen.has(rawUrl)) {
                seen.add(rawUrl);
                allUrls.push({
                    url: rawUrl,
                    server: `HingeTV - ${initialStream.server || 'Initial'}`,
                    quality: 'Auto',
                    type: detectType(rawUrl, initialStream.streamType),
                    headers: PLAYBACK_HEADERS,
                });
            }
        }

        const providers = extractProviders(html);

        const apiParams = {
            type,
            id: String(id),
            s: isTv ? String(s) : '1',
            e: isTv ? String(e) : '1',
        };

        const settled = await Promise.allSettled(
            providers.map(async p => {
                const qs = new URLSearchParams({
                    provider: p.provider,
                    ...apiParams,
                });
                if (p.server) qs.set('server', p.server);

                const apiUrl = `${BASE_URL}/embed/api/stream?${qs.toString()}`;
                const res = await fetch(apiUrl, {
                    headers: {
                        ...HEADERS,
                        Referer: embedUrl,
                    },
                    signal: AbortSignal.timeout(10000),
                });
                if (!res.ok) return null;
                const data = await res.json().catch(() => null);
                return { p, data };
            })
        );

        for (const r of settled) {
            if (r.status !== 'fulfilled' || !r.value?.data) continue;
            const { p, data } = r.value;
            if (!data.success && !data.streamUrl) continue;

            const streamUrl = resolveStreamUrl(data.streamUrl);
            if (!streamUrl || seen.has(streamUrl)) continue;
            seen.add(streamUrl);

            allUrls.push({
                url: streamUrl,
                server: `HingeTV - ${data.server || p.name || p.provider}`,
                quality: 'Auto',
                type: detectType(streamUrl, data.streamType),
                headers: PLAYBACK_HEADERS,
            });
        }

        if (!allUrls.length) return null;

        return formatStreamResult(allUrls);
    } catch {
        return null;
    }
}