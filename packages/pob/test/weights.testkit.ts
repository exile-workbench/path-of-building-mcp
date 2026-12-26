// Test kit of the engine request `weights`: its pages one after another, with a refusal as an error. Test code only.
import type { Weighed, WeightsRequest } from '../src/engine/weights-request.ts';
import type { Ask } from './corpus.testkit.ts';

type Page = Exclude<Weighed, { readonly refused: unknown }>;

const weighedOf = async (ask: Ask, request: WeightsRequest): Promise<Weighed> => {
  const answer = await ask(request);
  if (!answer.ok) {
    throw new Error(`${answer.code}: ${answer.message}`);
  }
  return answer.value;
};

/** What a request that has to be refused says. */
export const refusedOf = async (ask: Ask, request: WeightsRequest): Promise<string> => {
  const value = await weighedOf(ask, request);
  return 'refused' in value ? `${value.refused.code}: ${value.refused.message}` : 'taken';
};

export const pageOf = async (ask: Ask, request: WeightsRequest): Promise<Page> => {
  const value = await weighedOf(ask, request);
  if ('refused' in value) {
    throw new Error(`${value.refused.code}: ${value.refused.message}`);
  }
  return value;
};

/** Every page of a category, one after the other. */
export const pagesOf = async (ask: Ask, request: WeightsRequest): Promise<readonly Page[]> => {
  const pages = [await pageOf(ask, request)];
  for (let last = pages[0]?.last ?? null; last !== null; last = pages.at(-1)?.last ?? null) {
    pages.push(await pageOf(ask, { ...request, after: last }));
  }
  return pages;
};
