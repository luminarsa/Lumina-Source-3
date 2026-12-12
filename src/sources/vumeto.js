import http2 from 'node:http2';
import https from 'node:https';
import net from 'node:net';
import { Duplex } from 'node:stream';
import tls from 'node:tls';
import zlib from 'node:zlib';
import { formatStreamResult } from '../utils/helpers.js';

const BASE_URL = 'https://player.vumeto.live';
const PARENT_ORIGIN = 'https://vumeto.live';
const EMBED_PLAYER_URL = `${BASE_URL}/embed/player?parentOrigin=${encodeURIComponent(PARENT_ORIGIN)}`;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

const PROVIDER_NAMES = {
    'cinelite-vault': 'Vault',
    'stream-library': 'Astra',
    uwu: 'Kumo',
    'moviebox-0930': 'Orion',
    streamm4u: 'Flux',
    'vidy-miami': 'Vega',
    play4u: 'Nova',
    hdmoviepoint: 'Atlas',
    aniembed: 'AniEmbed',
};

const DEFAULT_PROVIDERS = [
    'cinelite-vault',
    'stream-library',
    'uwu',
    'moviebox-0930',
    'streamm4u',
    'vidy-miami',
    'play4u',
    'hdmoviepoint',
    'aniembed',
];

const PLAYBACK_HEADERS = {
    'User-Agent': UA,
    Referer: `${BASE_URL}/`,
    Origin: BASE_URL,
};

function decodeBody(buf, encoding) {
    const enc = String(encoding || '').toLowerCase();
    if (enc.includes('br')) return zlib.brotliDecompressSync(buf).toString('utf8');
    if (enc.includes('gzip')) return zlib.gunzipSync(buf).toString('utf8');
    if (enc.includes('deflate')) return zlib.inflateSync(buf).toString('utf8');
    return buf.toString('utf8');
}

function createSplitTlsSocket(host, port = 443, alpn = ['h2', 'http/1.1']) {
    const raw = net.connect({ host, port, family: 4, autoSelectFamily: false });
    raw.setNoDelay(true);

    let splitDone = false;

    const bridge = new Duplex({
        write(chunk, encoding, callback) {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
            if (!splitDone && buf[0] === 0x16 && buf.length > 20) {
                splitDone = true;
                const sendSplit = () => {
                    if (raw.destroyed) return callback();
                    raw.write(buf.subarray(0, 5));
                    setTimeout(() => {
                        if (!raw.destroyed) {
                            raw.write(buf.subarray(5), callback);
                        } else {
                            callback();
                        }
                    }, 10);
                };
                if (raw.connecting) {
                    raw.once('connect', sendSplit);
                } else {
                    sendSplit();
                }
                return;
            }
            if (!raw.destroyed) {
                raw.write(buf, callback);
            } else {
                callback();
            }
        },
        read() {
            if (raw.isPaused()) raw.resume();
        },
        destroy(err, callback) {
            if (!raw.destroyed) raw.destroy(err);
            callback(err);
        },
    });

    raw.on('data', chunk => {
        if (!bridge.destroyed && !bridge.push(chunk)) {
            raw.pause();
        }
    });
    raw.on('end', () => {
        if (!bridge.destroyed) bridge.push(null);
    });
    raw.on('error', err => {
        if (!bridge.destroyed) bridge.destroy(err);
    });
    raw.on('close', () => {
        if (!bridge.destroyed) bridge.destroy();
    });

    return tls.connect({
        socket: bridge,
        servername: host,
        ALPNProtocols: alpn,
        minVersion: 'TLSv1.2',
    });
}

function createH2Client(origin) {
    const { hostname, port } = new URL(origin);
    const client = http2.connect(origin, {
        createConnection: () => createSplitTlsSocket(hostname, Number(port) || 443, ['h2']),
    });
    client.on('error', () => { });
    return client;
}

function h2Get(client, path, headers, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        if (!client || client.closed || client.destroyed) {
            return reject(new Error('HTTP/2 session closed'));
        }

        let settled = false;
        const req = client.request({
            ':method': 'GET',
            ':path': path,
            ...headers,
        });

        const cleanupListeners = () => {
            client.off('error', onClientError);
            client.off('close', onClientClose);
        };

        const fail = err => {
            if (settled) return;
            settled = true;
            cleanupListeners();
            reject(err);
        };

        const onClientError = err => fail(err || new Error('HTTP/2 error'));
        const onClientClose = () => fail(new Error('HTTP/2 closed'));

        client.once('error', onClientError);
        client.once('close', onClientClose);

        req.setTimeout(timeoutMs, () => {
            try { req.close(http2.constants.NGHTTP2_CANCEL); } catch { }
            fail(new Error('Timeout'));
        });

        let status = 0;
        let encoding = '';
        let location = '';
        const chunks = [];

        req.on('response', resHeaders => {
            status = Number(resHeaders[':status'] || 0);
            encoding = resHeaders['content-encoding'] || '';
            location = resHeaders['location'] || '';
        });

        req.on('data', chunk => chunks.push(chunk));

        req.on('end', () => {
            if (settled) return;
            settled = true;
            cleanupListeners();
            try {
                const body = decodeBody(Buffer.concat(chunks), encoding);
                resolve({ status, location, body });
            } catch (err) {
                reject(err);
            }
        });

        req.on('error', fail);
        req.end();
    });
}

function httpsGet(url, headers, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(url);
        const req = https.request(url, {
            method: 'GET',
            headers,
            agent: false,
            createConnection: () => createSplitTlsSocket(parsed.hostname, Number(parsed.port) || 443, ['http/1.1']),
            timeout: timeoutMs,
        }, res => {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => {
                try {
                    const body = decodeBody(Buffer.concat(chunks), res.headers['content-encoding']);
                    resolve({
                        status: res.statusCode || 0,
                        location: res.headers.location || '',
                        body,
                    });
                } catch (err) {
                    reject(err);
                }
            });
        });

        req.on('timeout', () => {
            req.destroy(new Error('Timeout'));
        });
        req.on('error', reject);
        req.end();
    });
}

async function requestGet(client, urlStr, headers, timeoutMs = 15000, redirects = 0) {
    const parsed = new URL(urlStr);
    let res = null;

    if (client && !client.closed && !client.destroyed && parsed.origin === BASE_URL) {
        try {
            res = await h2Get(client, `${parsed.pathname}${parsed.search}`, headers, timeoutMs);
        } catch {
            res = null;
        }
    }

    if (!res) {
        res = await httpsGet(urlStr, headers, timeoutMs);
    }

    if (res && [301, 302, 303, 307, 308].includes(res.status) && res.location && redirects < 3) {
        const nextUrl = new URL(res.location, urlStr).href;
        return requestGet(client, nextUrl, headers, timeoutMs, redirects + 1);
    }

    return res;
}

function extractMetaConfig(html) {
    if (!html) return { session: null, providers: [] };
    const metaTag = html.match(/<meta\b[^>]*name=["']vumeto-session["'][^>]*>/i)?.[0] || '';
    if (!metaTag) return { session: null, providers: [] };

    const session = metaTag.match(/\bcontent=["']([^"']+)["']/i)?.[1] || null;
    const rawProviders = metaTag.match(/\bdata-providers=["']([^"']+)["']/i)?.[1] || '';
    const providers = rawProviders
        .split(',')
        .map(p => p.trim())
        .filter(Boolean);

    return { session, providers };
}

function formatQuality(src) {
    const raw = src.label && /\d+p|4k/i.test(src.label)
        ? src.label
        : (src.quality || src.label || 'Auto');
    return /^auto$/i.test(String(raw).trim()) ? 'Auto' : String(raw).trim();
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const directEmbedUrl = isTv
        ? `${BASE_URL}/embed/tv/${encodeURIComponent(id)}/${encodeURIComponent(s)}/${encodeURIComponent(e)}`
        : `${BASE_URL}/embed/movie/${encodeURIComponent(id)}`;

    const navHeaders = {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
        'accept-encoding': 'gzip, deflate, br',
        referer: `${PARENT_ORIGIN}/`,
        'sec-ch-ua': '"Chromium";v="137", "Not_A Brand";v="24"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"Windows"',
        'sec-fetch-dest': 'iframe',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-site': 'same-site',
        'upgrade-insecure-requests': '1',
    };

    const client = createH2Client(BASE_URL);

    try {
        let activeReferer = EMBED_PLAYER_URL;
        let pageRes = await requestGet(client, EMBED_PLAYER_URL, navHeaders, 10000).catch(() => null);
        let meta = pageRes?.status === 200 ? extractMetaConfig(pageRes.body) : { session: null, providers: [] };

        if (!meta.session) {
            activeReferer = directEmbedUrl;
            pageRes = await requestGet(client, directEmbedUrl, navHeaders, 10000).catch(() => null);
            meta = pageRes?.status === 200 ? extractMetaConfig(pageRes.body) : { session: null, providers: [] };
        }

        if (!meta.session) return null;

        const providerList = (meta.providers.length ? meta.providers : DEFAULT_PROVIDERS)
            .filter(p => p !== 'febbox' && (!isTv || p !== 'cinelite-vault'));

        const apiHeaders = {
            'user-agent': UA,
            accept: '*/*',
            'accept-language': 'en-US,en;q=0.9',
            'accept-encoding': 'gzip, deflate, br',
            'cache-control': 'no-cache',
            pragma: 'no-cache',
            referer: activeReferer,
            'sec-ch-ua': '"Chromium";v="137", "Not_A Brand";v="24"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'sec-fetch-site': 'same-origin',
            'x-vumeto-session': meta.session,
        };

        const results = await Promise.allSettled(
            providerList.map(async providerId => {
                const params = new URLSearchParams({
                    type: isTv ? 'tv' : 'movie',
                    id: String(id),
                    ...(isTv ? { season: String(s), episode: String(e) } : {}),
                    provider: providerId,
                });

                const res = await requestGet(
                    client,
                    `${BASE_URL}/_player/open?${params.toString()}`,
                    apiHeaders,
                    15000
                );

                if (res?.status !== 200 || !res.body) return [];

                let data = null;
                try {
                    data = JSON.parse(res.body);
                } catch {
                    return [];
                }

                const sources = Array.isArray(data?.sources) ? data.sources : [];
                const providerLabel = PROVIDER_NAMES[providerId] || providerId;

                return sources
                    .map(src => {
                        const rawUrl = providerId === 'uwu'
                            ? (src?.url || src?.directUrl)
                            : (src?.directUrl || src?.url);
                        if (!rawUrl || typeof rawUrl !== 'string') return null;

                        const url = rawUrl.startsWith('http')
                            ? rawUrl
                            : `${BASE_URL}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;

                        const type = src.type === 'application/x-mpegurl' || url.includes('.m3u8')
                            ? 'hls'
                            : url.includes('.mpd')
                                ? 'dash'
                                : 'mp4';

                        return {
                            url,
                            server: `Vumeto - ${providerLabel}`,
                            quality: formatQuality(src),
                            type,
                            headers: PLAYBACK_HEADERS,
                        };
                    })
                    .filter(Boolean);
            })
        );

        const seen = new Set();
        const allUrls = [];

        for (const r of results) {
            if (r.status !== 'fulfilled' || !Array.isArray(r.value)) continue;
            for (const item of r.value) {
                if (!item?.url || seen.has(item.url)) continue;
                seen.add(item.url);
                allUrls.push(item);
            }
        }

        if (!allUrls.length) return null;

        return formatStreamResult(allUrls);
    } catch {
        return null;
    } finally {
        try {
            client.close();
        } catch { }
    }
}