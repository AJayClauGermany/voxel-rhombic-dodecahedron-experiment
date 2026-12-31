/** What the measuring scripts share: tables in Markdown, and jobs spread over the machine's cores. */
export const percent = (value: number, digits = 1) => `${(value * 100).toFixed(digits)}%`;

export function table(title: string, head: readonly string[], rows: readonly (readonly (string | number)[])[]) {
  console.log(`\n### ${title}\n\n| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|`);
  for (const row of rows) console.log(`| ${row.join(' | ')} |`);
}

/**
 * Runs `work` on every job, up to four at once, each in a worker that loads `script` again,
 * and gives back the results in order. In a worker it answers and never resolves.
 */
export async function inWorkers<Job, Result>(
  script: string,
  jobs: readonly Job[],
  work: (job: Job) => Result,
): Promise<Result[]> {
  if (!Bun.isMainThread) {
    self.onmessage = (event: MessageEvent<Job>) => postMessage(work(event.data));
    return new Promise(() => {});
  }
  const waiting = [...jobs.entries()];
  const results: Result[] = [];
  const one = (job: Job) =>
    new Promise<Result>((resolve, reject) => {
      const worker = new Worker(script);
      worker.onmessage = (event: MessageEvent<Result>) => {
        resolve(event.data);
        worker.terminate();
      };
      worker.onerror = (event) => reject(new Error(event.message));
      worker.postMessage(job);
    });
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(4, navigator.hardwareConcurrency - 1)) }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) results[next[0]] = await one(next[1]);
    }),
  );
  return results;
}
