import test from 'node:test';
import assert from 'node:assert/strict';
import { runConcurrent } from '../src/concurrent.js';
import { inferMediaType, isProviderProxyUrl, normalizeStreamCandidate } from '../src/sdk.js';

test('emits each result as soon as its task completes while preserving result indexes', async () => {
    const items = ['slow', 'fast'];
    const emitted = [];

    const { results, completed, total } = await runConcurrent(
        items,
        async (item) => {
            await new Promise(resolve => setTimeout(resolve, item === 'slow' ? 40 : 5));
            return item.toUpperCase();
        },
        {
            concurrency: 2,
            onResult: (result, progress) => emitted.push({
                result,
                index: progress.index,
                completed: progress.completed,
            }),
        },
    );

    assert.deepEqual(emitted.map(item => item.result), ['FAST', 'SLOW']);
    assert.deepEqual(results, ['SLOW', 'FAST']);
    assert.equal(completed, 2);
    assert.equal(total, 2);
});

test('does not schedule more tasks after the consumer disconnects', async () => {
    const items = [1, 2, 3, 4, 5];
    const started = [];
    let connected = true;

    const { completed, total } = await runConcurrent(
        items,
        async item => {
            started.push(item);
            await new Promise(resolve => setTimeout(resolve, 5));
            return item;
        },
        {
            concurrency: 2,
            shouldContinue: () => connected,
            onResult: () => {
                connected = false;
            },
        },
    );

    assert.equal(completed, 2);
    assert.equal(total, 5);
    assert.deepEqual(started, [1, 2]);
});


test('infers MP4-family containers from URL extensions and does not guess opaque URLs', () => {
    assert.equal(inferMediaType('https://cdn.test/episode.mp4?token=1', 'file'), 'mp4');
    assert.equal(inferMediaType('https://cdn.test/episode.m4v', 'mp4'), 'm4v');
    assert.equal(inferMediaType('https://cdn.test/episode.webm', 'mp4'), 'webm');
    assert.equal(inferMediaType('https://cdn.test/episode.mkv', 'mp4'), 'mkv');
    assert.equal(inferMediaType('https://cdn.test/stream/s/opaque', 'file'), undefined);
});

test('rejects slowdown endpoints and keeps HEVC as codec rather than language', () => {
    assert.equal(normalizeStreamCandidate({ url: 'https://st.111477.xyz/slowdown', type: 'mp4' }), null);
    const stream = normalizeStreamCandidate({
        url: 'https://cdn.test/episode.mp4',
        type: 'file',
        language: 'HEVC',
    });
    assert.equal(stream.type, 'mp4');
    assert.equal(stream.codec, 'HEVC');
    assert.equal(stream.language, null);
});

test('recognizes provider-owned proxy endpoints and excludes the VYLA proxy', () => {
    const provider = 'https://www.chillflix.pw/api/cinepro/proxy?px=abc';
    assert.equal(isProviderProxyUrl(provider), true);
    assert.equal(isProviderProxyUrl('https://cdn.example/episode.mp4'), false);
    assert.equal(isProviderProxyUrl('https://lumina-source-3.onrender.com/api/v1/proxy?url=x', 'https://lumina-source-3.onrender.com'), false);
});
