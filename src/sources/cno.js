
import { fetchText, formatStreamResult, USER_AGENT } from '../utils/helpers.js';

const PROVIDERS = [
    {
        name: 'Dexter',
        baseUrl: 'https://dexter.pw',
        priority: [21, ...Array.from({ length: 50 }, (_, i) => i + 1).filter(i => i !== 21)],
        version: '?v=3',
    },
    {
        name: 'Cno',
        baseUrl: 'https://cno.to',
        priority: Array.from({ length: 50 }, (_, i) => i + 1),
        version: '',
    },
];

const BETA_URL = 'https://beta.cno.to';

function getQualityWeight(quality) {
    const s = String(quality || '').toLowerCase();
    if (s === 'auto' || s === 'master') return 5000;
    if (s.includes('2160') || s.includes('4k')) return 2160;
    if (s.includes('1440') || s.includes('2k')) return 1440;
    if (s.includes('1080') || s.includes('1920x1080')) return 1080;
    if (s.includes('720') || s.includes('1280x720')) return 720;
    if (s.includes('480') || s.includes('854x480')) return 480;
    if (s.includes('360') || s.includes('640x360')) return 360;
    const m = s.match(/(\d+)x(\d+)/);
    if (m) return parseInt(m[2], 10);
    const p = s.match(/(\d+)p/);
    if (p) return parseInt(p[1], 10);
    return 1;
}

function getHeaders(baseUrl) {
    return {
        Accept: 'application/json, text/plain, */*',
        Referer: `${baseUrl}/`,
        Origin: baseUrl,
        'User-Agent': USER_AGENT,
    };
}

function parseStream(raw, provider, serverNum, baseUrl) {
    if (!raw || raw.includes('"error":')) return null;

    if (raw.includes('#EXTM3U')) {
        const lines = raw.split('\n');
        let streamUrl = null;
        let quality = 'Auto';

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();

            if (line.startsWith('#EXT-X-STREAM-INF:')) {
                const resMatch = line.match(/RESOLUTION=(\d+x\d+)/);
                if (resMatch) quality = resMatch[1];

                const nextLine = lines[i + 1]?.trim();

                if (nextLine && !nextLine.startsWith('#')) {
                    streamUrl = nextLine;
                    break;
                }
            }
        }

        if (!streamUrl) {
            for (const line of lines) {
                const trimmed = line.trim();

                if (trimmed && !trimmed.startsWith('#')) {
                    streamUrl = trimmed;
                    break;
                }
            }
        }

        if (streamUrl) {
            if (streamUrl.startsWith('/')) {
                streamUrl = `${baseUrl}${streamUrl}`;
            }

            return {
                url: streamUrl,
                server: `${provider} - Server ${serverNum} (${quality})`,
                quality,
                type: 'hls',
                headers: {
                    Referer: `${baseUrl}/`,
                    Origin: baseUrl,
                },
            };
        }
    }

    try {
        const json = JSON.parse(raw);
        const jsonUrl = json.url || json.file || json.stream;

        if (jsonUrl && typeof jsonUrl === 'string' && jsonUrl.startsWith('http')) {
            const quality = json.quality || 'Auto';

            return {
                url: jsonUrl,
                server: `${provider} - Server ${serverNum} (${quality})`,
                quality,
                type: jsonUrl.includes('.m3u8') ? 'hls' : 'mp4',
                headers: {
                    Referer: `${baseUrl}/`,
                    Origin: baseUrl,
                },
            };
        }
    } catch { }

    return null;
}

async function probeServer(provider, serverNum, id, isTv, s, e) {
    const { baseUrl, version } = provider;

    const url = isTv
        ? `${baseUrl}/api/s/${serverNum}/tv/${id}/${s}/${e}${version}`
        : `${baseUrl}/api/s/${serverNum}/movie/${id}${version}`;

    try {
        const raw = await fetchText(url, {
            headers: getHeaders(baseUrl),
            signal: AbortSignal.timeout(6000),
        });

        return parseStream(raw, provider.name, serverNum, baseUrl);
    } catch {
        return null;
    }
}

async function probeBeta(id, isTv, s, e) {
    const url = isTv
        ? `${BETA_URL}/screen/master/tv/${id}/${s}/${e}`
        : `${BETA_URL}/screen/master/movie/${id}`;

    try {
        const res = await fetch(url, {
            headers: {
                Accept: '*/*',
                Referer: `${BETA_URL}/`,
                Origin: BETA_URL,
                'User-Agent': USER_AGENT,
            },
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok) return null;

        const raw = await res.text();

        if (!raw || !raw.includes('#EXTM3U')) return null;

        return {
            url,
            server: 'Cno - Beta Master',
            quality: 'Auto',
            type: 'hls',
            headers: {
                Referer: `${BETA_URL}/`,
                Origin: BETA_URL,
            },
        };
    } catch {
        return null;
    }
}

export async function getStream(args) {
    const { id, s, e } = args || {};

    if (!id) return null;

    const isTv = s != null && e != null;

    const probes = PROVIDERS.flatMap(provider =>
        provider.priority.map(serverNum =>
            probeServer(provider, serverNum, id, isTv, s, e)
        )
    );

    const betaProbe = probeBeta(id, isTv, s, e);

    const results = await Promise.all([...probes, betaProbe]);
    const valid = results.filter(Boolean);

    if (!valid.length) return null;

    valid.sort((a, b) => getQualityWeight(b.quality) - getQualityWeight(a.quality));

    return {
        url: valid[0].url,
        headers: valid[0].headers,
        allUrls: valid,
    };
}