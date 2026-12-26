// The words of a job that is off (S15b R18, S31 R8, S20 R31; moved from the Hub's job-words.ts and WatchOff.vue 23.12.2026): one home for the Hub's screens and the overlay's My Market widget. Pure.
import { wordOf } from '../common/number-text.ts';

// The Configure page calls the same things by the same words (the Hub's launcher/labels.ts).
const NAMES = {
  ninja: 'poe.ninja prices',
  'rates-fallback': 'Fallback rates',
  backup: 'Store backup',
  grading: 'Price check grading',
  'shop-watch': 'Shop watch',
  'market-watch': 'Market watch',
  scanner: 'Market scanner',
  'sales-watch': 'Sales watch',
  'stash-watch': 'Stash watch',
  'stash-prune': 'Old snapshot cleanup',
} as const;

/** The job without its game: the known words, else the id's own. */
export const jobWords = (id: string): string => {
  const base = id.replace(/-poe[12]$/u, '');
  const words = base.replaceAll('-', ' ');
  return wordOf(NAMES, base) ?? words.slice(0, 1).toUpperCase() + words.slice(1);
};

const STOPS = {
  ninja: 'so no prices are read',
  'shop-watch': 'so new listings are not read',
  'market-watch': 'so the listings are not priced',
  'sales-watch': 'so new sales are not read',
  'stash-watch': 'so no new snapshot is taken',
} as const;

/** `Shop watch is off, so new listings are not read.` */
export const watchOffLine = (job: string): string =>
  `${jobWords(job)} is off, ${wordOf(STOPS, job) ?? 'so this page does not change'}.`;

/** What to do about the jobs that are off. */
export const turnOnText = (jobs: readonly string[]): string =>
  jobs.length > 1 ? 'Turn them on in Jobs' : 'Turn it on in Jobs';
