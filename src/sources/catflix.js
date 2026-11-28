import { formatStreamResult, USER_AGENT } from '../utils/helpers.js';

const SITE_ORIGIN = 'https://catflix.mov';
const CACHE_TTL_MS = 1800000;

let cachedBaseUrl = null;
let lastResolveAt = 0;

function extractWorkerBase(text) {
    if (!text) return null;
    const zcdnMatch = text.match(/["']?VITE_ZCDN_URL["']?\s*:\s*["'](https?:\/\/[^"']+)["']/i);
    if (zcdnMatch?.[1]) return zcdnMatch[1].replace(/\/+$/, '');

    const proxyDomainMatch = text.match(/["']?PROXY_WORKER_DOMAIN["']?\s*:\s*["']([a-z0-9.-]+)["']/i);
    if (proxyDomainMatch?.[1]) return `https://zcdn3.${proxyDomainMatch[1].toLowerCase()}`;

    const fallbackMatch = text.match(/FALLBACK_ZCDN\s*=\s*["'](https?:\/\/[^"']+)["']/i);
    if (fallbackMatch?.[1]) return fallbackMatch[1].replace(/\/+$/, '');

    return null;
}

async function resolveWorkerBase(force = false) {
    if (!force && cachedBaseUrl && Date.now() - lastResolveAt < CACHE_TTL_MS) {
        return cachedBaseUrl;
    }

    try {
        const homeRes = await fetch(`${SITE_ORIGIN}/`, {
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(6000),
        });
        const homeHtml = homeRes.ok ? await homeRes.text() : '';

        let base = extractWorkerBase(homeHtml);
        if (base) {
            cachedBaseUrl = base;
            lastResolveAt = Date.now();
            return base;
        }

        const scriptCandidates = [];
        const scriptRe = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
        let m;
        while ((m = scriptRe.exec(homeHtml)) !== null) {
            if (/config|worker-origin-rewrite/i.test(m[1])) {
                scriptCandidates.push(new URL(m[1], SITE_ORIGIN).href);
            }
        }
        if (!scriptCandidates.some(u => u.includes('worker-origin-rewrite'))) {
            scriptCandidates.push(`${SITE_ORIGIN}/worker-origin-rewrite.js`);
        }

        for (const scriptUrl of scriptCandidates) {
            try {
                const res = await fetch(scriptUrl, {
                    headers: {
                        'User-Agent': USER_AGENT,
                        Referer: `${SITE_ORIGIN}/`,
                    },
                    signal: AbortSignal.timeout(5000),
                });
                if (!res.ok) continue;
                const js = await res.text();
                base = extractWorkerBase(js);
                if (base) {
                    cachedBaseUrl = base;
                    lastResolveAt = Date.now();
                    return base;
                }
            } catch { }
        }
    } catch { }

    return cachedBaseUrl;
}

function applyRbToken(rawUrl, rb) {
    if (!rb) return rawUrl;
    try {
        const u = new URL(rawUrl);
        if (!/\/play\/[^/]+\//.test(u.pathname) || u.searchParams.has('_rb')) return rawUrl;
        u.searchParams.set('_rb', rb);
        return u.toString();
    } catch {
        return rawUrl;
    }
}

async function fetchCdn(baseUrl, path) {
    const res = await fetch(`${baseUrl}${path}`, {
        headers: {
            'User-Agent': USER_AGENT,
            Referer: `${SITE_ORIGIN}/`,
            Origin: SITE_ORIGIN,
        },
        signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    const isTv = s != null && e != null;
    const path = isTv
        ? `/cdn?tmdb=${id}&type=tv&season=${s}&episode=${e}`
        : `/cdn?tmdb=${id}&type=movie`;

    try {
        let baseUrl = await resolveWorkerBase(false);
        if (!baseUrl) return null;

        let data = null;
        try {
            data = await fetchCdn(baseUrl, path);
        } catch {
            baseUrl = await resolveWorkerBase(true);
            if (!baseUrl) return null;
            data = await fetchCdn(baseUrl, path);
        }

        if (!data || !data.ready || !data.url) return null;

        const streamUrl = applyRbToken(data.url, data.rb);
        const headers = {
            Referer: `${SITE_ORIGIN}/`,
            Origin: SITE_ORIGIN,
        };

        return formatStreamResult([{
            url: streamUrl,
            server: 'Catflix',
            quality: 'Auto',
            type: streamUrl.includes('.m3u8') ? 'hls' : 'mp4',
            headers,
        }]);
    } catch {
        return null;
    }
}