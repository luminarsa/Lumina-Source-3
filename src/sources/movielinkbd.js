import { getTmdbMetadata, resolveTmdbKey, USER_AGENT } from '../utils/helpers.js';

const BASE_URL = 'https://2y7gpg.movielinkbd.at';

const HEADERS = {
    'User-Agent': USER_AGENT,
    'Referer': `${BASE_URL}/`,
};

const BROWSER_EXTRA = {
    'Accept-Language': 'en-US,en;q=0.9',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'same-origin',
    'Sec-Fetch-User': '?1',
    'Upgrade-Insecure-Requests': '1',
};

function multiplyLcg(state) {
    const multiplier = 1103515245;
    const low = (state & 0xffff) * multiplier;
    const high = (((state >>> 16) * multiplier) & 0xffff) << 16;
    return (low + high + 12345) >>> 0;
}

function decodeBase64Bytes(input) {
    const clean = input.replace(/[^A-Za-z0-9+/]/g, '');
    const bytes = [];
    let buffer = 0;
    let bits = 0;
    for (let position = 0; position < clean.length; position++) {
        buffer = (buffer << 6) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.indexOf(clean.charAt(position));
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            bytes.push((buffer >> bits) & 255);
            buffer &= (1 << bits) - 1;
        }
    }
    return bytes;
}

function decodeUtf8(bytes) {
    let output = '';
    let position = 0;
    while (position < bytes.length) {
        const byte = bytes[position];
        if (byte < 0x80) {
            output += String.fromCharCode(byte);
            position += 1;
        } else if ((byte & 0xe0) === 0xc0 && position + 1 < bytes.length) {
            output += String.fromCharCode(((byte & 0x1f) << 6) | (bytes[position + 1] & 0x3f));
            position += 2;
        } else if ((byte & 0xf0) === 0xe0 && position + 2 < bytes.length) {
            output += String.fromCharCode(((byte & 0x0f) << 12) | ((bytes[position + 1] & 0x3f) << 6) | (bytes[position + 2] & 0x3f));
            position += 3;
        } else if ((byte & 0xf8) === 0xf0 && position + 3 < bytes.length) {
            const codePoint = (((byte & 0x07) << 18) | ((bytes[position + 1] & 0x3f) << 12) | ((bytes[position + 2] & 0x3f) << 6) | (bytes[position + 3] & 0x3f)) - 0x10000;
            output += String.fromCharCode(0xd800 + (codePoint >> 10), 0xdc00 + (codePoint & 0x3ff));
            position += 4;
        } else {
            position += 1;
        }
    }
    return output;
}

function decodeObfuscatedText(encodedPayload, seedHex, roundCount) {
    try {
        let state = parseInt(seedHex, 16) >>> 0;
        for (let round = parseInt(roundCount, 10) || 0; round > 0; round--) state = multiplyLcg(state);
        const encoded = decodeBase64Bytes(encodedPayload);
        if (!encoded.length) return null;
        const bytes = [];
        for (let position = 0; position < encoded.length; position++) {
            state = multiplyLcg(state);
            bytes.push(encoded[position] ^ ((state >>> 16) & 255));
        }
        return decodeUtf8(bytes);
    } catch {
        return null;
    }
}

function decodeObfuscatedPayload(encodedPayload, seedHex, roundCount) {
    try {
        const text = decodeObfuscatedText(encodedPayload, seedHex, roundCount);
        const payload = text ? JSON.parse(text) : null;
        return Array.isArray(payload && payload.episodes) ? payload : null;
    } catch {
        return null;
    }
}

function decodeButtonPath(encodedPayload, seedHex, roundCount) {
    const text = decodeObfuscatedText(encodedPayload, seedHex, roundCount);
    return text && text.startsWith('/file/') ? text : null;
}

function stripHtmlTags(html) {
    return html
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&#039;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, ' ')
        .trim();
}

function cleanTitle(value) {
    return String(value == null ? '' : value)
        .replace(/\(((?:19|20)\d{2})\)/g, ' ')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\bS\d{1,2}\b/gi, ' ')
        .replace(/\bSeason\s*\d{1,2}\b/gi, ' ')
        .replace(/\bEp(?:isode)?\s*\d+(?:\s*-\s*\d+)?\b/gi, ' ')
        .replace(/\bCompleted\b/gi, ' ')
        .replace(/[-–—]\s*(?:Full\s*HD|HD|CAM|WEBRip|WEB-DL|BluRay|HDRip|DVDRip|1080p|720p|480p|Dual\s*Audio|Multi\s*Sub|ORG\s*Hindi)\b/gi, ' ')
        .replace(/\b(?:Full\s*HD|HD|CAM|WEBRip|WEB-DL|BluRay|HDRip|DVDRip|1080p|720p|480p|Dual\s*Audio|Multi\s*Sub|ORG\s*Hindi)\b/gi, ' ')
        .replace(/\bPart\s*\d+\b/gi, ' ')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function parseSearchCard(text) {
    const yearMatch = text.match(/\(((?:19|20)\d{2})\)/);
    const seasonMatch = text.match(/\bS(\d{1,2})\b/i) || text.match(/Season\s*(\d{1,2})/i);
    const rangeMatch = text.match(/\bEp(?:isode)?\s*(\d{1,3})\s*[-–—]\s*(\d{1,3})\b/i);

    let epRange = null;
    let singleEp = null;

    if (rangeMatch) {
        epRange = {
            start: parseInt(rangeMatch[1], 10),
            end: parseInt(rangeMatch[2], 10),
        };
    } else {
        const singleMatch = text.match(/\bEp(?:isode)?\s*(\d{1,3})\b(?!\s*[-–—])/i);
        if (singleMatch) {
            singleEp = parseInt(singleMatch[1], 10);
        }
    }

    return {
        normalizedTitle: cleanTitle(text),
        year: yearMatch ? parseInt(yearMatch[1], 10) : null,
        season: seasonMatch ? parseInt(seasonMatch[1], 10) : null,
        singleEpisode: singleEp,
        episodeRange: epRange,
    };
}

function isYearCompatible(cardYear, targetYear) {
    return cardYear == null || targetYear == null || Math.abs(cardYear - targetYear) <= 1;
}

async function httpGet(url, headers = HEADERS) {
    try {
        const response = await fetch(url, {
            method: 'GET',
            headers,
            signal: AbortSignal.timeout(6000),
        });
        if (!response.ok) return null;
        return await response.text();
    } catch {
        return null;
    }
}

function parseSearchResults(html, mediaType) {
    const cards = [];
    const visitedPaths = new Set();
    const linkPattern = /<a[^>]*href="(\/(?:movie|series|anime|drama)\/[^"]+)"[^>]*>([\s\S]{0,800}?)<\/a>/g;
    let match;
    while ((match = linkPattern.exec(html)) !== null) {
        const path = match[1];
        if (visitedPaths.has(path) || (mediaType === 'movie') !== path.startsWith('/movie/')) continue;
        const text = stripHtmlTags(match[2]);
        if (!text) continue;
        visitedPaths.add(path);
        cards.push({ ...parseSearchCard(text), path });
    }
    return cards;
}

function extractPlayerPayload(html) {
    const scriptPattern = /<script([^>]*)>([\s\S]*?)<\/script>/g;
    let match;
    while ((match = scriptPattern.exec(html)) !== null) {
        const seedMatch = match[1].match(/data-s\s*=\s*["']([0-9a-fA-F]+)["']/);
        const roundsMatch = match[1].match(/data-r\s*=\s*["'](\d+)["']/);
        if (seedMatch && roundsMatch) {
            return decodeObfuscatedPayload(match[2], seedMatch[1], roundsMatch[1]);
        }
    }
    return null;
}

function parseDownloadButtons(html, mediaType, season, episode, isSingleEpisodePage = false) {
    const episodeMarkers = [];
    if (mediaType !== 'movie' && !isSingleEpisodePage) {
        const epPattern = /(?:data-episode-number="(\d+)"|mlbd-episode-title[^>]*>Episode\s*(\d+)|\bEpisode\s*(\d+)\b)/gi;
        let epMatch;
        while ((epMatch = epPattern.exec(html)) !== null) {
            const epNum = parseInt(epMatch[1] || epMatch[2] || epMatch[3], 10);
            if (!isNaN(epNum)) {
                episodeMarkers.push({
                    position: epMatch.index,
                    episode: epNum,
                });
            }
        }
    }

    const buttons = [];
    const anchorPattern = /<a\b[^>]*>[\s\S]*?<\/a>/g;
    let match;
    while ((match = anchorPattern.exec(html)) !== null) {
        const tag = match[0];
        const dataMatch = tag.match(/data-dl="([^"]+)"/);
        const seedMatch = tag.match(/data-ds="([0-9a-fA-F]+)"/);
        const roundsMatch = tag.match(/data-dr="(\d+)"/);
        const labelMatch = stripHtmlTags(tag).match(/Download\s*\[\s*([0-9]+p)\s*\u2022\s*([^\]]+)\]/);
        if (!dataMatch || !seedMatch || !roundsMatch || !labelMatch) continue;

        if (mediaType !== 'movie' && !isSingleEpisodePage && episodeMarkers.length > 0) {
            let owner = null;
            for (const marker of episodeMarkers) {
                if (marker.position < match.index) owner = marker;
                else break;
            }
            if (!owner || owner.episode !== episode) continue;
        }

        buttons.push({
            quality: labelMatch[1],
            size: labelMatch[2].trim(),
            data: dataMatch[1],
            seed: seedMatch[1],
            rounds: roundsMatch[1],
        });
    }
    return buttons;
}

function findHostEntryHref(html, host) {
    const anchorPattern = /<a\b[^>]*>/g;
    let match;
    while ((match = anchorPattern.exec(html)) !== null) {
        if (!match[0].includes(`data-host="${host}"`)) continue;
        const hrefMatch = match[0].match(/href="([^"]+)"/);
        if (hrefMatch && hrefMatch[1].startsWith('/file/')) return hrefMatch[1];
    }
    return null;
}

function findFslDirectUrl(html) {
    const match = html.match(/href="(https:\/\/fsl\.movielink\.tv\/d\/[^"]+)"/);
    return match ? match[1].replace(/&amp;/g, '&') : null;
}

function findMp4Url(html) {
    const pattern = /https?:\/\/[^\s"'<>]+\.mp4(\?[^"'<>\s]*)?/g;
    let best = null;
    let match;
    while ((match = pattern.exec(html)) !== null) {
        const url = match[0].replace(/&amp;/g, '&');
        if (url.includes('stream.mp4')) return url;
        if (!best) best = url;
    }
    return best;
}

async function resolveButtonSource(button, pageUrl) {
    const filePath = decodeButtonPath(button.data, button.seed, button.rounds);
    if (!filePath) return null;
    const hubUrl = `${BASE_URL}${filePath}`;
    const hubHtml = await httpGet(hubUrl, { ...HEADERS, Referer: pageUrl });
    if (!hubHtml) return null;

    const fslEntry = findHostEntryHref(hubHtml, 'fsl');
    if (fslEntry) {
        const fslHtml = await httpGet(`${BASE_URL}${fslEntry}`, { ...HEADERS, Referer: hubUrl });
        const fslUrl = fslHtml ? findFslDirectUrl(fslHtml) : null;
        if (fslUrl) return { url: fslUrl, quality: button.quality, size: button.size };
    }

    const mp4Entry = findHostEntryHref(hubHtml, 'mp4-entry');
    if (mp4Entry) {
        const mp4Html = await httpGet(`${BASE_URL}${mp4Entry}`, { ...HEADERS, Referer: hubUrl });
        const mp4Url = mp4Html ? findMp4Url(mp4Html) : null;
        if (mp4Url) return { url: mp4Url, quality: button.quality, size: button.size };
    }

    return null;
}

async function fetchButtonSources(html, pageUrl, mediaType, season, episode, isSingleEpisodePage = false) {
    const buttons = parseDownloadButtons(html, mediaType, season, episode, isSingleEpisodePage);
    const qualityWeight = (q) => {
        const s = String(q || '').toLowerCase();
        if (s.includes('2160') || s.includes('4k')) return 4;
        if (s.includes('1080')) return 3;
        if (s.includes('720')) return 2;
        return 1;
    };
    buttons.sort((a, b) => qualityWeight(b.quality) - qualityWeight(a.quality));
    const targetButtons = buttons.slice(0, 4);
    const sources = await Promise.all(targetButtons.map(button => resolveButtonSource(button, pageUrl)));
    return sources.filter(Boolean);
}

function findEpisodeEntry(payload, mediaType, season, episode) {
    const entries = payload.episodes;
    if (mediaType === 'movie') return entries.find(entry => entry.kind === 'movie') || entries[0];
    return entries.find(entry => entry.season === season && entry.number === episode)
        || (season === 1 ? entries.find(entry => entry.number === episode) : undefined);
}

export async function getStream(args) {
    const { id, s, e, sdk } = args || {};
    const isTv = s != null && e != null;
    const mediaType = isTv ? 'tv' : 'movie';
    const seasonNumber = isTv ? (parseInt(s, 10) || 1) : 1;
    const episodeNumber = isTv ? (parseInt(e, 10) || 1) : 1;

    try {
        const apiKey = resolveTmdbKey(args, sdk);
        const meta = await getTmdbMetadata(id, isTv, apiKey);
        const title = meta?.title || '';
        const targetYear = meta?.year ? parseInt(meta.year, 10) : null;

        if (!title) return null;

        const normalizedTitle = cleanTitle(title);
        const queryList = [title];
        if (title.includes(':')) {
            const p1 = title.split(':')[0].trim();
            const p2 = title.split(':')[1].trim();
            if (p1 && !queryList.includes(p1)) queryList.push(p1);
            if (p2 && !queryList.includes(p2)) queryList.push(p2);
        }

        let matchingCards = [];
        let lastSearchUrl = `${BASE_URL}/search?q=${encodeURIComponent(title)}`;

        for (const q of queryList) {
            const searchUrl = `${BASE_URL}/search?q=${encodeURIComponent(q)}`;
            lastSearchUrl = searchUrl;
            const searchHtml = await httpGet(searchUrl, HEADERS);
            if (!searchHtml) continue;

            const allCards = parseSearchResults(searchHtml, mediaType);
            const filtered = allCards.filter(card => {
                const titleMatch = card.normalizedTitle === normalizedTitle ||
                    card.normalizedTitle.startsWith(normalizedTitle) ||
                    normalizedTitle.startsWith(card.normalizedTitle) ||
                    (card.normalizedTitle.includes(normalizedTitle) || normalizedTitle.includes(card.normalizedTitle));

                if (!titleMatch) return false;
                if (!isYearCompatible(card.year, targetYear)) return false;

                if (isTv) {
                    if (card.season != null && card.season !== seasonNumber) return false;
                    if (card.episodeRange) {
                        if (episodeNumber < card.episodeRange.start || episodeNumber > card.episodeRange.end) {
                            return false;
                        }
                    } else if (card.singleEpisode != null) {
                        if (card.singleEpisode !== episodeNumber) return false;
                    }
                }

                return true;
            });

            if (filtered.length > 0) {
                matchingCards = filtered;
                break;
            }
        }

        if (!matchingCards.length) return null;

        const seenUrls = new Set();
        const rawSources = [];

        for (const card of matchingCards) {
            const isSingleEpisodePage = isTv && card.singleEpisode === episodeNumber;
            const pageUrl = `${BASE_URL}${card.path}`;
            const pageHtml = await httpGet(pageUrl, {
                ...HEADERS,
                ...BROWSER_EXTRA,
                'Referer': lastSearchUrl,
            });
            if (!pageHtml) continue;

            const payload = extractPlayerPayload(pageHtml);
            const entry = payload && findEpisodeEntry(payload, mediaType, seasonNumber, episodeNumber);
            let sources = entry && Array.isArray(entry.sources) ? entry.sources : [];
            if (!sources.length) {
                sources = await fetchButtonSources(pageHtml, pageUrl, mediaType, seasonNumber, episodeNumber, isSingleEpisodePage);
            }

            for (const src of sources) {
                if (!src?.url || seenUrls.has(src.url)) continue;
                seenUrls.add(src.url);
                rawSources.push(src);
            }

            if (rawSources.length > 0) break;
        }

        if (!rawSources.length) return null;

        const allUrls = rawSources.map(item => ({
            url: item.url,
            server: `MovieLinkBD - FSL (${item.quality || 'Direct'})`,
            quality: item.quality || 'Auto',
            type: item.url.includes('.m3u8') ? 'hls' : 'mp4',
            headers: {
                'User-Agent': USER_AGENT,
                Referer: `${BASE_URL}/`,
            },
        }));

        return {
            url: allUrls[0].url,
            headers: allUrls[0].headers,
            allUrls,
        };
    } catch {
        return null;
    }
}