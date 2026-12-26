// Whether a process runs, for a lock or a leftover that names its owner's pid. Exports pidAlive.

/** True while a process with `pid` exists (EPERM = it exists under another user). */
export const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
};
