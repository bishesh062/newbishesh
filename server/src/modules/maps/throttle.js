/**
 * Spaces the start of calls to one upstream service at least `minIntervalMs` apart (the public
 * OpenStreetMap services ask for at most about one request per second) and refuses new work
 * when too many calls are already waiting, so a burst fails fast instead of piling up.
 */
export class UpstreamBusyError extends Error {
  constructor(reason = 'too many map requests are waiting') {
    super(`Map service busy: ${reason}`);
    this.name = 'UpstreamBusyError';
  }
}

export function createThrottle({ minIntervalMs, maxQueue = 20 }) {
  let tail = Promise.resolve();
  let lastStart = 0;
  let waiting = 0;
  return async function run(task) {
    if (waiting >= maxQueue) throw new UpstreamBusyError();
    waiting += 1;
    const turn = tail.then(async () => {
      const wait = lastStart + minIntervalMs - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      lastStart = Date.now();
    });
    tail = turn;
    try {
      await turn;
    } finally {
      waiting -= 1;
    }
    return task();
  };
}
