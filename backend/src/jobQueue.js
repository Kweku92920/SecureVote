const queues = new Map();
const concurrentPools = new Map();

/** Sequential FIFO queue (strict ordering per queue name). */
export const enqueueJob = (name, task) => {
  if (!queues.has(name)) queues.set(name, Promise.resolve());

  const next = queues
    .get(name)
    .then(task)
    .catch((error) => {
      console.error(`[job:${name}]`, error);
    });

  queues.set(name, next);
  return next;
};

/** Bounded concurrent background worker pool so I/O jobs (e.g. SMS) do not block voters or serialize behind one slow call. */
export const enqueueConcurrentJob = (name, task, { concurrency = 6 } = {}) => {
  const maxWorkers = Math.max(1, Number(concurrency) || 6);
  let pool = concurrentPools.get(name);
  if (!pool) {
    pool = { active: 0, pending: [] };
    concurrentPools.set(name, pool);
  }

  const runNext = () => {
    while (pool.active < maxWorkers && pool.pending.length > 0) {
      const { fn, resolve } = pool.pending.shift();
      pool.active += 1;
      Promise.resolve()
        .then(fn)
        .catch((error) => {
          console.error(`[job:${name}]`, error);
        })
        .finally(() => {
          pool.active -= 1;
          resolve();
          runNext();
        });
    }
  };

  return new Promise((resolve) => {
    pool.pending.push({ fn: task, resolve });
    runNext();
  });
};

export const getQueueStats = (name) => {
  const pool = concurrentPools.get(name);
  return {
    active: pool?.active || 0,
    pending: pool?.pending?.length || 0,
  };
};
