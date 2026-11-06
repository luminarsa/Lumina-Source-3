const BASE_URL = 'https://providers.nexa.mov';
const DEC_API = 'https://enc-dec.app/api';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

const HEADERS = {
    'User-Agent': UA,
    Referer: 'https://nexa.mov/',
    Origin: 'https://nexa.mov',
};

const PLAYBACK_HEADERS = {
    'User-Agent': UA,
    Referer: 'https://nexa.mov/',
    Origin: 'https://nexa.mov',
};

const ANIME_SERVERS = new Set(['kyoto', 'tokyo', 'hokkaido', 'fuji']);

function extractUrls(result, serverName) {
    const urls = [];
    if (!result) return urls;

    const data = typeof result === 'string' && (result.startsWith('{') || result.startsWith('['))
        ? JSON.parse(result)
        : result;

    if (typeof data === 'string' && /^https?:\/\//.test(data)) {
        urls.push({
            url: data,
            server: `Nexa - ${serverName}`,
            quality: 'Auto',
            type: data.includes('.m3u8') ? 'hls' : (data.includes('.mpd') ? 'dash' : 'mp4'),
            headers: PLAYBACK_HEADERS,
        });
        return urls;
    }

    const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.sources)
            ? data.sources
            : Array.isArray(data?.streams)
                ? data.streams
                : Array.isArray(data?.playlist)
                    ? data.playlist
                    : [];

    for (const item of list) {
        const streamUrl = item?.url || item?.file || item?.src || (typeof item === 'string' ? item : null);
        if (!streamUrl || typeof streamUrl !== 'string' || !streamUrl.startsWith('http')) continue;

        let quality = item.quality || item.label || 'Auto';
        if (/^\d+$/i.test(quality)) quality = `${quality}p`;

        urls.push({
            url: streamUrl,
            server: `Nexa - ${item.server || item.name || serverName}`,
            quality,
            type: item.type || (streamUrl.includes('.m3u8') ? 'hls' : (streamUrl.includes('.mpd') ? 'dash' : 'mp4')),
            headers: PLAYBACK_HEADERS,
        });
    }

    if (data?.url && typeof data.url === 'string' && data.url.startsWith('http')) {
        urls.push({
            url: data.url,
            server: `Nexa - ${data.server || serverName}`,
            quality: data.quality || 'Auto',
            type: data.type || (data.url.includes('.m3u8') ? 'hls' : (data.url.includes('.mpd') ? 'dash' : 'mp4')),
            headers: PLAYBACK_HEADERS,
        });
    }

    return urls;
}

async function getAvailableServers() {
    try {
        const res = await fetch(`${BASE_URL}/v1/status`, {
            headers: HEADERS,
            signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return ['charlotte', 'albuquerque', 'denver'];
        const json = await res.json();
        const sources = Array.isArray(json?.sources) ? json.sources : [];
        const active = sources
            .map(s => s?.codename)
            .filter(name => name && !ANIME_SERVERS.has(name));
        return active.length > 0 ? active : ['charlotte', 'albuquerque', 'denver'];
    } catch {
        return ['charlotte', 'albuquerque', 'denver'];
    }
}

async function resolveServer(server, targetUrl) {
    try {
        const encRes = await fetch(`${DEC_API}/enc-nexa?url=${encodeURIComponent(targetUrl)}`, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(8000),
        });
        if (!encRes.ok) return null;
        const encJson = await encRes.json();
        if (encJson?.status !== 200 || !encJson.result) return null;

        const payloadBuffer = Buffer.from(encJson.result, 'base64');

        const playlistRes = await fetch(`${BASE_URL}/v1/playlist`, {
            method: 'POST',
            headers: {
                ...HEADERS,
                'Content-Type': 'application/octet-stream',
            },
            body: payloadBuffer,
            signal: AbortSignal.timeout(10000),
        });
        if (!playlistRes.ok) return null;

        const playlistBytes = await playlistRes.arrayBuffer();
        const hexData = Buffer.from(playlistBytes).toString('hex');
        if (!hexData) return null;

        const decRes = await fetch(`${DEC_API}/dec-nexa`, {
            method: 'POST',
            headers: {
                'User-Agent': UA,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ text: hexData, server }),
            signal: AbortSignal.timeout(8000),
        });
        if (!decRes.ok) return null;
        const decJson = await decRes.json();
        if (decJson?.status !== 200 || !decJson.result) return null;

        return { server, result: decJson.result };
    } catch {
        return null;
    }
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const servers = await getAvailableServers();
    const targetServers = servers.slice(0, 3);

    const responses = await Promise.allSettled(
        targetServers.map(server => {
            const url = isTv
                ? `https://providers.nexa.mov/?platform=tmdb&id=${id}&server=${server}&season=${s}&episode=${e}`
                : `https://providers.nexa.mov/?platform=tmdb&id=${id}&server=${server}`;
            return resolveServer(server, url);
        })
    );

    const allUrls = [];
    const seen = new Set();

    for (const res of responses) {
        if (res.status !== 'fulfilled' || !res.value?.result) continue;
        const { server, result } = res.value;
        const found = extractUrls(result, server);
        for (const item of found) {
            if (!item?.url || seen.has(item.url)) continue;
            seen.add(item.url);
            allUrls.push(item);
        }
    }

    if (!allUrls.length) return null;

    return {
        url: allUrls[0].url,
        headers: allUrls[0].headers,
        allUrls,
    };
}