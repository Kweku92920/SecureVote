const queues = new Map();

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

