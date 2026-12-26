// Checks a config change against PoB's own option list before an engine sees it (S40 R22, AC22, T5.1): a wrong name or value is refused and the right one named.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { Change, ConfigOption, PobValue } from '../engine/protocol.ts';
import { closest } from './closest.ts';

const OFFERED = 3;

const quoted = (value: PobValue): string =>
  typeof value === 'string' ? `"${value}"` : String(value);

/** The closest choices by their value or their label, each as `value (label)`. */
const choiceHint = ({ choices }: ConfigOption, value: PobValue): string => {
  const texts = choices.flatMap((choice) => [String(choice.value), choice.label]);
  const near = closest(String(value), texts, texts.length).flatMap((text) =>
    choices.filter((choice) => String(choice.value) === text || choice.label === text),
  );
  const named = [...new Set(near)]
    .slice(0, OFFERED)
    .map((choice) => `${quoted(choice.value)} (${choice.label})`);
  return `The closest choices: ${named.join(', ')}.`;
};

const whole = (value: PobValue): boolean => Number.isSafeInteger(value);

/** Null = the option takes the value, else what it takes. PoB's own fields set the limits (ConfigTab.lua): its 'count' has no sign. */
const wrongValue = (option: ConfigOption, value: PobValue): string | null => {
  switch (option.type) {
    case 'check':
      return typeof value === 'boolean' ? null : 'It is a yes or no: true or false.';
    case 'text':
      return typeof value === 'string' ? null : 'It takes a text.';
    case 'list':
      return option.choices.some((choice) => choice.value === value)
        ? null
        : choiceHint(option, value);
    case 'count':
      return whole(value) && Number(value) >= 0 ? null : 'It takes a whole number from 0.';
    case 'countAllowZero':
    case 'integer':
      return whole(value) ? null : 'It takes a whole number.';
    case 'float':
      return Number.isFinite(value) ? null : 'It takes a number.';
  }
};

/** The change PoB takes, or why not. A name counts only as PoB spells it: another case is refused with the right one. */
export const checkChange = (
  options: readonly ConfigOption[],
  name: string,
  value: PobValue,
): Result<Change, Refusal> => {
  const option = options.find((known) => known.name === name);
  if (option === undefined) {
    const names = options.map((known) => known.name);
    return {
      ok: false,
      error: {
        code: 'unknown-option',
        message: `PoB has no config option "${name}".`,
        hint: `The closest ones: ${closest(name, names, OFFERED).join(', ')}.`,
      },
    };
  }
  const hint = wrongValue(option, value);
  if (hint !== null) {
    const message = `The config option ${name} ("${option.label}") does not take ${quoted(value)}.`;
    return { ok: false, error: { code: 'bad-arguments', message, hint } };
  }
  return { ok: true, value: { kind: 'config', option: name, value } };
};
