// Shared by the test launchers: never start when the computer is short of memory.
import os from 'node:os';
export function enoughMemory(needMB) {
  const free = Math.round(os.freemem() / 1048576);
  if (free >= needMB) return true;
  console.log(`NOT STARTED: ${free} MB free, ${needMB} MB needed. Close something and run again.`);
  return false;
}
