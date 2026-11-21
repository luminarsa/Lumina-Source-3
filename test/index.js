// usage: npm test -- [sourceKey?] [multi?]
// example: npm test -- all multi
// example: npm test -- pengu
// Configure the variables below to customize your testing environment

import fs from "fs";
import path from "path";
import VylaSDK from "../src/sdk.js";
import dotenv from "dotenv";

let dfMultiSources = (process.argv[2] ? (process.argv[2] === "all" ? [] : [process.argv[2]]) : []);

let CONFIG = {
    DEBUG: false,                 // Set to true to print outgoing requests, headers, formats, and responses

    MOVIE_ID: "936075",             // Movie TMDB ID to test
    TV_ID: "37854",               // TV TMDB ID to test, for anime I recommend using a random ID like 37854
    TV_SEASON: "1",              // TV Season to test
    TV_EPISODE: "1",             // TV Episode to test
    STREAM_SOURCE: process.argv[2] || "",    // Source key to test

    TEST_SUBTITLE: false,
    TEST_DOWNLOAD: false,
    TEST_MOVIE: true,
    TEST_TV: true,

    TEST_MULTI: {           // more advanced testing system that tests multiple at once
        enabled: false         || (process.argv[3]||"").includes("multi"),
        sources: [
            // empty array (all) or array of source keys
            ...dfMultiSources
        ],
        tv: [{
            id: "37854",
            season: "1",
            episode: "1"
        }, {
            id: "79744",
            season: "1",
            episode: "1"
        }],
        movies: ["687163", "936075", "1204680"],
    },

    EXTRA_SDK_PARAMS: {
        // from pengu.uk:
        penguManifest: "https://pengu.uk/%7B%22auth_token%22%3A%22ez3o3OfAH1bl24mzPW2VJg3_vnszPTy0naKbBVlOrJ0%22%7D/manifest.json"
        // flareSolverrUrl: "",
    }
};

dotenv.config({
    debug: CONFIG.DEBUG
});

// debug
if (CONFIG.DEBUG && !process.argv.includes("all")) {
    const originalFetch = globalThis.fetch;

    const debugFile = path.resolve("test/debug-output.json");
    fs.mkdirSync(path.dirname(debugFile), { recursive: true });

    const logs = [];

    const save = () => {
        fs.writeFileSync(debugFile, JSON.stringify(logs, null, 2));
    };

    globalThis.fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input?.url || String(input);

        const request = {
            timestamp: new Date().toISOString(),
            request: {
                url,
                method: init?.method || "GET",
                headers: init?.headers || {},
                body: init?.body || null
            }
        };

        console.log("\nRequest:");
        console.log(`URL:    ${url}`);
        console.log(`Method: ${request.request.method}`);
        if (init?.headers) console.log("Headers:", JSON.stringify(init.headers, null, 2));
        if (init?.body) console.log("Body:", init.body);

        try {
            const response = await originalFetch(input, init);

            request.response = {
                status: response.status,
                statusText: response.statusText
            };

            console.log("\nResponse:");
            console.log(`URL:    ${url}`);
            console.log(`Status: ${response.status} ${response.statusText}`);

            try {
                const clone = response.clone();
                const text = await clone.text();

                try {
                    request.response.format = "json";
                    request.response.body = JSON.parse(text);

                    console.log("Format: JSON");
                    console.log(JSON.stringify(request.response.body, null, 2));
                } catch {
                    request.response.format = "text";
                    request.response.body = text;

                    console.log("Format: Text/HTML");
                    console.log(text.substring(0, 800) + (text.length > 800 ? "..." : ""));
                }
            } catch (err) {
                request.response.body = `<Failed to read response body: ${err.message}>`;
            }

            logs.push(request);
            save();

            return response;
        } catch (err) {
            request.error = err.message;
            logs.push(request);
            save();

            console.log(`URL:   ${url}`);
            console.log(`Error: ${err.message}`);

            throw err;
        }
    };
}

const sdk = new VylaSDK({
    tmdbApiKey: process.env.TMDB_API_KEY,
    febboxUiToken: process.env.FEDDB || null,
    ...CONFIG.EXTRA_SDK_PARAMS
});

if (process.argv.includes("all")) {
    const sources = sdk.getSources(true);
    console.log(`Testing ${sources.length} sources in parallel...\n`);

    const results = {};
    const failed = [];

    await Promise.all(
        sources.map(async (cfg) => {
            try {
                const res = await sdk.probeSource(cfg.key);
                results[cfg.key] = res;
                if (res?.ok) {
                    console.log(`[PASS] ${cfg.key} (${res.ms}ms)`);
                } else {
                    failed.push(cfg.key);
                    console.log(`[FAIL] ${cfg.key} (${res?.ms ?? 0}ms)`);
                }
            } catch (err) {
                results[cfg.key] = { ok: false, ms: null, error: err.message };
                failed.push(cfg.key);
                console.log(`[FAIL] ${cfg.key} (${err.message})`);
            }
        })
    );

    console.log(`\nFinished testing. Total: ${sources.length}, Passed: ${sources.length - failed.length}, Failed: ${failed.length}`);
    console.log("Sources that returned nothing:", failed);

    const debugFile = path.resolve("test/debug-output.json");
    fs.mkdirSync(path.dirname(debugFile), { recursive: true });
    fs.writeFileSync(debugFile, JSON.stringify({
        sourcesThatReturnedNothing: failed,
        results
    }, null, 2));

    process.exit(0);
}

console.log("Starting...");

if (CONFIG.TEST_SUBTITLE && CONFIG.TEST_TV) {
    try {
        console.log(`\nTV Subtitles for ID: ${CONFIG.TV_ID} (S${CONFIG.TV_SEASON}E${CONFIG.TV_EPISODE})`);
        const tvSubs = await sdk.getSubtitles(CONFIG.TV_ID, CONFIG.TV_SEASON, CONFIG.TV_EPISODE);
        console.log("TV Subtitles Count:", tvSubs.length);
        console.log("First TV Subtitle Sample:", tvSubs[0] || "None");
    } catch (err) {
        console.error("TV Subtitles Error:", err.message);
    }
} else {
    console.log("\nSkipped Subtitles Test");
}

if (CONFIG.TEST_SUBTITLE && CONFIG.TEST_MOVIE) {
    try {
        console.log(`\nMovie Subtitles for ID: ${CONFIG.MOVIE_ID}`);
        const movieSubs = await sdk.getSubtitles(CONFIG.MOVIE_ID);
        console.log("Movie Subtitles Count:", movieSubs.length);
        console.log("First Subtitle Sample:", movieSubs[0] || "None");
    } catch (err) {
        console.error("Movie Subtitles Error:", err.message);
    }
} else {
    console.log("\nSkipped Subtitles Test");
}

if (CONFIG.TEST_DOWNLOAD && CONFIG.TEST_MOVIE) {
    try {
        console.log(`\nMovie Downloads for ID: ${CONFIG.MOVIE_ID}`);
        const movieDownloads = await sdk.getDownloads(CONFIG.MOVIE_ID);
        console.log("Movie Downloads:", movieDownloads);
    } catch (err) {
        console.error("Movie Downloads Error:", err.message);
    }
} else {
    console.log("\nSkipped Downloads Test");
}

if (CONFIG.TEST_DOWNLOAD && CONFIG.TEST_TV) {
    try {
        console.log(`\nTV Downloads for ID: ${CONFIG.TV_ID} (S${CONFIG.TV_SEASON}E${CONFIG.TV_EPISODE})`);
        const tvDownloads = await sdk.getDownloads(CONFIG.TV_ID, CONFIG.TV_SEASON, CONFIG.TV_EPISODE);
        console.log("TV Downloads:", tvDownloads);
    } catch (err) {
        console.error("TV Downloads Error:", err.message);
    }
} else {
    console.log("\nSkipped Downloads Test");
}

if (CONFIG.TEST_MOVIE) {
    try {
        console.log(`\nMovie Stream from "${CONFIG.STREAM_SOURCE}" for ID: ${CONFIG.MOVIE_ID}`);
        const movieResult = await sdk.getStream(CONFIG.STREAM_SOURCE, CONFIG.MOVIE_ID);
        console.log("Movie Stream:", movieResult);
    } catch (err) {
        console.error("Movie Stream Error:", err.message);
    }
} else {
    console.log("\nSkipped Stream Test");
}

if (CONFIG.TEST_TV) {
    try {
        console.log(`\nTV Stream from "${CONFIG.STREAM_SOURCE}" for ID: ${CONFIG.TV_ID} (S${CONFIG.TV_SEASON}E${CONFIG.TV_EPISODE})`);
        const tvResult = await sdk.getStream(CONFIG.STREAM_SOURCE, CONFIG.TV_ID, CONFIG.TV_SEASON, CONFIG.TV_EPISODE);
        console.log("TV Stream:", tvResult);
    } catch (err) {
        console.error("TV Stream Error:", err.message);
    }
} else {
    console.log("\nSkipped Stream Test");
}

if (CONFIG.TEST_MULTI.enabled) {
    console.log("\nStarting Multi Test...");
    console.log(`Sources: ${CONFIG.TEST_MULTI.sources.length > 0 ? CONFIG.TEST_MULTI.sources.join(", ") : "All"}`);
    console.log(`Movies: ${CONFIG.TEST_MULTI.movies.length > 0 ? CONFIG.TEST_MULTI.movies.join(", ") : "None"}`);
    console.log(`TV Shows: ${CONFIG.TEST_MULTI.tv.length > 0 ? CONFIG.TEST_MULTI.tv.map(tv => `${tv.id} (S${tv.season}E${tv.episode})`).join(", ") : "None"}`);

    // decide whether a getStream result counts as "working"
    const hasStream = (res) => {
        if (!res) return false;
        if (Array.isArray(res.allUrls)) return res.allUrls.length > 0;
        if(res.url) return true;
        return false;
    };

    const sourceKeys = CONFIG.TEST_MULTI.sources.length > 0
        ? CONFIG.TEST_MULTI.sources
        : sdk.getSources(true).map(s => s.key);

    // build the ordered list of things to try - movies first then TV episodes
    const targets = [
        ...CONFIG.TEST_MULTI.movies.map(id => ({
            type: "movie",
            label: `movie ${id}`,
            run: (key) => sdk.getStream(key, id)
        })),
        ...CONFIG.TEST_MULTI.tv.map(tv => ({
            type: "tv",
            label: `tv ${tv.id} (S${tv.season}E${tv.episode})`,
            run: (key) => sdk.getStream(key, tv.id, tv.season, tv.episode)
        }))
    ];

    const results = {};
    const failed = [];

    await Promise.all(
        sourceKeys.map(async (sourceKey) => {
            const start = Date.now();
            const attempts = [];
            let worked = false;

            for (const target of targets) {
                const t0 = Date.now();
                try {
                    const res = await target.run(sourceKey);
                    const ok = hasStream(res);
                    attempts.push({ target: target.label, ok, ms: Date.now() - t0 });

                    if (ok) {
                        worked = true;
                        results[sourceKey] = {
                            ok: true,
                            works: true,
                            workedWith: target.label,
                            ms: Date.now() - start,
                            attempts
                        };
                        console.log(`[PASS] ${sourceKey} via ${target.label} (${Date.now() - start}ms)`);
                        break; // stop testing remaining movies/episodes for this source
                    }
                } catch (err) {
                    attempts.push({ target: target.label, ok: false, ms: Date.now() - t0, error: err.message });
                }
            }

            if (!worked) {
                failed.push(sourceKey);
                results[sourceKey] = {
                    ok: false,
                    works: false,
                    ms: Date.now() - start,
                    attempts
                };
                console.log(`[FAIL] ${sourceKey} (tried ${attempts.length} target${attempts.length === 1 ? "" : "s"})`);
            }
        })
    );

    console.log(`\nFinished multi test. Total: ${sourceKeys.length}, Passed: ${sourceKeys.length - failed.length}, Failed: ${failed.length}`);
    console.log("Sources that returned nothing:", failed);

    const debugFile = path.resolve("test/debug-output.json");
    fs.mkdirSync(path.dirname(debugFile), { recursive: true });
    fs.writeFileSync(debugFile, JSON.stringify({
        sourcesThatReturnedNothing: failed,
        results
    }, null, 2));

    process.exit(0);
}