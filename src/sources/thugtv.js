import { getUA } from "../utils/helpers.js";

const API_BASE = "https://thuktv.onrender.com/api";

function getHeaders() {
    return {
        "User-Agent": getUA(),
        Accept: "application/json",
        Referer: "https://thugtv.online/",
        Origin: "https://thugtv.online",
    };
}

function mapSource(source) {
    if (!source || !source.url) return null;
    if (source.type !== "hls" && source.type !== "mp4") return null;
    if (!/^https?:\/\//.test(source.url)) return null;

    return {
        url: source.url,
        headers: {
            "User-Agent": getUA(),
            Referer: "https://thugtv.online/",
            Origin: "https://thugtv.online",
        },
        server: source.name || source.label || "ThugTV",
        quality: source.quality || "1080p",
        type: source.type,
        skipProxy: true,
    };
}

export async function getStream(args) {
    const { id, s = null, e = null } = args;
    const isTv = s != null && e != null;

    const url = isTv
        ? `${API_BASE}/stream/tv/${id}/${s}/${e}`
        : `${API_BASE}/stream/movie/${id}`;

    try {
        const res = await fetch(url, {
            headers: getHeaders(),
            signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) return null;

        const data = await res.json();
        const sources = Array.isArray(data?.sources) ? data.sources : [];
        if (!sources.length) return null;

        const allUrls = sources
            .map(mapSource)
            .filter(Boolean);

        if (!allUrls.length) return null;

        return { allUrls };
    } catch {
        return null;
    }
}