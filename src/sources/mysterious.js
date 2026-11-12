import { fetchJson } from '../utils/helpers.js';

const BASE_URL = 'https://atlantic.speedoflight.buzz';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

function normalizeQuality(q) {
    if (!q) return '1080p';
    const str = String(q).trim();
    return /^\d+$/.test(str) ? `${str}p` : str;
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const season = s || 1;
    const episode = e || 1;

    const targetUrl = isTv
        ? `${BASE_URL}/api/embed?tmdb_id=${encodeURIComponent(id)}&type=series&season=${encodeURIComponent(season)}&episode=${encodeURIComponent(episode)}`
        : `${BASE_URL}/api/embed?tmdb_id=${encodeURIComponent(id)}`;

    try {
        const payload = await fetchJson(targetUrl, {
            headers: {
                'User-Agent': UA,
                Accept: 'application/json',
            },
            signal: AbortSignal.timeout(args?.config?.timeout || 10000),
        });

        if (!payload || (!Array.isArray(payload.qualities) && !payload.download_url && !payload.url)) {
            return null;
        }

        const allUrls = [];
        const seenUrls = new Set();

        if (Array.isArray(payload.qualities)) {
            for (const item of payload.qualities) {
                if (!item || !item.url || seenUrls.has(item.url)) continue;

                const qualLabel = String(item.quality || '').trim();
                if (qualLabel.toUpperCase() === 'ORG') continue;

                seenUrls.add(item.url);
                const quality = normalizeQuality(qualLabel || '1080p');
                const sizeText = item.sizeText ? ` (${item.sizeText})` : '';

                const ext = item.url.split('?')[0].split('.').pop()?.toLowerCase();
                const type = ext === 'm3u8' || item.url.includes('.m3u8')
                    ? 'hls'
                    : (ext === 'mpd' || item.url.includes('.mpd') ? 'dash' : (ext === 'mkv' ? 'mkv' : 'mp4'));

                allUrls.push({
                    url: item.url,
                    server: `Mysterious - Direct ${quality}${sizeText}`,
                    quality,
                    type,
                    skipProxy: true,
                });
            }
        }

        const directUrl = payload.download_url || payload.url;
        if (directUrl && !seenUrls.has(directUrl)) {
            seenUrls.add(directUrl);
            const qMatch = (payload.file_name || '').match(/\b(2160p|1080p|720p|480p|360p|4k)\b/i);
            const quality = qMatch ? qMatch[1].toLowerCase() : 'Auto';
            const sizeText = payload.file_size ? ` (${payload.file_size})` : '';
            const ext = directUrl.split('?')[0].split('.').pop()?.toLowerCase();
            const type = ext === 'm3u8' || directUrl.includes('.m3u8')
                ? 'hls'
                : (ext === 'mpd' || directUrl.includes('.mpd') ? 'dash' : (ext === 'mkv' || (payload.file_name && payload.file_name.endsWith('.mkv')) ? 'mkv' : 'mp4'));

            allUrls.push({
                url: directUrl,
                server: `Mysterious - Direct ${quality}${sizeText}`,
                quality,
                type,
                skipProxy: true,
            });
        }

        if (payload.download_url && !seenUrls.has(payload.download_url)) {
            seenUrls.add(payload.download_url);
            const qMatch = (payload.file_name || '').match(/\b(2160p|1080p|720p|480p|360p|4k)\b/i);
            const quality = qMatch ? qMatch[1].toLowerCase() : 'Auto';
            const sizeText = payload.file_size ? ` (${payload.file_size})` : '';
            const ext = payload.download_url.split('?')[0].split('.').pop()?.toLowerCase();
            const type = ext === 'm3u8' ? 'hls' : (ext === 'mpd' ? 'dash' : (ext === 'mkv' || (payload.file_name && payload.file_name.endsWith('.mkv')) ? 'mkv' : 'mp4'));

            allUrls.push({
                url: payload.download_url,
                server: `Mysterious - Direct ${quality}${sizeText}`,
                quality,
                type,
                skipProxy: true,
            });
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