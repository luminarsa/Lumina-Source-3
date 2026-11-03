const BASE_URL = 'https://s.torrentio.to';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

const HEADERS = {
    'User-Agent': UA,
    Referer: 'https://stream.vidplay.to/',
    Origin: 'https://stream.vidplay.to',
    Accept: 'text/event-stream, */*',
    'Accept-Language': 'en-US,en;q=0.9',
};

const PLAYBACK_HEADERS = {
    'User-Agent': UA,
    Referer: 'https://stream.vidplay.to/',
    Origin: 'https://stream.vidplay.to',
};

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const targetUrl = isTv
        ? `${BASE_URL}/v1/sources/stream?type=tv&id=${id}&s=${s}&e=${e}`
        : `${BASE_URL}/v1/sources/stream?type=movie&id=${id}`;

    try {
        const res = await fetch(targetUrl, {
            headers: HEADERS,
            signal: AbortSignal.timeout(args?.config?.timeout || 25000),
        });

        if (!res.ok || !res.body) return null;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        const allUrls = [];
        const seen = new Set();

        outer: while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
                const trimmed = line.trim();
                if (trimmed === 'event: done') {
                    try { await reader.cancel(); } catch { }
                    break outer;
                }

                if (trimmed.startsWith('data: ')) {
                    try {
                        const data = JSON.parse(trimmed.slice(6));
                        if (Array.isArray(data?.sources)) {
                            for (const src of data.sources) {
                                if (!src?.url || seen.has(src.url)) continue;
                                seen.add(src.url);

                                const provName = src.provider?.name || data.provider?.name || 'Server';
                                const rawQ = src.quality ? String(src.quality).trim() : 'Auto';
                                const quality = /^\d+$/i.test(rawQ)
                                    ? `${rawQ}p`
                                    : /^\d+p$/i.test(rawQ)
                                        ? rawQ.toLowerCase()
                                        : rawQ;

                                const type = src.type || (src.url.includes('.m3u8') ? 'hls' : (src.url.includes('.mpd') ? 'dash' : 'mp4'));

                                allUrls.push({
                                    url: src.url,
                                    server: `Torrentio - ${provName}`,
                                    quality,
                                    type,
                                    headers: PLAYBACK_HEADERS,
                                });
                            }
                        }
                    } catch { }
                }
            }
        }

        if (buffer.trim().startsWith('data: ')) {
            try {
                const data = JSON.parse(buffer.trim().slice(6));
                if (Array.isArray(data?.sources)) {
                    for (const src of data.sources) {
                        if (!src?.url || seen.has(src.url)) continue;
                        seen.add(src.url);

                        const provName = src.provider?.name || data.provider?.name || 'Server';
                        const rawQ = src.quality ? String(src.quality).trim() : 'Auto';
                        const quality = /^\d+$/i.test(rawQ)
                            ? `${rawQ}p`
                            : /^\d+p$/i.test(rawQ)
                                ? rawQ.toLowerCase()
                                : rawQ;

                        const type = src.type || (src.url.includes('.m3u8') ? 'hls' : (src.url.includes('.mpd') ? 'dash' : 'mp4'));

                        allUrls.push({
                            url: src.url,
                            server: `Torrentio - ${provName}`,
                            quality,
                            type,
                            headers: PLAYBACK_HEADERS,
                        });
                    }
                }
            } catch { }
        }

        if (!allUrls.length) return null;

        return {
            url: allUrls[0].url,
            headers: allUrls[0].headers,
            allUrls,
        };
    } catch {
        return null;
    }
}