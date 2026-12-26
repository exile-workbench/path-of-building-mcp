// @layer unit. What a run of a command answers and leaves in the log: the answer as it is, the host's own words for a defect, one line each way with no argument in it.
import type { PobRunAnswer } from '@exile-workbench/contracts/pob';
import { describe, expect, it } from 'vitest';
import { createRunner } from './runner.ts';

const ARGS = { file: 'C:\\private\\build.xml' } as const;

const ranWith = async (run: () => Promise<PobRunAnswer>, gone = new AbortController().signal) => {
  const logged: { readonly fields: object; readonly line: string | undefined }[] = [];
  const write = (fields: object, line?: string): void => {
    logged.push({ fields, line });
  };
  let now = 0;
  const monoMs = (): number => {
    now += 5;
    return now;
  };
  const runner = createRunner({
    run,
    logger: { info: write, error: write },
    clock: { monoMs },
    faultText: 'it broke, see the log',
  });
  return { answer: await runner('load', ARGS, gone), logged };
};

describe('one run of a command', () => {
  it.each([
    { answer: { ok: true, text: 'Loaded', data: null }, outcome: 'answered' },
    { answer: { ok: false, code: 'bad-build', message: 'no build' }, outcome: 'bad-build' },
  ] as const)('$outcome: hands the answer on and logs how it ended', async (row) => {
    const { answer, logged } = await ranWith(async () => Promise.resolve(row.answer));

    expect(answer).toEqual(row.answer);
    expect(logged).toEqual([
      { fields: { command: 'load', outcome: row.outcome, tookMs: 5 }, line: 'pob.run' },
    ]);
  });

  const breaks = async (): Promise<PobRunAnswer> => Promise.reject(new Error('a bug'));

  it('that throws answers the words of the host and logs the cause', async () => {
    const { answer, logged } = await ranWith(breaks);

    expect(answer).toEqual({ code: 'internal_error', message: 'it broke, see the log' });
    expect(logged).toMatchObject([
      { fields: { err: { message: 'a bug' }, outcome: 'failed' }, line: 'pob.run-failed' },
    ]);
    expect(JSON.stringify(logged)).not.toContain('private');
  });

  it('whose caller left is no failure in the log', async () => {
    const { logged } = await ranWith(breaks, AbortSignal.abort());

    expect(logged).toMatchObject([{ fields: { outcome: 'caller-left' }, line: 'pob.run' }]);
  });
});
