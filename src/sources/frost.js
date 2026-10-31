import { fetchJson, resolveImdbId, resolveTmdbKey } from '../utils/helpers.js';

const BASE_URL = 'https://froststream.cloutteam.com';

export async function getStream(args) {
    const { id, s, e, sdk } = args || {};
    const isTv = s != null && e != null;
    const type = isTv ? 'series' : 'movie';
    const apiKey = resolveTmdbKey(args, sdk);

    const imdb = await resolveImdbId(id, isTv, apiKey);
    if (!imdb) return null;

    const url = isTv
        ? `${BASE_URL}/stream/series/${imdb}:${s}:${e}.json`
        : `${BASE_URL}/stream/movie/${imdb}.json`;

    const res = await fetchJson(url).catch(() => null);
    if (!res || !Array.isArray(res.streams) || !res.streams.length) return null;

    const allUrls = res.streams
        .filter(st => st.url)
        .map(st => ({
            url: st.url,
            server: `Frost - ${st.name || 'Server'}${st.title ? ` - ${st.title}` : ''}`,
            quality: 'Auto',
            type: st.url.includes('.m3u8') ? 'hls' : 'mp4',
            headers: st.behaviorHints?.proxyHeaders?.request || undefined,
            skipProxy: st.behaviorHints?.notWebReady === false,
        }));

    if (!allUrls.length) return null;

    return {
        url: allUrls[0].url,
        headers: allUrls[0].headers,
        allUrls,
    };
}