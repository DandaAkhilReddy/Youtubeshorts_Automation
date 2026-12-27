// Is the program with this number still running? Locks and folders of programs that are gone may be taken away. (Linux and macOS.)
export const running = (pid) => {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // it runs, but belongs to somebody else
  }
};
