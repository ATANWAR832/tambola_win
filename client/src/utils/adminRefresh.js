// Limit this dashboard to two concurrent reads, including background polls.
// A write that finishes mid-refresh needs one new read after the current batch.
export function createAdminRefresh(readers, { onBusy, onResult, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  let running = null;
  let polling = false;
  let queued = false;

  async function readSections(keys, retry = true) {
    const pending = [...keys];
    const failed = [];
    async function worker() {
      while (pending.length) {
        const key = pending.shift();
        try {
          await readers[key]();
          onResult(key, null);
        } catch (error) {
          const temporary = error.data?.retryable !== false &&
            ([502, 503, 504].includes(error.status) || (error instanceof TypeError && !error.status));
          // The PHP rooms request can advance scheduled draws. Leave that to
          // the next regular poll instead of replaying it on an uncertain result.
          if (retry && temporary && key !== 'rooms') failed.push(key);
          else onResult(key, error);
        }
      }
    }
    await Promise.all([worker(), worker()]);
    if (failed.length) {
      await wait(600);
      await readSections(failed, false);
    }
  }

  async function run() {
    do {
      queued = false;
      if (!polling) onBusy(true);
      await readSections(polling ? ['rooms', 'overview'] : Object.keys(readers), !polling);
      polling = false;
    } while (queued);
  }

  return function refresh(reason = 'afterWrite') {
    if (running) {
      if (reason === 'afterWrite' || (polling && reason === 'manual')) queued = true;
      return running;
    }
    polling = reason === 'poll';
    running = run().finally(() => {
      running = null;
      onBusy(false);
    });
    return running;
  };
}
