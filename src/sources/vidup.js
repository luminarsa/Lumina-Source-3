import { fetchJson, fetchText, formatStreamResult } from '../utils/helpers.js';

const BASE_URL = 'https://vidup.to';
const API = 'https://enc-dec.app/api';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

export async function getStream(args) {
    const { id, s, e } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const targetUrl = isTv
        ? `${BASE_URL}/tv/${encodeURIComponent(id)}/${encodeURIComponent(s)}/${encodeURIComponent(e)}/`
        : `${BASE_URL}/movie/${encodeURIComponent(id)}`;

    const baseHeaders = {
        'User-Agent': UA,
        Referer: `${BASE_URL}/`,
        'X-Requested-With': 'XMLHttpRequest',
    };

    const playbackHeaders = {
        'User-Agent': UA,
        Referer: `${BASE_URL}/`,
        Origin: BASE_URL,
    };

    try {
        const html = await fetchText(targetUrl, {
            headers: {
                'User-Agent': UA,
                Referer: `${BASE_URL}/`,
            },
            signal: AbortSignal.timeout(8000),
        });

        if (!html) return null;

        const match = html.match(/(?:\\?"|")(?:en|token)(?:\\?"|")\s*:\s*(?:\\?"|")([^"\\]+)/)
            || html.match(/\\"(?:en|token)\\":\\"(.*?)\\"/)
            || html.match(/"(?:en|token)":"(.*?)"/);

        const enToken = match?.[1];
        if (!enToken) return null;

        const s1Data = await fetchJson(`${API}/enc-vidup?text=${encodeURIComponent(enToken)}&stage=1`, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(6000),
        });
        if (s1Data?.status !== 200 || !s1Data?.result?.stage1) return null;

        const stage1Text = await fetchText(s1Data.result.stage1, {
            method: 'POST',
            headers: {
                ...baseHeaders,
                'X-CSRF-Token': s1Data.result.token,
            },
            signal: AbortSignal.timeout(6000),
        });
        if (!stage1Text) return null;

        const s2Data = await fetchJson(`${API}/enc-vidup?text=${encodeURIComponent(stage1Text)}&stage=2`, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(6000),
        });
        if (s2Data?.status !== 200 || !s2Data?.result?.servers || !s2Data?.result?.stream) return null;

        const { servers: serversUrl, stream: streamBaseUrl, token: token2 } = s2Data.result;
        const currentHeaders = {
            ...baseHeaders,
            'X-CSRF-Token': token2,
        };

        const serversEncrypted = await fetchText(serversUrl, {
            method: 'POST',
            headers: currentHeaders,
            signal: AbortSignal.timeout(8000),
        });
        if (!serversEncrypted) return null;

        const decServersData = await fetchJson(`${API}/dec-vidup`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': UA,
            },
            body: JSON.stringify({ text: serversEncrypted }),
            signal: AbortSignal.timeout(6000),
        });
        if (decServersData?.status !== 200 || !Array.isArray(decServersData.result)) return null;

        const serverList = decServersData.result.filter(srv => srv?.data);
        if (!serverList.length) return null;

        const responses = await Promise.allSettled(
            serverList.map(async (server, idx) => {
                const serverName = server.name || server.title || `Server ${idx + 1}`;
                const streamEncText = await fetchText(`${streamBaseUrl}/${server.data}`, {
                    method: 'POST',
                    headers: currentHeaders,
                    signal: AbortSignal.timeout(8000),
                });
                if (!streamEncText) return null;

                const decStreamData = await fetchJson(`${API}/dec-vidup`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'User-Agent': UA,
                    },
                    body: JSON.stringify({ text: streamEncText }),
                    signal: AbortSignal.timeout(6000),
                });
                if (decStreamData?.status !== 200 || !decStreamData.result) return null;

                const streamResult = decStreamData.result;
                const resultUrl = typeof streamResult === 'string'
                    ? streamResult
                    : (streamResult?.url || streamResult?.file);

                if (!resultUrl || typeof resultUrl !== 'string' || !resultUrl.startsWith('http')) {
                    return null;
                }

                return {
                    url: resultUrl,
                    server: `VidUp - ${serverName}`,
                    quality: streamResult?.quality || 'Auto',
                    type: resultUrl.includes('.mpd') ? 'dash' : resultUrl.includes('.mp4') ? 'mp4' : 'hls',
                    headers: playbackHeaders,
                };
            })
        );

        const allUrls = [];
        const seen = new Set();

        for (const res of responses) {
            if (res.status !== 'fulfilled' || !res.value?.url || seen.has(res.value.url)) continue;
            seen.add(res.value.url);
            allUrls.push(res.value);
        }

        if (!allUrls.length) return null;

        return formatStreamResult(allUrls);
    } catch {
        return null;
    }
}