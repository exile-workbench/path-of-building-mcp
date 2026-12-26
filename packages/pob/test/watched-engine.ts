// The `--import` of an engine a test watches (S41 AC29, AC47): writes what the process opens, one line of JSON each, to the file its URL names as `log`.
import fs from 'node:fs';
import { watchDoors, type Seen } from './closed-doors.testkit.ts';

const main = (log: string | null): 0 => {
  if (log === null) {
    throw new Error('a watched engine needs the path of its log: watched-engine.ts?log=<path>');
  }
  const handle = fs.openSync(log, 'a');
  const tell = (seen: Seen): void => {
    fs.writeSync(handle, `${JSON.stringify(seen)}\n`);
  };
  watchDoors(tell);
  tell({ what: 'on', detail: String(process.pid) });
  return 0;
};

process.exitCode = main(new URL(import.meta.url).searchParams.get('log'));
