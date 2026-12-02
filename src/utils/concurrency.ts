export interface MapConcurrentOptions {
  /**
   * Maximum number of mapper calls allowed to run at once.
   *
   * Values are clamped to at least `1`. `Infinity` (the default) keeps
   * `Promise.all` behavior and runs every item concurrently.
   *
   * @default Infinity
   */
  concurrency?: number;
}

/**
 * Maps over an array with a bounded number of concurrent mapper calls.
 *
 * The result array always follows the input order, regardless of the order in
 * which individual mapper calls finish. When a mapper rejects, no new calls are
 * started and the first error is thrown after the in-flight calls settle.
 */
export async function mapConcurrent<T, R>(
  items: readonly T[],
  mapper: (item: T, index: number) => R | PromiseLike<R>,
  options: MapConcurrentOptions | number = {},
): Promise<Awaited<R>[]> {
  const itemCount = items.length;
  if (itemCount === 0) {
    return [];
  }

  const concurrency = resolveConcurrency(
    typeof options === "number" ? options : options.concurrency,
    itemCount,
  );

  if (concurrency >= itemCount) {
    return Promise.all(items.map((item, index) => mapper(item, index)));
  }

  const results: Awaited<R>[] = Array.from({ length: itemCount });
  let nextIndex = 0;
  let failure: { error: unknown } | undefined;

  const runWorker = async (): Promise<void> => {
    while (!failure) {
      const index = nextIndex++;
      if (index >= itemCount) {
        return;
      }
      try {
        results[index] = await mapper(items[index], index);
      } catch (error) {
        failure ??= { error };
        return;
      }
    }
  };

  const workers: Promise<void>[] = [];
  for (let i = 0; i < concurrency; i++) {
    workers.push(runWorker());
  }
  await Promise.all(workers);

  if (failure) {
    throw failure.error;
  }

  return results;
}

function resolveConcurrency(concurrency: number | undefined, itemCount: number): number {
  if (concurrency === Infinity) {
    return itemCount;
  }
  if (concurrency === undefined || !Number.isFinite(concurrency)) {
    return concurrency === undefined ? itemCount : 1;
  }
  return Math.min(itemCount, Math.max(1, Math.floor(concurrency)));
}
