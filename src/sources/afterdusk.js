import crypto from 'node:crypto';
import { formatStreamResult, USER_AGENT } from '../utils/helpers.js';

const BASE_URL = 'https://afterdusk.app';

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
    const rawCookies = typeof headers.getSetCookie === 'function'
        ? headers.getSetCookie()
        : (headers.get('set-cookie') ? [headers.get('set-cookie')] : []);
    for (const raw of rawCookies) {
        const pair = String(raw || '').split(';')[0];
        const idx = pair.indexOf('=');
        if (idx > 0) {
            map.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
        }
    }
    return Array.from(map.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

function solvePow(challenge, difficulty = 16) {
    const fullBytes = Math.floor(difficulty / 8);
    const remBits = difficulty % 8;
    const mask = remBits ? (0xff << (8 - remBits)) & 0xff : 0;

    for (let n = 0; n < 1e7; n++) {
        const digest = crypto.createHash('sha256').update(`${challenge}:${n}`).digest();
        let ok = true;
        for (let i = 0; i < fullBytes; i++) {
            if (digest[i] !== 0) {
                ok = false;
                break;
            }
        }
        if (ok && (!remBits || (digest[fullBytes] & mask) === 0)) {
            return n;
        }
    }
    return null;
}

async function resolveScreen(screen, sourcePath, baseHeaders) {
    const initCall = async (body) => {
        const res = await fetch(`${BASE_URL}/api/playback/init`, {
            method: 'POST',
            headers: {
                ...baseHeaders,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return null;
        return await res.json();
    };

    const challengeData = await initCall({ path: sourcePath });
    if (!challengeData || typeof challengeData.challenge !== 'string') return null;

    const difficulty = Number(challengeData.difficulty) || 16;
    const solution = solvePow(challengeData.challenge, difficulty);
    if (solution == null) return null;

    const verifyData = await initCall({
        path: sourcePath,
        challenge: challengeData.challenge,
        solution,
    });
    if (!verifyData?.token) return null;

    const sourceRes = await fetch(`${BASE_URL}${sourcePath}`, {
        method: 'POST',
        headers: {
            ...baseHeaders,
            'X-Astra-Playback': verifyData.token,
        },
        signal: AbortSignal.timeout(8000),
    });
    if (!sourceRes.ok) return null;

    const data = await sourceRes.json();
    if (!data?.url || typeof data.url !== 'string') return null;

    const fullUrl = data.url.startsWith('http')
        ? data.url
        : new URL(data.url, BASE_URL).href;

    const type = data.type === 'mp4' || data.type === 'dash' || data.type === 'hls'
        ? data.type
        : (fullUrl.includes('.m3u8') ? 'hls' : (fullUrl.includes('.mpd') ? 'dash' : 'mp4'));

    return {
        url: fullUrl,
        server: `Afterdusk - ${data.name || screen.name || screen.id}`,
        quality: data.quality || 'Auto',
        type,
        headers: {
            'User-Agent': USER_AGENT,
            Referer: `${BASE_URL}/`,
            Origin: BASE_URL,
            ...(data.headers && typeof data.headers === 'object' ? data.headers : {}),
        },
    };
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const season = isTv ? (Number(s) || 1) : 1;
    const episode = isTv ? (Number(e) || 1) : 1;
    const prefix = isTv ? `tv-${id}` : `movie-${id}`;
    const watchUrl = `${BASE_URL}/watch/${encodeURIComponent(prefix)}?season=${encodeURIComponent(season)}&episode=${encodeURIComponent(episode)}`;

    try {
        const statusRes = await fetch(`${BASE_URL}/api/status`, {
            headers: {
                'User-Agent': USER_AGENT,
                Accept: '*/*',
                Referer: watchUrl,
            },
            signal: AbortSignal.timeout(8000),
        });
        if (!statusRes.ok) return null;

        let cookieHeader = mergeCookies('', statusRes.headers);

        const screensRes = await fetch(`${BASE_URL}/api/screens`, {
            headers: {
                'User-Agent': USER_AGENT,
                Accept: 'application/json',
                Referer: watchUrl,
                ...(cookieHeader ? { Cookie: cookieHeader } : {}),
            },
            signal: AbortSignal.timeout(6000),
        });
        if (!screensRes.ok) return null;

        cookieHeader = mergeCookies(cookieHeader, screensRes.headers);
        const screensData = await screensRes.json();
        const screens = Array.isArray(screensData?.screens) ? screensData.screens : [];
        if (!screens.length) return null;

        const baseHeaders = {
            'User-Agent': USER_AGENT,
            Accept: '*/*',
            Origin: BASE_URL,
            Referer: watchUrl,
            ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        };

        const results = [];
        for (let i = 0; i < screens.length; i += 7) {
            const batch = screens.slice(i, i + 7);
            const settled = await Promise.allSettled(
                batch.map(screen => {
                    const sourcePath = `/api/sources/${encodeURIComponent(prefix)}?season=${encodeURIComponent(season)}&episode=${encodeURIComponent(episode)}&screen=${encodeURIComponent(screen.id)}`;
                    return resolveScreen(screen, sourcePath, baseHeaders);
                })
            );
            for (const item of settled) {
                if (item.status === 'fulfilled' && item.value) {
                    results.push(item.value);
                }
            }
        }

        return formatStreamResult(results);
    } catch {
        return null;
    }
}