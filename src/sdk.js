import SOURCES, { AGGREGATOR_SOURCES, DEDICATED_SOURCES, SOURCE_MAP } from "./config.js";
import DOWNLOADS, { DOWNLOAD_MAP } from "./download_config.js";
import EMBEDS, { EMBED_MAP } from "./embed_config.js";
import { fetchDownloads } from "./downloads/downloads.js";
import { probeSource } from "./health.js";
import { fetchSubtitles, getSubPathsMovie, getSubPathsTv } from "./subtitles.js";
import { createStreamArgs, extractStreamMetadata } from "./utils/helpers.js";

function normalizeStreamCandidate(candidate) {
    if (!candidate) return null;
    const item = typeof candidate === 'string' ? { url: candidate } : candidate;
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const rawUrl = item.url || item.file || item.stream || item.src;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
    const url = rawUrl.trim();
    const lowerUrl = url.toLowerCase();
    const type = item.type || (/\.m3u8(?:[?#]|$)/i.test(lowerUrl) ? 'hls' : (/\.mpd(?:[?#]|$)/i.test(lowerUrl) ? 'dash' : undefined));
    const explicitLanguage = item.audioLanguage ?? item.audio_language ?? item.language ?? item.lang;
    const subtitles = Array.isArray(item.subtitles) ? item.subtitles : undefined;
    const subtitleLanguages = Array.isArray(item.subtitleLanguages) ? item.subtitleLanguages : (subtitles ? [...new Set(subtitles.map(track => track?.language || track?.lang || track?.label).filter(Boolean))] : undefined);
    const audioLanguages = Array.isArray(item.audioLanguages) ? item.audioLanguages : (Array.isArray(item.languages) ? item.languages : undefined);
    const extracted = extractStreamMetadata(item);
    return { ...item, ...extracted, url, quality: item.quality || 'Auto', ...(type ? { type } : {}), headers: item.headers && typeof item.headers === 'object' && Object.keys(item.headers).length
            ? item.headers
            : (item.request_headers && typeof item.request_headers === 'object' ? item.request_headers : {}),
        ...(explicitLanguage ? { language: item.language || explicitLanguage, audioLanguage: item.audioLanguage || explicitLanguage, languageSource: item.languageSource || 'provider' } : {}),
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
