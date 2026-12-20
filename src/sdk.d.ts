export interface SourceConfig {
    key: string;
    label: string;
    sourceFile: string;
    proxyParam: string;
    timeout: number;
    jitter: number;
    retries: number;
    multiUrl: boolean;
    skipProxy?: boolean;
    cdnHeaders?: {
        pattern: RegExp;
        headers: {
            Referer: string;
            Origin: string;
        };
    }[];
    skipVerify?: boolean;
    verifyHeaders?: boolean;
    disabled?: boolean;
    sourcesTimeout?: number;
    requiresFlare?: boolean;
}

export interface ProbeResult {
    ok: boolean;
    ms: number | null;
}

export interface SubtitleResult {
    label?: string;
    file?: string;
    url?: string;
    lang?: string;
    language?: string;
    type?: "vtt" | "srt" | "ass" | "ssa" | string;
    format?: string;
    default?: boolean;
    source?: string;
    [key: string]: unknown;
}

export interface StreamCandidate {
    url: string;
    headers?: Record<string, string>;
    server?: string;
    label?: string;
    quality?: string;
    type?: "mp4" | "hls" | "dash" | "mkv" | string;
    language?: string;
    languageSource?: 'provider' | 'label';
    subtitleSource?: 'provider' | 'label';
    audioLanguage?: string;
    audioLanguages?: string[];
    languages?: string[];
    audioTracks?: Array<Record<string, unknown>>;
    subtitleLanguages?: string[];
    subtitles?: SubtitleResult[];
    subtitleTracks?: SubtitleResult[];
    audio?: string | Record<string, unknown>;
    codec?: string;
    bitrate?: number | string;
    size?: number | string;
    direct?: boolean;
    skipProxy?: boolean;
    [key: string]: unknown;
}

export interface StreamResult extends StreamCandidate {
    allUrls?: StreamCandidate[];
}

export interface DownloadResult {
    url: string;
    quality: string;
    size: number | null;
    type: "mkv";
    active: boolean;
}

export type ProbeAllResult = Record<string, ProbeResult>;

export interface VylaSDKOptions {
    tmdbApiKey?: string;
    febboxUiToken?: string;
    penguManifest?: string;
    flareSolverrUrl?: string;
}

export default class VylaSDK {
    tmdbApiKey?: string;
    febboxUiToken?: string;
    penguManifest?: string;
    flareSolverrUrl?: string;

    constructor(options?: VylaSDKOptions);

    getSources(excludeDisabled?: boolean, dedicated?: boolean | null): SourceConfig[];

    getEmbeds(options?: { ads?: boolean } | boolean): Array<Record<string, unknown>>;

    getEmbedUrl(key: string, id: string | number, s?: number | null, e?: number | null): string | null;

    getEmbedUrls(id: string | number, s?: number | null, e?: number | null, options?: { ads?: boolean }): Array<Record<string, unknown>>;

    probeAllSources(): Promise<ProbeAllResult>;

    probeSource(key: string): Promise<ProbeResult>;

    getStream(
        key: string,
        id: string | number,
        s?: number | null,
        e?: number | null,
        clientIP?: string | null
    ): Promise<StreamResult | null>;

    getSubtitles(
        id: string | number,
        s?: number | null,
        e?: number | null
    ): Promise<SubtitleResult[]>;

    getDownloadSources(excludeDisabled?: boolean): SourceConfig[];

    getDownload(
        key: string,
        id: string | number,
        s?: number | null,
        e?: number | null,
        clientIP?: string | null
    ): Promise<DownloadResult[]>;

    getDownloads(
        id: string | number,
        s?: number | null,
        e?: number | null,
        options?: Record<string, unknown>
    ): Promise<DownloadResult[]>;
}