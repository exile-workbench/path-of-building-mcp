// One command run for every face of the commands: the answer, or the fault of a command that threw, with one log line either way.
import type { ApiError } from '@exile-workbench/contracts';
import type { PobRunAnswer, PobRunRequest } from '@exile-workbench/contracts/pob';
import type { HostLogger } from './logger.ts';

/** What a face answers: the command's own answer or refusal, or the fault when it threw. */
export type Ran = PobRunAnswer | ApiError;

/** Never rejects. `gone` aborts when the caller left. */
export type RunPob = (
  command: string,
  args: PobRunRequest['args'],
  gone: AbortSignal,
) => Promise<Ran>;

type RunnerDeps = {
  readonly run: (
    command: string,
    args: PobRunRequest['args'],
    signal: AbortSignal,
  ) => Promise<PobRunAnswer>;
  readonly logger: Pick<HostLogger, 'info' | 'error'>;
  readonly clock: { readonly monoMs: () => number };
  /** What the caller reads of a command that threw: where its cause is found. */
  readonly faultText: string;
};

// No refusal code stands for a fault of ours: the run route answers it as a 500, a tool as its error.
const fault = (message: string): ApiError => ({ code: 'internal_error', message });

// No line holds an argument: a path, a label or a build belongs to the caller.
export const createRunner =
  ({ run, logger, clock, faultText }: RunnerDeps): RunPob =>
  async (command, args, gone) => {
    const startedMs = clock.monoMs();
    const fieldsOf = (outcome: string) => ({
      command,
      outcome,
      tookMs: Math.round(clock.monoMs() - startedMs),
    });
    try {
      const answer = await run(command, args, gone);
      logger.info(fieldsOf(answer.ok ? 'answered' : answer.code), 'pob.run');
      return answer;
    } catch (error) {
      if (gone.aborted) {
        logger.info(fieldsOf('caller-left'), 'pob.run');
      } else {
        logger.error({ err: error, ...fieldsOf('failed') }, 'pob.run-failed');
      }
      return fault(faultText);
    }
  };
