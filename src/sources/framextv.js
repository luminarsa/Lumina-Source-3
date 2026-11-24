const FRAMEX_BASE = 'https://api.framextv.tech';
const STREAMOS_BASE = 'https://api.streamos.top';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

const FRAMEX_HEADERS = {
    'User-Agent': UA,
    Referer: 'https://framextv.cc/',
    Origin: 'https://framextv.cc',
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
};

const FRAMEX_PROVIDERS = [
    'royal_champion',
    'dragon_rider',
    'super_barbarian',
    'barbarian_king',
    'executioner',
    'giant',
    'bowler',
    'velarium',
    'skeleton_king',
];

const STREAMOS_HEADERS = {
    'User-Agent': UA,
    Referer: 'https://streamos.top/',
    Origin: 'https://streamos.top',
};

const STREAMOS_SERVERS = [
    'auto',
    'miami',
    'boise',
    'vegas',
    'reno',
    'oakland',
    'seattle',
    'phoenix',
    'atlanta',
    'portland',
    'austin',
    'dallas',
    'tampa',
    'orlando',
    'munich',
    'berlin',
    'france',
    'india',
    'mexico',
    'delhi',
];

export async function getStream(args) {
    const { id, s, e } = args || {};
    const isTv = s != null && e != null;

    const queryVariations = isTv
        ? [
            `type=tv&id=${id}&season=${s}&episode=${e}&s=${s}&e=${e}&codecs=hevc`,
            `type=tv&id=${id}&season=${s}&episode=${e}&s=${s}&e=${e}`,
        ]
        : [
            `type=movie&id=${id}&codecs=hevc`,
            `type=movie&id=${id}`,
        ];

    const framexUrls = [
        `${FRAMEX_BASE}/api/stream?${queryVariations[0]}`,
        ...FRAMEX_PROVIDERS.map(p => `${FRAMEX_BASE}/api/stream?${queryVariations[0]}&provider=${p}`),
        ...(isTv ? FRAMEX_PROVIDERS.slice(0, 4).map(p => `${FRAMEX_BASE}/api/stream?${queryVariations[1]}&provider=${p}`) : []),
    ];

    const streamOsBaseQuery = isTv
        ? `id=${id}&season=${s}&episode=${e}&kind=tv`
        : `id=${id}&kind=movie`;

    const allUrls = [];
    const seen = new Set();

    const framexPromises = Promise.all(
        framexUrls.map(url =>
            fetch(url, { headers: FRAMEX_HEADERS })
                .then(r => (r.ok ? r.json() : null))
                .catch(() => null)
        )
    );

    const streamOsChecks = Promise.all(
        STREAMOS_SERVERS.slice(0, 8).map(async server => {
            const serverParam = server === 'auto' ? '' : `&server=${server}`;
            const url = `${STREAMOS_BASE}/api/relay/hls?${streamOsBaseQuery}${serverParam}`;
            try {
                const res = await fetch(url, { method: 'HEAD', headers: STREAMOS_HEADERS });
                if (res.ok) {
                    return {
                        url,
                        server: `StreamOS - ${server.toUpperCase()}`,
                        quality: '1080p',
                        type: 'hls',
                        headers: STREAMOS_HEADERS,
                    };
                }
            } catch { }
            return null;
        })
    );

    const [framexResults, streamOsResults] = await Promise.all([framexPromises, streamOsChecks]);

    for (const data of framexResults) {
        if (!data?.success || !Array.isArray(data.sources)) continue;
        for (const src of data.sources) {
            if (!src?.url || seen.has(src.url)) continue;
            seen.add(src.url);
            allUrls.push({
                url: src.url,
                server: `FrameX - ${src.server || data.provider || 'Direct'}`,
                quality: src.quality || 'Auto',
                type: src.type || (src.url.includes('.m3u8') ? 'hls' : 'mp4'),
                ...(src.skipProxy !== undefined ? { skipProxy: src.skipProxy } : {}),
                headers: {
                    'User-Agent': UA,
                    Referer: 'https://framextv.cc/',
                    Origin: 'https://framextv.cc',
                },
            });
        }
    }

    for (const stream of streamOsResults) {
        if (stream && !seen.has(stream.url)) {
            seen.add(stream.url);
            allUrls.push(stream);
        }
    }

    if (!allUrls.length) return null;

    return {
        url: allUrls[0].url,
        headers: allUrls[0].headers,
        allUrls,
    };
}