import { USER_AGENT, getTmdbMetadata, resolveImdbId, resolveTmdbKey } from '../utils/helpers.js';

const WING_BASE = 'https://api.wing.st';
const ENC_DEC_API = 'https://enc-dec.app/api';
const ALLOWED_SERVERS = ['light', 'lisbon', 'nebula'];
const MAX_SERVER_TIMEOUT_MS = 10000;

const CINEJOY_HEADERS = {
    'User-Agent': USER_AGENT,
    Accept: '*/*',
    Origin: 'https://cinejoy.pk',
    Referer: 'https://cinejoy.pk/',
};

const PLAYBACK_HEADERS = {
    'User-Agent': USER_AGENT,
    Referer: 'https://cinejoy.pk/',
    Origin: 'https://cinejoy.pk',
};

function qualityFromResolution(width, height) {
    if (width >= 3800 || height >= 2160) return '4K';
    if (height >= 1440) return '1440p';
    if (height >= 1080) return '1080p';
    if (height >= 720) return '720p';
    if (height >= 480) return '480p';
    if (height > 0) return `${height}p`;
    return 'Auto';
}

async function inspectPlaylist(playlistUrl, headers) {
    try {
        const res = await fetch(playlistUrl, {
            headers,
            signal: AbortSignal.timeout(2500),
        });
        if (!res.ok) return { isAlive: false };

        const text = await res.text();
        if (!text.includes('#EXTM3U')) return { isAlive: false };

        const hasSeparateAudio = /#EXT-X-MEDIA:[^\n]*TYPE=AUDIO/i.test(text);
        const lines = text.split(/\r?\n/);
        const qualities = [];

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;

            let uri = '';
            for (let j = i + 1; j < lines.length; j++) {
                const next = lines[j].trim();
                if (next && !next.startsWith('#')) {
                    uri = next;
                    break;
                }
            }
            if (!uri) continue;

            const resMatch = line.match(/RESOLUTION=(\d+)x(\d+)/i);
            const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
            const width = resMatch ? parseInt(resMatch[1], 10) : 0;
            const height = resMatch ? parseInt(resMatch[2], 10) : 0;
            const bandwidth = bwMatch ? parseInt(bwMatch[1], 10) : 0;

            qualities.push({
                uri: new URL(uri, playlistUrl).href,
                quality: qualityFromResolution(width, height),
                height,
                bandwidth,
            });
        }

        qualities.sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);

        return {
            isAlive: true,
            hasSeparateAudio,
            bestQuality: qualities[0]?.quality || null,
            qualities,
        };
    } catch {
        return { isAlive: false };
    }
}

async function queryServer(srv, { tmdbId, imdbId, isTv, season, episode, title, year }) {
    const rawServerName = srv.name || 'Server';
    const displayServerName = rawServerName.charAt(0).toUpperCase() + rawServerName.slice(1);

    const queryParams = new URLSearchParams({
        title: title || 'Media',
        type: isTv ? 'series' : 'movie',
        year: String(year || ''),
        imdb: imdbId || '',
        tmdb: String(tmdbId || ''),
        server: rawServerName,
    });

    if (isTv) {
        queryParams.set('season', String(season));
        queryParams.set('episode', String(episode));
    }

    const wingQueryUrl = `${WING_BASE}/?${queryParams.toString()}`;

    const encRes = await fetch(`${ENC_DEC_API}/enc-cinejoy?url=${encodeURIComponent(wingQueryUrl)}`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
    });
    if (!encRes.ok) return [];

    const encJson = await encRes.json().catch(() => null);
    const encData = encJson?.result;
    if (!encData?.data || !encData?.state) return [];

    const binaryPayload = Buffer.from(encData.data, 'base64url');
    const wingPostRes = await fetch(`${WING_BASE}/g`, {
        method: 'POST',
        headers: CINEJOY_HEADERS,
        body: binaryPayload,
        signal: AbortSignal.timeout(5000),
    });
    if (!wingPostRes.ok) return [];

    const encryptedBuf = Buffer.from(await wingPostRes.arrayBuffer());
    if (!encryptedBuf.length) return [];

    const decRes = await fetch(`${ENC_DEC_API}/dec-cinejoy`, {
        method: 'POST',
        headers: {
            'User-Agent': USER_AGENT,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            text: encryptedBuf.toString('base64url'),
            state: encData.state,
        }),
        signal: AbortSignal.timeout(4000),
    });
    if (!decRes.ok) return [];

    const decJson = await decRes.json().catch(() => null);
    const streamItems = decJson?.result?.data?.stream;
    if (!Array.isArray(streamItems) || !streamItems.length) return [];

    const serverStreams = [];

    for (const item of streamItems) {
        if (!item?.playlist) continue;

        const inspection = await inspectPlaylist(item.playlist, PLAYBACK_HEADERS);
        if (!inspection.isAlive) continue;

        const serverLabel = `Cinejoy · ${displayServerName}`;

        if (inspection.hasSeparateAudio) {
            serverStreams.push({
                url: item.playlist,
                server: serverLabel,
                quality: inspection.bestQuality || (srv['4k'] ? '4K' : 'Auto'),
                type: 'hls',
                headers: PLAYBACK_HEADERS,
            });
        } else if (inspection.qualities.length > 0) {
            for (const variant of inspection.qualities) {
                serverStreams.push({
                    url: variant.uri,
                    server: serverLabel,
                    quality: variant.quality,
                    type: 'hls',
                    headers: PLAYBACK_HEADERS,
                });
            }
        } else {
            serverStreams.push({
                url: item.playlist,
                server: serverLabel,
                quality: srv['4k'] ? '4K' : (inspection.bestQuality || 'Auto'),
                type: item.playlist.includes('.m3u8') ? 'hls' : 'mp4',
                headers: PLAYBACK_HEADERS,
            });
        }
    }

    return serverStreams;
}

export async function getStream(args) {
    const { id, s, e, sdk, title: initialTitle, year: initialYear, imdbId: initialImdbId } = args || {};
    if (!id) return null;

    const isTv = s != null && e != null;
    const season = parseInt(s, 10) || 1;
    const episode = parseInt(e, 10) || 1;
    const isImdb = String(id).startsWith('tt');
    const tmdbId = isImdb ? '' : String(id);

    const apiKey = resolveTmdbKey(args, sdk);
    const [meta, resolvedImdb] = await Promise.all([
        isImdb ? Promise.resolve(null) : getTmdbMetadata(id, isTv, apiKey).catch(() => null),
        initialImdbId || isImdb ? Promise.resolve(initialImdbId || String(id)) : resolveImdbId(id, isTv).catch(() => ''),
    ]);

    const title = initialTitle || meta?.title || '';
    const year = initialYear || meta?.year || '';
    const imdbId = resolvedImdb || '';

    let servers = [
        { name: 'Light', '4k': true },
        { name: 'Lisbon', '4k': true },
        { name: 'Nebula', '4k': false },
    ];

    try {
        const serversRes = await fetch(`${WING_BASE}/servers`, {
            headers: CINEJOY_HEADERS,
            signal: AbortSignal.timeout(3000),
        });
        if (serversRes.ok) {
            const serversJson = await serversRes.json().catch(() => null);
            if (Array.isArray(serversJson?.servers)) {
                const filtered = serversJson.servers.filter((srv) =>
                    ALLOWED_SERVERS.includes(String(srv?.name || '').toLowerCase())
                );
                if (filtered.length > 0) servers = filtered;
            }
        }
    } catch { }

    try {
        const settled = await Promise.allSettled(
            servers.map((srv) =>
                Promise.race([
                    queryServer(srv, { tmdbId, imdbId, isTv, season, episode, title, year }),
                    new Promise((resolve) => setTimeout(() => resolve([]), MAX_SERVER_TIMEOUT_MS)),
                ])
            )
        );

        const seen = new Set();
        const allUrls = [];

        for (const res of settled) {
            if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
            for (const stream of res.value) {
                if (!stream?.url || seen.has(stream.url)) continue;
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
    } catch {
        return null;
    }
}