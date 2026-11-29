import { formatStreamResult, USER_AGENT } from '../utils/helpers.js';

const BASE_URL = 'https://shrooms.llc';

function extractMeta(html, name) {
    const re1 = new RegExp(`<meta\\b[^>]*\\bname\\s*=\\s*["']${name}["'][^>]*\\bcontent\\s*=\\s*["']([^"']*)["']`, 'i');
    const re2 = new RegExp(`<meta\\b[^>]*\\bcontent\\s*=\\s*["']([^"']*)["'][^>]*\\bname\\s*=\\s*["']${name}["']`, 'i');
    return html.match(re1)?.[1] || html.match(re2)?.[1] || '';
}

function computeBootProof(bootToken, target, salt = '') {
    const input = `${String(salt || '')}|${String(bootToken || '')}|${String(target || '')}`;
    let r = 2166136261;
    let s = 2654435769;
    for (let i = 0; i < input.length; i++) {
        const c = input.charCodeAt(i);
        r = Math.imul(r ^ c, 16777619) >>> 0;
        s = Math.imul(s ^ (c + i), 2246822507) >>> 0;
    }
    return `${r.toString(36)}.${s.toString(36)}`;
}

function mergeCookies(existing, headers) {
    const map = new Map();
    if (existing) {
        for (const part of existing.split(';')) {
            const idx = part.indexOf('=');
            if (idx > 0) {
                map.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
            }
        }
    }
    const rawCookies = typeof headers?.getSetCookie === 'function'
        ? headers.getSetCookie()
        : (headers?.get('set-cookie') ? [headers.get('set-cookie')] : []);
    for (const raw of rawCookies) {
        const pair = String(raw || '').split(';')[0];
        const idx = pair.indexOf('=');
        if (idx > 0) {
            map.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
        }
    }
    return Array.from(map.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

function parseLookupResponse(text, contentType) {
    if (!String(contentType || '').toLowerCase().includes('application/x-ndjson')) {
        try {
            return JSON.parse(text);
        } catch { }
    }
    let result = null;
    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
            const parsed = JSON.parse(trimmed);
            if (parsed?.type === 'result') {
                result = parsed.data || null;
            }
        } catch { }
    }
    return result;
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const watchUrl = isTv
        ? `${BASE_URL}/tv/${encodeURIComponent(id)}`
        : `${BASE_URL}/movie/${encodeURIComponent(id)}`;

    try {
        const pageRes = await fetch(watchUrl, {
            headers: {
                'User-Agent': USER_AGENT,
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                Referer: `${BASE_URL}/`,
            },
            signal: AbortSignal.timeout(10000),
        });
        if (!pageRes.ok) return null;

        let cookieHeader = mergeCookies('', pageRes.headers);
        const finalUrl = pageRes.url || watchUrl;
        const html = await pageRes.text();

        const bootToken = extractMeta(html, 'c-boot');
        const salt = extractMeta(html, 'c-salt');
        if (!bootToken) return null;

        const targetKind = isTv ? 'series' : 'movie';
        const targetId = String(id).trim();
        const seasonStr = isTv ? String(Math.max(1, Number(s) || 1)) : '';
        const episodeStr = isTv ? String(Math.max(1, Number(e) || 1)) : '';
        const timestamp = String(Date.now());
        const randomStr = `${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 6)}`;
        const playerTarget = `${targetKind}:${targetId}:${seasonStr}:${episodeStr}|${timestamp}|${randomStr}`;

        const bootProof = computeBootProof(bootToken, playerTarget, salt);

        const lookupRes = await fetch(`${BASE_URL}/api/stream/lookup?stream=1`, {
            method: 'GET',
            headers: {
                'User-Agent': USER_AGENT,
                Accept: 'application/x-ndjson, application/json',
                Referer: finalUrl,
                'X-Player-Token': bootToken,
                'X-Player-Proof': bootProof,
                'X-Player-Target': playerTarget,
                ...(cookieHeader ? { Cookie: cookieHeader } : {}),
            },
            signal: AbortSignal.timeout(22000),
        });
        if (!lookupRes.ok) return null;

        cookieHeader = mergeCookies(cookieHeader, lookupRes.headers);
        const lookupText = await lookupRes.text();
        const lookupData = parseLookupResponse(lookupText, lookupRes.headers.get('content-type'));

        const streamToken = lookupData?.streamToken || '';
        const serverEntries = Object.entries(lookupData?.servers || {});
        if (!streamToken || !serverEntries.length) return null;

        const probeResults = await Promise.allSettled(
            serverEntries.map(async ([name, serverPath]) => {
                const playBase = new URL(serverPath, BASE_URL).href;
                const probeUrl = `${playBase}${playBase.includes('?') ? '&' : '?'}probe=1`;
                const res = await fetch(probeUrl, {
                    headers: {
                        'User-Agent': USER_AGENT,
                        Referer: finalUrl,
                        'X-Player-Token': streamToken,
                        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
                    },
                    signal: AbortSignal.timeout(8000),
                });
                if (!res.ok) return null;
                const probe = await res.json();
                const duration = Number(probe?.duration) || 0;
                if (!probe?.ok || (duration > 0 && duration <= 2)) return null;

                return {
                    name,
                    playBase,
                    height: Number(probe.height) || 0,
                    bandwidth: Number(probe.bandwidth) || 0,
                    ms: Number(probe.ms) || 0,
                    quality: String(probe.quality || ''),
                    kind: String(probe.kind || 'hls'),
                };
            })
        );

        const valid = probeResults
            .filter(r => r.status === 'fulfilled' && r.value)
            .map(r => r.value)
            .sort((a, b) => {
                if (b.height !== a.height) return b.height - a.height;
                if (b.bandwidth !== a.bandwidth) return b.bandwidth - a.bandwidth;
                return a.ms - b.ms;
            });

        if (!valid.length) return null;

        const allUrls = valid.map(item => {
            const url = `${item.playBase}${item.playBase.includes('?') ? '&' : '?'}st=${encodeURIComponent(streamToken)}`;
            return {
                url,
                server: `Shrooms - ${item.name}`,
                quality: item.quality || (item.height ? `${item.height}p` : 'Auto'),
                type: item.kind === 'media' ? 'mp4' : 'hls',
                headers: {
                    'User-Agent': USER_AGENT,
                    Referer: finalUrl,
                    Origin: BASE_URL,
                    'X-Player-Token': streamToken,
                    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
                },
            };
        });

        return formatStreamResult(allUrls);
    } catch {
        return null;
    }
}