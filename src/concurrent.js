export async function runConcurrent(items, task, options = {}) {
    const concurrency = Math.max(1, Math.min(
        items.length || 1,
        Math.trunc(Number(options.concurrency) || 1)
    ));
    const results = new Array(items.length);
    let nextIndex = 0;
    let completed = 0;

    async function worker() {
        while (options.shouldContinue ? options.shouldContinue() : true) {
            const index = nextIndex++;
            if (index >= items.length) return;

            const result = await task(items[index], index);
            results[index] = result;
            completed += 1;

            if (options.onResult) {
                await options.onResult(result, {
                    index,
                    completed,
                    total: items.length,
                });
            }
        }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    return { results, completed, total: items.length };
}
