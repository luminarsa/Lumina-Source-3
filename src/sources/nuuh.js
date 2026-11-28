import { formatStreamResult, USER_AGENT } from '../utils/helpers.js';

const BASE_URL = 'https://nuuh.lat';
const SECRET = 'nf_src_2026_v4_9xK7mP2q';

const SERVERS = [
    { key: 's2', label: 'NEON' },
    { key: 's1', label: 'AZURE 4K' },
    { key: 's4', label: 'MUXE' },
    { key: 's5', label: 'MOB' },
    { key: 's3', label: 'SPIDER' },
];

function hashPair(input) {
    let t = 0x811c9dc5;
    let r = 0x9e3779b9;
    for (let i = 0; i < input.length; i++) {
        const c = input.charCodeAt(i);
        t ^= c;
        t = Math.imul(t, 0x1000193);
        r ^= c + (255 & i);
        r = Math.imul(r, 0x85ebca6b);
    }
    const n = (t >>> 0).toString(16).padStart(8, '0');
    const l = (r >>> 0).toString(16).padStart(8, '0');
    return `${n}${l}`;
}

function xorEncode(text, key) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
        out += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
    }
    return Buffer.from(out, 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

function buildSourceRequest({ id, type, slot, season, episode }) {
    const ts = Date.now();
    const nonce = Math.random().toString(36).slice(2, 10);
    const payload = {
        m: String(id),
        t: type,
        k: slot,
        ...(type === 'tv' ? { s: season || 1, e: episode || 1 } : {}),
        ts,
        n: nonce,
    };
    const p = xorEncode(JSON.stringify(payload), `${SECRET}:${ts}`);
    const pathHash = hashPair(`${id}:${slot}:${ts}:${nonce}:${SECRET}`);
    const sig = hashPair(`${pathHash}|${p}|${ts}|${SECRET}`);
    const headerToken = hashPair(`hdr|${pathHash}|${sig}|${SECRET}`);
    return {
        url: `${BASE_URL}/api/sources/${pathHash}`,
        headerToken,
        body: { p, ts, sig },
    };
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const type = isTv ? 'tv' : 'movie';
    const season = isTv ? Number(s) || 1 : undefined;
    const episode = isTv ? Number(e) || 1 : undefined;
    const referer = isTv
        ? `${BASE_URL}/play/${id}/${season}/${episode}`
        : `${BASE_URL}/play/${id}`;

    try {
        const results = await Promise.allSettled(
            SERVERS.map(async ({ key, label }) => {
                const req = buildSourceRequest({ id, type, slot: key, season, episode });
                const res = await fetch(req.url, {
                    method: 'POST',
                    headers: {
                        'User-Agent': USER_AGENT,
                        'Content-Type': 'application/json',
                        Accept: 'application/x-ndjson, application/json',
                        Origin: BASE_URL,
                        Referer: referer,
                        'x-zxc-client': req.headerToken,
                    },
                    body: JSON.stringify({
                        ...req.body,
                        stream: true,
                    }),
                    signal: AbortSignal.timeout(10000),
                });

                if (!res.ok) return [];

                const rawText = await res.text();
                const contentType = res.headers.get('content-type') || '';
                const streams = [];

                if (contentType.includes('application/x-ndjson')) {
                    for (const line of rawText.split('\n')) {
                        const trimmed = line.trim();
                        if (!trimmed) continue;
                        try {
                            const parsed = JSON.parse(trimmed);
                            if (parsed?.type === 'stream' && parsed.stream) {
                                streams.push(parsed.stream);
                            } else if (Array.isArray(parsed?.streams)) {
                                streams.push(...parsed.streams);
                            }
                        } catch { }
                    }
                } else {
                    const parsed = JSON.parse(rawText);
                    if (Array.isArray(parsed?.streams)) {
                        streams.push(...parsed.streams);
                    }
                }

                return streams.map(item => ({ item, slotLabel: label }));
            })
        );

        const seen = new Set();
        const allUrls = [];

        for (const res of results) {
            if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
            for (const { item, slotLabel } of res.value) {
                const rawUrl = item?.workerProxyUrl || item?.url;
                if (!rawUrl || typeof rawUrl !== 'string') continue;

                const fullUrl = rawUrl.startsWith('http')
                    ? rawUrl
                    : new URL(rawUrl, BASE_URL).href;

                if (seen.has(fullUrl)) continue;
                seen.add(fullUrl);

                allUrls.push({
                    url: fullUrl,
                    server: `NUUH - ${item.name || slotLabel}`,
                    quality: item.quality || (item.resolution ? `${item.resolution}p` : 'Auto'),
                    type: item.format === 'mp4' ? 'mp4' : 'hls',
                    headers: {
                        'User-Agent': USER_AGENT,
                        Referer: `${BASE_URL}/`,
                        Origin: BASE_URL,
                    },
                });
            }
        }

        return formatStreamResult(allUrls);
    } catch {
        return null;
    }
}