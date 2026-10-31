import { fetchJson } from '../utils/helpers.js';

const BASE_URL = 'https://zcdn.bluevelvet.space';

export async function getStream(args) {
    const { id, s, e } = args || {};
    const isTv = s != null && e != null;

    const url = isTv
        ? `${BASE_URL}/cdn?tmdb=${id}&type=tv&season=${s}&episode=${e}`
        : `${BASE_URL}/cdn?tmdb=${id}&type=movie`;

    try {
        const res = await fetchJson(url);
        if (!res || !res.ready || !res.url) return null;

        const headers = {
            Referer: `${BASE_URL}/`,
            Origin: BASE_URL,
        };

        const allUrls = [{
            url: res.url,
            server: 'CineCat',
            quality: 'Auto',
            type: res.url.includes('.m3u8') ? 'hls' : 'mp4',
            headers,
        }];

        return {
            url: res.url,
            headers,
            allUrls,
        };
    } catch {
        return null;
    }
}