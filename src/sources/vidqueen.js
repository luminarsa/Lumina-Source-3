const BASE_URL = 'https://api.vidqueen.st';
const ORIGIN = 'https://vidqueen.st';

const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9',
    Origin: ORIGIN,
    Referer: `${ORIGIN}/`,
    'Sec-Fetch-Site': 'same-site',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Dest': 'empty',
    'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
};

const PLAYBACK_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
    Origin: ORIGIN,
    Referer: `${ORIGIN}/`,
};

const SERVERS = [
    { key: 's1', label: 'Bloodstone', params: 'sources=s1&hevc=1' },
    { key: 's2', label: 'Garnet', params: 'sources=s2&hevc=1&vh=1' },
    { key: 's3', label: 'Ruby', params: 'sources=s3&hevc=1&vh=1' },
    { key: 's4', label: 'Obsidian', params: 'sources=s4&sw=1' },
    { key: 's5', label: 'Jet', params: 'sources=s5&hevc=1&vh=1' },
];

function normalizeQuality(q) {
    if (!q) return '1080p';
    const str = String(q).trim();
    return /^\d+$/.test(str) ? `${str}p` : str;
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const prefix = isTv
        ? `tv?id=${id}&season=${s || 1}&episode=${e || 1}&mode=json`
        : `movie?id=${id}&mode=json`;

    const responses = await Promise.allSettled(
        SERVERS.map(async (cfg) => {
            const url = `${BASE_URL}/${prefix}&${cfg.params}`;
            const res = await fetch(url, {
                headers: HEADERS,
                signal: AbortSignal.timeout(args?.config?.timeout || 10000),
            }).catch(() => null);

            if (!res || !res.ok) return null;
            const data = await res.json().catch(() => null);
            if (!data?.source) return null;

            return { cfg, data };
        })
    );

    const allUrls = [];
    const seenUrls = new Set();

    for (const r of responses) {
        if (r.status !== 'fulfilled' || !r.value?.data?.source) continue;
        const { cfg, data } = r.value;
        const src = data.source;
        const serverLabel = src.label || cfg.label;

        if (src.manifest && typeof src.manifest === 'string') {
            const lines = src.manifest.split('\n').map(l => l.trim());
            for (let i = 0; i < lines.length; i++) {
                if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
                    const inf = lines[i];
                    const streamUrl = lines[i + 1];
                    if (streamUrl && streamUrl.startsWith('http') && !seenUrls.has(streamUrl)) {
                        seenUrls.add(streamUrl);
                        let quality = '1080p';
                        const resMatch = inf.match(/RESOLUTION=\d+x(\d+)/i);
                        if (resMatch) {
                            quality = `${resMatch[1]}p`;
                        }
                        allUrls.push({
                            url: streamUrl,
                            server: `Vidqueen - ${serverLabel}`,
                            quality,
                            type: 'hls',
                            headers: PLAYBACK_HEADERS,
                        });
                    }
                }
            }
        }

        if (Array.isArray(src.qualities) && src.qualities.some(q => q.type === 'mp4')) {
            for (const q of src.qualities) {
                if (!q?.url || seenUrls.has(q.url)) continue;
                seenUrls.add(q.url);
                allUrls.push({
                    url: q.url,
                    server: `Vidqueen - ${serverLabel}`,
                    quality: normalizeQuality(q.quality),
                    type: 'mp4',
                    headers: PLAYBACK_HEADERS,
                });
            }
        }

        if (src.url && (!src.qualities || !src.qualities.some(q => q.type === 'mp4')) && !src.manifest) {
            if (!seenUrls.has(src.url)) {
                seenUrls.add(src.url);
                let rawQuality = '1080p';
                if (src.h) {
                    rawQuality = `${src.h}p`;
                } else if (src.qualities?.[0]?.quality && src.qualities[0].quality !== 'Auto') {
                    rawQuality = src.qualities[0].quality;
                }
                allUrls.push({
                    url: src.url,
                    server: `Vidqueen - ${serverLabel}`,
                    quality: normalizeQuality(rawQuality),
                    type: src.url.includes('.m3u8') ? 'hls' : 'mp4',
                    headers: PLAYBACK_HEADERS,
                });
            }
        }
    }

    if (!allUrls.length) return null;

    return {
        url: allUrls[0].url,
        headers: allUrls[0].headers,
        allUrls,
    };
}