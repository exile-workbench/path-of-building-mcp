// Test kit of the command `why` on the real PoB: its answer with the explanation as data.
// Test code only: nothing in the package imports it.
import { z } from 'zod';
import type { Explanation } from '../src/why/explanation.ts';
import type { Opened } from './pob.testkit.ts';

// The data comes from typed code of this process: what is checked is that an explanation stands at its top.
const ExplanationSchema = z.custom<Explanation>(
  (data) => typeof data === 'object' && data !== null && 'sources' in data && 'moved' in data,
);

/** The arguments of the command, by the names it takes. */
type Asked = Readonly<Record<string, unknown>>;

type WhyAnswer = { readonly text: string; readonly data: Explanation };

export const whyOf = async (pob: Opened, asked: Asked): Promise<WhyAnswer> => {
  const { text, data } = await pob.answered('why', asked);
  return { text, data: ExplanationSchema.parse(data) };
};

/** The text of every page under one another: the answer about a damage has several. */
export const textOf = async (pob: Opened, asked: Asked): Promise<string> => {
  const { text: first } = await whyOf(pob, asked);
  const count = Number(/Page 1 of (\d+)/u.exec(first)?.[1] ?? 1);
  const pages = [first];
  for (let page = 2; page <= count; page += 1) {
    pages.push((await whyOf(pob, { ...asked, page })).text);
  }
  return pages.join('\n');
};

/** The answer with what moved the number, or an error when it tells of one state. */
export const movedOf = async (
  pob: Opened,
  asked: Asked,
): Promise<WhyAnswer & { readonly moved: NonNullable<Explanation['moved']> }> => {
  const answer = await whyOf(pob, asked);
  const { moved } = answer.data;
  if (moved === null) {
    throw new Error('the answer tells of no second state');
  }
  return { ...answer, moved };
};
