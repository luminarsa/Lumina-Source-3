import crypto from 'node:crypto';
import https from 'node:https';
import zlib from 'node:zlib';

const SITE = 'https://vivarium.st';
const HOST = 'vivarium.st';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36';

const PLAYBACK_HEADERS = {
    'User-Agent': UA,
    Referer: `${SITE}/`,
    Origin: SITE,
};

let currentCv = 'a0ea25ffaf1d';
let currentCvKey = 'b52856e7e79eca1ea3c8ef537932f11367cebc1d16e0e2dcde54c10d42701fbc';
let currentSigKey = '6af5200a03de9a234734d3ef385c84490dc4164881e408450b6c35973803bded';
let lastRefreshTime = 0;

function sign(method, pathAndQuery, ts, nonce, cvKey, sigKey) {
    const msg = `${method.toUpperCase()}\n${pathAndQuery}\n${ts}${nonce ? `\n${nonce}` : ''}\n${cvKey}`;
    return crypto.createHmac('sha256', Buffer.from(sigKey, 'utf8')).update(msg, 'utf8').digest('hex');
}

function normalizeQuality(rawQuality, rank) {
    let q = rawQuality ? String(rawQuality).trim() : '';
    if (!q || q.toLowerCase() === 'auto') {
        const r = parseInt(rank, 10) || 0;
        if (r >= 2160) q = '4K';
        else if (r >= 900) q = '1080p';
        else if (r >= 600) q = '720p';
        else if (r >= 400) q = '480p';
        else if (r >= 300) q = '360p';
        else q = 'Auto';
    }
    if (/^\d+$/.test(q)) {
        return parseInt(q, 10) >= 2160 ? '4K' : `${q}p`;
    }
    if (/^2160p$/i.test(q) || /^4k$/i.test(q)) return '4K';
    if (/^\d+p$/i.test(q)) return q.toLowerCase();
    return q;
}

function qualityScore(q) {
    if (!q) return 0;
    if (/^4k$/i.test(q)) return 2160;
    return parseInt(q, 10) || 0;
}

function streamSSE(pathAndQuery, headers, timeoutMs = 8000) {
    return new Promise((resolve) => {
        const candidates = [];
        let buffer = '';
        let settled = false;

        const finish = () => {
            if (settled) return;
            settled = true;
            try { req.destroy(); } catch { }
            resolve(candidates);
        };

        const parseBlocks = (blocks) => {
            for (const block of blocks) {
                if (!block.trim()) continue;
                let evName = 'message';
                let dataStr = '';

                for (const line of block.split(/\r?\n/)) {
                    if (line.startsWith('event:')) {
                        evName = line.slice(6).trim();
                    } else if (line.startsWith('data:')) {
                        dataStr += (dataStr ? '\n' : '') + line.slice(5).trim();
                    }
                }

                if (evName === 'source' && dataStr) {
                    try {
                        const parsed = JSON.parse(dataStr);
                        if (Array.isArray(parsed.streams)) {
                            for (const s of parsed.streams) {
                                if (s && s.url) {
                                    candidates.push({
                                        ...s,
                                        provider: s.provider || parsed.provider || 'Vivarium',
                                    });
                                }
                            }
                        }
                    } catch { }
                } else if (evName === 'done') {
                    finish();
                    return true;
                }
            }
            return false;
        };

        const req = https.request(
            {
                hostname: HOST,
                port: 443,
                path: pathAndQuery,
                method: 'GET',
                headers,
                timeout: timeoutMs,
            },
            (res) => {
                if (res.statusCode !== 200) {
                    return finish();
                }

                res.setEncoding('utf8');

                res.on('data', (chunk) => {
                    buffer += chunk;
                    const parts = buffer.split(/\r?\n\r?\n/);
                    buffer = parts.pop() || '';
                    parseBlocks(parts);
                });

                res.on('end', () => {
                    if (buffer.trim()) {
                        parseBlocks([buffer]);
                    }
                    finish();
                });

                res.on('error', finish);
            }
        );

        req.on('timeout', finish);
        req.on('error', finish);
        req.end();
    });
}

async function queryVivarium(idNum, isTv, season, episode) {
    const query = `id=${idNum}&type=${isTv ? 'tv' : 'movie'}${isTv ? `&s=${season}&e=${episode}` : ''}`;

    try {
        const nonceRes = await fetch(`${SITE}/api/n`, {
            headers: {
                'User-Agent': UA,
                Referer: `${SITE}/`,
                Accept: '*/*',
            },
            signal: AbortSignal.timeout(4000),
        });

        if (!nonceRes.ok) return [];
        const nonces = await nonceRes.json().catch(() => null);
        if (!Array.isArray(nonces) || nonces.length === 0) return [];

        const ts = String(Math.floor(Date.now() / 1000));
        const pathAndQuery = `/api/es?${query}`;
        const sig = sign('GET', pathAndQuery, ts, nonces[0], currentCvKey, currentSigKey);

        return await streamSSE(
            pathAndQuery,
            {
                'User-Agent': UA,
                Referer: `${SITE}/`,
                Accept: 'text/event-stream',
                'x-ts': ts,
                'x-cv': currentCv,
                'x-nonce': nonces[0],
                'x-sig': sig,
            },
            8000
        );
    } catch {
        return [];
    }
}

async function refreshKeys() {
    lastRefreshTime = Date.now();
    try {
        const H = { 'User-Agent': UA, Referer: `${SITE}/` };
        const get = async (p) => {
            const r = await fetch(p.startsWith('http') ? p : `${SITE}${p}`, {
                headers: H,
                signal: AbortSignal.timeout(5000),
            });
            if (!r.ok) throw new Error(`${p} -> ${r.status}`);
            return r;
        };

        const decoderOf = (code) => {
            const m = /function (\$[A-Za-z0-9_]+)\(i\)\{if\(i in (\$[A-Za-z0-9_]+)\)return/.exec(code);
            if (!m) return null;
            let d = 0;
            let i = code.indexOf('{', m.index);
            for (; i < code.length; i++) {
                if (code[i] === '{') d++;
                else if (code[i] === '}') {
                    d--;
                    if (d === 0) break;
                }
            }
            const head = code.slice(code.indexOf('(function(){') + '(function(){'.length, i + 1);
            return { name: m[1], fn: new Function(`${head}; return ${m[1]};`)() };
        };

        const deobf = (code, dec) => {
            if (!dec) return code;
            return code.replace(new RegExp(`\\${dec.name}\\((\\d+)\\)`, 'g'), (_, n) => JSON.stringify(dec.fn(+n)));
        };

        const hmacHex = (keyBuf, msg) => crypto.createHmac('sha256', keyBuf).update(msg, 'latin1').digest('hex');

        const aesGcm = (b64, keyHex) => {
            const raw = Buffer.from(b64.trim(), 'base64');
            const iv = raw.subarray(0, 12);
            const ct = raw.subarray(12);
            const d = crypto.createDecipheriv('aes-128-gcm', Buffer.from(keyHex, 'hex'), iv);
            d.setAuthTag(ct.subarray(ct.length - 16));
            return zlib.gunzipSync(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()])).toString('utf8');
        };

        const wasmData = (buf) => {
            let p = 8;
            const leb = () => {
                let r = 0;
                let s = 0;
                let x;
                do {
                    x = buf[p++];
                    r |= (x & 0x7f) << s;
                    s += 7;
                } while (x & 0x80);
                return r >>> 0;
            };
            while (p < buf.length) {
                const id = buf[p++];
                const len = leb();
                const end = p + len;
                if (id === 11) {
                    leb();
                    leb();
                    while (buf[p] !== 0x0b) p++;
                    p++;
                    const n = leb();
                    return buf.subarray(p, p + n);
                }
                p = end;
            }
            throw new Error('no data section');
        };

        const html = await (await get('/')).text();
        const scripts = [...html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map(m => m[1]);
        for (const m of html.matchAll(/atob\("([A-Za-z0-9+\/=]+)"\)\.replace\([\s\S]{0,160}?charCodeAt\(0\)\^(\d+)/g)) {
            const url = Buffer.from(m[1], 'base64')
                .toString('latin1')
                .split('')
                .map(c => String.fromCharCode(c.charCodeAt(0) ^ +m[2]))
                .join('');
            if (/^\/_next\/static\/chunks\/.+\.js/.test(url)) scripts.push(url);
        }

        let boot = null;
        let strings = null;
        for (const s of scripts) {
            const code = await (await get(s)).text();
            const dec = decoderOf(code);
            if (!dec) continue;
            const found = [];
            for (let i = 0; i < 400; i++) {
                try { found.push(dec.fn(i)); } catch { break; }
            }
            if (found.some(x => /hkf9[^\/]*\.bin/.test(x))) {
                boot = s;
                strings = found;
                break;
            }
        }
        if (!boot) return false;

        const wasmPath = strings.find(x => /hkf9[^\/]*\.bin/.test(x));
        const cv = (/[?&]v=([0-9a-f]+)/.exec(wasmPath) || /hkf9\.([0-9a-f]+)\.bin/.exec(wasmPath) || [])[1];
        if (!cv) return false;

        const wasm = Buffer.from(await (await get(wasmPath)).arrayBuffer());
        const d = wasmData(wasm);
        const keyBuf = Buffer.alloc(64);
        for (let i = 0; i < 64; i++) keyBuf[i] = d[i] ^ d[64 + (i & 7)];
        const sigKey = keyBuf.toString('latin1');

        const kText = await (await get('/api/k')).text();
        const aesKey = hmacHex(keyBuf, kText).slice(0, 32);

        let stage2Code = null;
        for (const s of strings.filter(x => /^\/_next\/static\/chunks\/[0-9a-f]+\.js$/.test(x))) {
            try {
                stage2Code = aesGcm(await (await get(s)).text(), aesKey);
                break;
            } catch { }
        }
        if (!stage2Code) return false;

        const urls = new Set();
        for (const m of (stage2Code + strings.join('\n')).matchAll(/\/_next\/static\/[A-Za-z0-9_\-\/]+\.js/g)) {
            urls.add(m[0]);
        }
        const list = [...urls];
        let hit = null;

        for (let i = 0; i < list.length && !hit; i += 8) {
            await Promise.all(
                list.slice(i, i + 8).map(async (u) => {
                    if (hit) return;
                    try {
                        const r = await fetch(SITE + u, { headers: H });
                        if (!r.ok) return;
                        let code;
                        try { code = aesGcm(await r.text(), aesKey); } catch { return; }
                        const dec = decoderOf(code);
                        const text = deobf(code, dec);
                        if (!/x-sig/.test(text)) return;
                        const k1 = /\/\^\\\/api\\\/\(e\|es[^\/]*\/,\s*[A-Za-z_$][\w$]*\s*=\s*"([0-9a-f]{64})"/.exec(text);
                        const old = /"([0-9a-f]{64})"\s*,\s*[A-Za-z_$][\w$]*\s*=\s*"([0-9a-f]{12})"/.exec(text);
                        const xcv = /"x-cv"\s*,\s*"([0-9a-f]{12})"/.exec(text);
                        const cvKey = k1 ? k1[1] : old ? old[1] : null;
                        if (cvKey) hit = { cvKey, cv: xcv ? xcv[1] : old ? old[2] : cv };
                    } catch { }
                })
            );
        }

        if (hit && hit.cvKey) {
            currentCv = hit.cv;
            currentCvKey = hit.cvKey;
            currentSigKey = sigKey;
            return true;
        }
    } catch { }
    return false;
}

export async function getStream(args) {
    const { id, s, e } = args || {};
    const idNum = parseInt(id, 10);
    if (!idNum) return null;

    const isTv = s != null && e != null;
    const season = isTv ? (parseInt(s, 10) || 1) : 1;
    const episode = isTv ? (parseInt(e, 10) || 1) : 1;

    try {
        let candidates = await queryVivarium(idNum, isTv, season, episode);

        if ((!candidates || candidates.length === 0) && Date.now() - lastRefreshTime > 600000) {
            const refreshed = await refreshKeys();
            if (refreshed) {
                candidates = await queryVivarium(idNum, isTv, season, episode);
            }
        }

        if (!Array.isArray(candidates) || candidates.length === 0) {
            return null;
        }

        const allUrls = [];
        const seen = new Set();

        for (const c of candidates) {
            if (!c?.url) continue;
            const streamUrl = c.url.startsWith('/') ? `${SITE}${c.url}` : c.url;
            if (seen.has(streamUrl)) continue;
            seen.add(streamUrl);

            const quality = normalizeQuality(c.quality, c.rank);
            const serverName = c.provider || 'Server';

            const flags = [];
            if (c.hdr) flags.push('HDR');
            if (c.hevc) flags.push('HEVC');
            if (c.opt) flags.push('Direct');
            const flagStr = flags.length > 0 ? ` [${flags.join(' · ')}]` : '';

            const type = c.type
                || (streamUrl.includes('.m3u8') ? 'hls' : (streamUrl.includes('.mpd') ? 'dash' : 'mp4'));

            allUrls.push({
                url: streamUrl,
                server: `Vivarium - ${serverName}${flagStr}`,
                quality,
                type,
                headers: PLAYBACK_HEADERS,
            });
        }

        if (!allUrls.length) return null;

        allUrls.sort((a, b) => qualityScore(b.quality) - qualityScore(a.quality));

        return {
            url: allUrls[0].url,
            headers: allUrls[0].headers,
            allUrls,
        };
    } catch {
        return null;
    }
}