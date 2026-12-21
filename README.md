# @vyla-entertainment/sdk

[![npm version](https://img.shields.io/npm/v/@vyla-entertainment/sdk.svg)](https://www.npmjs.com/package/@vyla-entertainment/sdk)
[![License: CC BY-NC 4.0](https://img.shields.io/badge/License-CC_BY--NC_4.0-lightgrey.svg)](https://creativecommons.org/licenses/by-nc/4.0/)
[![Node.js Version](https://img.shields.io/badge/Node.js-20+-brightgreen.svg)](https://nodejs.org)
[![Documentation](https://img.shields.io/badge/Docs-vyla.cc%2Fsdk-blue)](https://vyla.cc/sdk)
[![GitLab Org](https://img.shields.io/badge/GitLab-vyla--entertainment-orange?logo=gitlab)](https://gitlab.com/vyla-entertainment)

The **Vyla SDK** (`@vyla-entertainment/sdk`) is a modular Node.js/TypeScript resolver package that aggregates 60+ upstream streaming providers, subtitle extractors, embed configurations, and media download handlers. It powers Vyla's desktop sidecar, mobile clients, and the self-hosted Stream API gateway.

---

## Installation

Install via npm, pnpm, or yarn:

```bash
# npm
npm install @vyla-entertainment/sdk

# pnpm
pnpm add @vyla-entertainment/sdk

# yarn
yarn add @vyla-entertainment/sdk
```

**Requirements:** Node.js 20.0.0 or higher (ES Modules).

---

## Quickstart

```javascript
import 'dotenv/config';
import VylaSDK from '@vyla-entertainment/sdk';

const sdk = new VylaSDK({
  tmdbApiKey: process.env.TMDB_API_KEY
});

try {
  const movieStream = await sdk.getStream('vidlink', 155);
  console.log('Stream Candidate URL:', movieStream.url);
  console.log('All candidate streams:', movieStream.allUrls);
  console.log('Required request headers:', movieStream.headers);
} catch (err) {
  console.error('Movie stream resolution failed:', err.message);
}

try {
  const tvStream = await sdk.getStream('vixsrc', 1396, 1, 1);
  console.log('TV Episode stream URL:', tvStream.url);
} catch (err) {
  console.error('TV stream resolution failed:', err.message);
}

const subtitles = await sdk.getSubtitles(155);
console.log(`Found ${subtitles.length} subtitle tracks:`, subtitles.map(s => s.language));
```

---

## Core Capabilities

| Method / Export | Description |
|---|---|
| `sdk.getStream(source, tmdbId, season?, episode?)` | Resolves primary playback URL, fallback URLs, and headers for movies or TV episodes. |
| `sdk.getSources(onlyActive?)` | Returns the list of registered provider configs, including `.dedicated` flags. |
| `sdk.probeSource(source, tmdbId, season?, episode?)` | Fast health-check query that measures latency and stream availability without full payload extraction. |
| `sdk.getSubtitles(tmdbId, season?, episode?)` | Extracts multi-language `.vtt` and `.srt` subtitle tracks. |
| `sdk.getDownloadSources(onlyActive?)` | Returns the list of registered download-capable provider configs. |
| `sdk.getDownload(source, tmdbId, season?, episode?, clientIP?)` | Retrieves direct media downloads from a single download source. |
| `sdk.getDownloads(tmdbId, season?, episode?, options?)` | Retrieves direct media download links across configured download sources. |
| `sdk.getEmbeds(options?)` | Returns embed player configs, optionally filtered by `{ ads: true \| false }`. |
| `sdk.getEmbedUrl(key, tmdbId, season?, episode?)` | Builds a resolved embed player URL for a given embed key. |
| `sdk.getEmbedUrls(tmdbId, season?, episode?, options?)` | Builds resolved embed player URLs for all matching embeds. |
| `DEDICATED_SOURCES` | Exported array of single-host streaming providers. |
| `AGGREGATOR_SOURCES` | Exported array of multi-host crawler aggregators. |
| `DOWNLOADS` / `DOWNLOAD_MAP` | Exported download provider configs backed by `SOURCES`. |
| `EMBEDS` / `EMBED_MAP` | Embed player URL templates pre-tagged with advertising indicators (`ads: false`). |

---

## Contributing a New Provider Scraper

We welcome community contributions for new streaming providers! To author a scraper:

1. Clone the repository: `git clone https://gitlab.com/vyla-entertainment/sdk.git`
2. Create a new provider module in `src/sources/mysource.js` implementing:
   ```javascript
   export default async function mysource(tmdbId, season, episode) {
     return {
       url: 'https://...',
       allUrls: ['https://...'],
       headers: { Referer: 'https://...' },
       subtitles: []
     };
   }
   ```
3. Register the provider in `src/config.js`.
4. Run tests: `npm test`
5. Open a Merge Request on [GitLab](https://gitlab.com/vyla-entertainment/sdk).

Full contributor guide: [https://vyla.cc/sdk/vyla-sdk/contributing](https://vyla.cc/sdk/vyla-sdk/contributing)

---

## Authors &amp; Credits

- **Vyla Entertainment**: [@alwaysmesmerizingyou](https://gitlab.com/alwaysmesmerizingyou)
- **Core Contributor**: [@GavinGoGaming](https://github.com/GavinGoGaming)
- **Full Credits &amp; Acknowledgments**: [https://vyla.cc/misc/project/credit](https://vyla.cc/misc/project/credit)

---

## DMCA &amp; Source Removal Requests

If you are a content owner or provider operator and wish to have a source removed, please refer to our [DMCA Removal Policy](https://vyla.cc/misc/project/DMCA). Vyla is a non-profit hobby and educational project, and we promptly honor all takedown and source removal requests.

---

## Stream Metadata Extraction

The SDK preserves provider-supplied audio and subtitle metadata and also extracts clearly labelled hints from stream labels, release names, and URL filenames when providers expose no structured fields.

- Explicit provider fields remain marked with `languageSource: "provider"`.
- Values inferred from a server label or filename are marked with `languageSource: "label"`; they are hints, not verified media-track inspection.
- Recognised multi-audio labels and release-name language lists populate `audioLanguages`.
- Subtitle track objects and provider-supplied `subtitleLanguages` are preserved. Common release markers such as `ESub` can add a label-derived `subtitleLanguages` value and `subtitleSource: "label"`.
- A language hint does not create a subtitle URL or subtitle track. `subtitles` / `subtitleTracks` remain populated only when the provider actually supplies track data.
- Missing metadata remains missing. The SDK does not claim that a stream has embedded audio or subtitles based solely on an ambiguous label.

## Stream Result Contract

`sdk.getStream(source, tmdbId, season?, episode?)` returns the upstream URL candidates supplied by the selected provider. The SDK does not itself relay media segments through a streaming proxy.

Each candidate can include:

- `url`: provider-returned playback candidate URL.
- `server` and `label`: source/server labels when supplied.
- `quality` and `type`: reported quality and media type. HLS and DASH are inferred from recognizable URL extensions; other URLs are not automatically assumed to be MP4.
- `headers`: candidate-specific request headers, preserved independently for each URL.
- `language` and `languageSource`: language value and whether it came from provider metadata or a source label.
- `audioLanguage`, `audioLanguages`, `languages`, `audioTracks`: optional audio metadata.
- `subtitleLanguages`, `subtitles`, `subtitleTracks`: optional subtitle language and track metadata.
- `codec`, `bitrate`, `size`, `direct`, `skipProxy`: optional technical/playback hints, preserved only when supplied.

The SDK normalizes candidate arrays returned as `allUrls`, `streams`, or `sources` into `allUrls` while retaining the existing top-level result shape. Unknown language and media-type information is left unset rather than guessed. A provider's `sub` or `dub` selection mode is not treated as a spoken-language value.

**Playback caveat:** a provider-returned URL is not automatically guaranteed to be a directly playable media URL. Some providers return a media playlist or file, while others may return an intermediate link that needs provider-specific resolution. The consuming MSA/player should validate candidates and pass through the supplied headers where required.

## License

Licensed under the **Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)** license.


## Incremental Bulk Resolution (SSE)

The self-hosted Lumina Source server keeps its existing JSON endpoints unchanged and also exposes incremental Server-Sent Events (SSE) endpoints:

- `GET /api/v1/streams/movie/:tmdbId/events`
- `GET /api/v1/streams/tv/:tmdbId/:season/:episode/events`

These endpoints resolve the same enabled source pool as the existing bulk endpoints, using the same `BULK_CONCURRENCY` and `BULK_TIMEOUT_MS` settings. Each resolver result is emitted as soon as that resolver finishes; the stream does not wait for every resolver before delivering the first result.

Event sequence:

- `request_started`: request ID, title/episode identifiers, resolver count and concurrency.
- `resolver_result`: one resolver's existing result object, including its success/error state and stream candidates, plus progress counters.
- `complete`: final resolver success/failure totals and unique candidate URL count.
- `stream_error`: request-level streaming error.

The `The `resolver_result` event payload's `result` field uses the same per-resolver fields as the existing bulk response's `results[]` entries. Results arrive in completion order, not configured-source order. The final legacy bulk JSON response remains in its original configured-source order.

Authentication is unchanged. When `API_KEY` is configured, use `Authorization: Bearer <API_KEY>` or `x-api-key`. Browser clients should use `fetch()` with a streaming response reader when they need to attach an authorization header; the native `EventSource` API does not support custom request headers.

Example:

```javascript
const response = await fetch(
  'https://YOUR-VYLA-SERVICE/api/v1/streams/movie/155/events',
  { headers: { Authorization: `Bearer ${API_KEY}` } }
);

if (!response.ok || !response.body) {
  throw new Error(`Vyla streaming request failed: ${response.status}`);
}

const reader = response.body.getReader();
const decoder = new TextDecoder();
let buffer = '';

while (true) {
  const { value, done } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });

  const frames = buffer.split('\n\n');
  buffer = frames.pop() || '';

  for (const frame of frames) {
    const event = frame.match(/^event: (.+)$/m)?.[1];
    const data = frame.match(/^data: (.+)$/m)?.[1];
    if (!event || !data) continue;
    const payload = JSON.parse(data);
    // Handle request_started, resolver_result, complete or stream_error.
    console.log(event, payload);
  }
}
```

Disconnecting the client stops Vyla from scheduling additional resolver work. Resolver calls already in progress are allowed to finish because the current provider SDK methods do not accept a shared AbortSignal; provider-level cancellation can be added separately if the SDK supports it safely.


## Resolver-owned playback proxy

Bulk JSON and incremental SSE stream candidates preserve their direct `url` and also include `proxy_url` / `resolver_proxy_url` pointing to the VYLA-owned `GET /api/v1/proxy` endpoint. `requires_proxy` is true when a candidate has source-specific request headers that the browser cannot reliably supply; otherwise the direct URL remains the preferred candidate and the proxy is available as a fallback.

The proxy streams MP4, M4V, WebM and other media responses without buffering the full file, forwards HTTP Range requests, and rewrites HLS playlist, segment and key URLs through the same resolver-owned endpoint. When `API_KEY` or `PROXY_SIGNING_SECRET` is configured, generated proxy URLs carry a time-limited HMAC signature so the player does not need the upstream API key. Configure `PUBLIC_BASE_URL` to the public VYLA service origin when deployed behind a reverse proxy. MSA only forwards these URLs; it never relays media.
