import test from 'node:test';
import assert from 'node:assert/strict';
import { runConcurrent } from '../src/concurrent.js';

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
