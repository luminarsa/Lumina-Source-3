import { formatStreamResult, USER_AGENT } from '../utils/helpers.js';

const TARGET_PROVIDERS = ['vidsrc', 'twoembed', 'vidsrcpm', 'frembed', 'cinezo', 'vidora', 'vidrift'];

function getQualityWeight(quality) {
    const s = String(quality || '').toLowerCase();
    if (s === 'auto' || s === 'master') return 5000;
    if (s.includes('2160') || s.includes('4k')) return 2160;
    if (s.includes('1440') || s.includes('2k')) return 1440;
    if (s.includes('1080') || s.includes('1920x1080')) return 1080;
    if (s.includes('720') || s.includes('1280x720')) return 720;
    if (s.includes('480') || s.includes('854x480')) return 480;
    if (s.includes('360') || s.includes('640x360')) return 360;
    const m = s.match(/(\d+)p?/);
    if (m) return parseInt(m[1], 10);
    return 1;
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const type = (s != null && e != null) ? 'tv' : 'movie';
    const params = new URLSearchParams({
        type,
        id: String(id),
        providers: TARGET_PROVIDERS.join(','),
    });

    if (type === 'tv' && s != null && e != null) {
        params.set('s', String(s));
        params.set('e', String(e));
    }

    let data = null;
    try {
        const res = await fetch(`https://cdn.flixheaven.com/sources?${params.toString()}`, {
            headers: {
                Accept: 'application/json, text/plain, */*',
                Referer: 'https://flixheaven.com/',
                Origin: 'https://flixheaven.com',
                'User-Agent': USER_AGENT,
            },
            signal: AbortSignal.timeout(15000),
        });

        if (res.ok) {
            data = await res.json();
        }
    } catch { }

    if (!data?.streams?.length) return null;

    const streams = data.streams
        .filter(st => st && st.url && typeof st.url === 'string' && st.url.startsWith('http'))
        .map(st => ({
            url: st.url,
            server: `FlixHeaven - ${st.provider || 'Server'}`,
            quality: st.quality || 'Auto',
            type: st.type || (st.url.includes('.m3u8') ? 'hls' : 'mp4'),
            headers: {
                Referer: 'https://flixheaven.com/',
                Origin: 'https://flixheaven.com',
                'User-Agent': USER_AGENT,
            },
            ...(st.subtitles ? { subtitles: st.subtitles } : {}),
        }));

    if (!streams.length) return null;

    streams.sort((a, b) => getQualityWeight(b.quality) - getQualityWeight(a.quality));

    return formatStreamResult(streams);
}