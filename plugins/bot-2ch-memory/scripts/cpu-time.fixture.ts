/** The CPU time (ms) `run` takes on this thread. Unlike the clock, it does not grow while other processes hold the CPU. */
export const cpuTime = (run: () => unknown): number => {
  const before = process.threadCpuUsage();
  run();
  const { user, system } = process.threadCpuUsage(before);
  return (user + system) / 1000;
};

/** Over 20 times what a linear pass over the inputs of these tests takes, and a third or less of a quadratic one. */
export const LINEAR_MS = 300;
