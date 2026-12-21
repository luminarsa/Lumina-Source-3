import SOURCES, { AGGREGATOR_SOURCES, DEDICATED_SOURCES, SOURCE_MAP } from "./config.js";
import DOWNLOADS, { DOWNLOAD_MAP } from "./download_config.js";
import EMBEDS, { EMBED_MAP } from "./embed_config.js";
import { fetchDownloads } from "./downloads/downloads.js";
import { probeSource } from "./health.js";
import { fetchSubtitles, getSubPathsMovie, getSubPathsTv } from "./subtitles.js";
import { createStreamArgs, extractStreamMetadata } from "./utils/helpers.js";

export function inferMediaType(url, explicitType) {
    let path = '';
    try { path = new URL(url).pathname.toLowerCase(); } catch {}
    const extensionTypes = [['.m3u8', 'hls'], ['.mpd', 'dash'], ['.mp4', 'mp4'], ['.m4v', 'm4v'], ['.webm', 'webm'], ['.mkv', 'mkv']];
    const match = extensionTypes.find(([extension]) => path.endsWith(extension));
    if (match) return match[1];
    const value = String(explicitType || '').trim().toLowerCase();
    const aliases = { 'video/mp4': 'mp4', 'video/x-m4v': 'm4v', 'video/webm': 'webm',
        'video/x-matroska': 'mkv', 'application/vnd.apple.mpegurl': 'hls', m3u8: 'hls', mpd: 'dash' };
    return aliases[value] || (['hls', 'dash', 'mp4', 'm4v', 'webm', 'mkv'].includes(value) ? value : undefined);
}

export function isProviderProxyUrl(value, ownBaseUrl = '') {
    if (typeof value !== 'string' || !value.trim()) return false;
    try {
        const parsed = new URL(value);
        if (!['http:', 'https:'].includes(parsed.protocol)) return false;
        if (ownBaseUrl) {
            try { if (parsed.origin === new URL(ownBaseUrl).origin) return false; } catch {}
        }
        // A provider-owned proxy endpoint is already the media URL. Do not
        // wrap it in a Lumina resolver proxy and relay its bytes again.
        return parsed.pathname.toLowerCase().split('/').includes('proxy');
    } catch { return false; }
}

export function normalizeStreamCandidate(candidate) {
    if (!candidate) return null;
    const item = typeof candidate === 'string' ? { url: candidate } : candidate;
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const rawUrl = item.url || item.file || item.stream || item.src;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
    const url = rawUrl.trim();
    let parsedUrl;
    try { parsedUrl = new URL(url); } catch { return null; }
    if (!['http:', 'https:'].includes(parsedUrl.protocol) || /\/(?:slowdown|captcha|blocked|access-denied)\/?$/i.test(parsedUrl.pathname)) return null;
    const lowerUrl = url.toLowerCase();
    const type = inferMediaType(url, item.type);
    const explicitLanguage = item.audioLanguage ?? item.audio_language ?? item.language ?? item.lang;
    const subtitles = Array.isArray(item.subtitles) ? item.subtitles : undefined;
    const subtitleLanguages = Array.isArray(item.subtitleLanguages) ? item.subtitleLanguages : (subtitles ? [...new Set(subtitles.map(track => track?.language || track?.lang || track?.label).filter(Boolean))] : undefined);
    const audioLanguages = Array.isArray(item.audioLanguages) ? item.audioLanguages : (Array.isArray(item.languages) ? item.languages : undefined);
    const extracted = extractStreamMetadata(item);
    const codec = item.codec || item.videoCodec || item.video_codec || extracted.codec || extracted.videoCodec;
    const languageIsCodec = typeof explicitLanguage === 'string' && /^(hevc|h\.?265|avc|h\.?264|av1|vp9|vp8)$/i.test(explicitLanguage.trim());
    return { ...item, ...extracted, url, quality: item.quality || 'Auto', type, ...(codec || languageIsCodec ? { codec: codec || explicitLanguage } : {}), headers: item.headers && typeof item.headers === 'object' && Object.keys(item.headers).length
            ? item.headers
            : (item.request_headers && typeof item.request_headers === 'object' ? item.request_headers : {}),
        ...(explicitLanguage && !languageIsCodec ? { language: item.language || explicitLanguage, audioLanguage: item.audioLanguage || explicitLanguage, languageSource: item.languageSource || 'provider' } : {}),
        ...(languageIsCodec ? { language: null, audioLanguage: null } : {}),
        ...(audioLanguages ? { audioLanguages } : {}), ...(subtitleLanguages?.length ? { subtitleLanguages } : {}) };
}

function normalizeStreamResult(result) {
    if (!result || typeof result !== 'object') return result;
    const rawCandidates = Array.isArray(result.allUrls) && result.allUrls.length ? result.allUrls : (Array.isArray(result.streams) && result.streams.length ? result.streams : (Array.isArray(result.sources) && result.sources.length ? result.sources : [result]));
    const candidates = rawCandidates.map(normalizeStreamCandidate).filter(Boolean);
    if (!candidates.length) return result;
    const primary = candidates.find(item => item.url === result.url) || candidates[0];
    const normalized = { ...result, url: result.url || primary.url, headers: result.headers || primary.headers || {}, server: result.server || primary.server, quality: result.quality || primary.quality || 'Auto', ...(result.type || primary.type ? { type: result.type || primary.type } : {}), allUrls: candidates };
    for (const key of ['language','languageSource','audioLanguage','audioLanguages','languages','audioTracks','subtitleLanguages','subtitleSource','subtitles','codec','bitrate','size','direct','skipProxy']) {
        if (normalized[key] === undefined && primary[key] !== undefined) normalized[key] = primary[key];
    }
    return normalized;
}
const ACTIVE_SOURCES = SOURCES.filter(cfg => !cfg.disabled);

const SOURCE_MODULES = Object.fromEntries(
    await Promise.all(ACTIVE_SOURCES.map(async cfg => [cfg.key, await import(`./sources/${cfg.sourceFile}.js`)]))
);

export default class VylaSDK {
    tmdbApiKey = null;
    penguManifest = null;
    febboxUiToken = null;
    flareSolverrUrl = null;
    constructor({ tmdbApiKey, penguManifest, febboxUiToken, flareSolverrUrl } = {}) {
        this.tmdbApiKey = tmdbApiKey || null;
        this.penguManifest = penguManifest || null;
        this.febboxUiToken = febboxUiToken || null;
        this.flareSolverrUrl = flareSolverrUrl || null;
    }
    getSources(excludeDisabled = false, dedicated = null) {
        let list = SOURCES;
        if (dedicated === true) {
            list = DEDICATED_SOURCES;
        } else if (dedicated === false) {
            list = AGGREGATOR_SOURCES;
        }
        if (excludeDisabled) {
            return list.filter(cfg => !cfg.disabled);
        }
        return list;
    }
    getEmbeds(options = {}) {
        const ads = typeof options === 'boolean' ? options : (options?.ads ?? null);
        if (ads === false) {
            return EMBEDS.filter(cfg => cfg.ads === false);
        }
        if (ads === true) {
            return EMBEDS.filter(cfg => cfg.ads !== false);
        }
        return EMBEDS;
    }
    getEmbedUrl(key, id, s = null, e = null) {
        const cfg = EMBED_MAP[key];
        if (!cfg) throw new Error(`Embed with key "${key}" not found`);
        const isTv = s != null && e != null;
        const template = isTv ? cfg.tv : cfg.movie;
        if (!template || id == null) return null;
        let url = template.replaceAll('{id}', encodeURIComponent(String(id)));
        if (isTv) {
            url = url
                .replaceAll('{s}', encodeURIComponent(String(s)))
                .replaceAll('{e}', encodeURIComponent(String(e)));
        }
        return url;
    }
    getEmbedUrls(id, s = null, e = null, options = {}) {
        if (id == null) return [];
        return this.getEmbeds(options)
            .map(cfg => ({
                key: cfg.key,
                label: cfg.label,
                ads: cfg.ads !== false,
                url: this.getEmbedUrl(cfg.key, id, s, e),
            }))
            .filter(item => Boolean(item.url));
    }
    async probeAllSources() {
        const active = SOURCES.filter(cfg => !cfg.disabled);

        const results = await Promise.allSettled(
            active.map(async cfg => await probeSource(this, cfg, SOURCE_MODULES[cfg.key]))
        );

        const sources = Object.fromEntries(
            active.map((cfg, i) => [
                cfg.key,
                results[i].status === 'fulfilled' ? results[i].value : { ok: false, ms: null },
            ])
        );

        return sources;
    }
    async probeSource(key) {
        const cfg = SOURCE_MAP[key];
        if (!cfg) throw new Error(`Source with key "${key}" not found`);
        const mod = SOURCE_MODULES[key];
        if (!mod) throw new Error(`Source module for key "${key}" not found`);
        return await probeSource(this, cfg, mod);
    }
    async getStream(key, id, s = null, e = null, clientIP = null) {
        const cfg = SOURCE_MAP[key];
        if (!cfg) throw new Error(`Source with key "${key}" not found`);
        const mod = SOURCE_MODULES[key];
        if (!mod) throw new Error(`Source module for key "${key}" not found`);
        const streamArgs = await createStreamArgs(cfg, this, id, s, e, clientIP);
        const result = await mod.getStream(streamArgs);
        return normalizeStreamResult(result);
    }
    async getSubtitles(id, s = null, e = null) {
        const paths = s != null && e != null
            ? await getSubPathsTv(id, s, e)
            : await getSubPathsMovie(id);
        return await fetchSubtitles(paths);
    }
    getDownloadSources(excludeDisabled = false) {
        if (excludeDisabled) {
            return DOWNLOADS.filter(cfg => !cfg.disabled);
        }
        return DOWNLOADS;
    }
    async getDownload(key, id, s = null, e = null, clientIP = null) {
        const cfg = DOWNLOAD_MAP[key];
        if (!cfg) throw new Error(`Download source with key "${key}" not found`);
        return await fetchDownloads(this, id, s, e, { source: key, clientIP });
    }
    async getDownloads(id, s = null, e = null, options = {}) {
        return await fetchDownloads(this, id, s, e, options);
    }
}
