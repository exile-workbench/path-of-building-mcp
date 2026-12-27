// @layer unit
// A page of a build on Mobalytics as a browser saved it: the author's code, and each page that has none.
import { describe, expect, it } from 'vitest';
import type { BuildFileReader } from '../builds/read-build.ts';
import { refusalText } from '../doors/doors.testkit.ts';
import { closedSiteRefusal, fromSavedPage, isPageState } from './saved-page.ts';

const reading = (text: string): BuildFileReader => ({
  kind: async () => Promise.resolve('file'),
  fileStamp: async () => Promise.resolve({ sizeBytes: Buffer.byteLength(text), modifiedAtMs: 7.5 }),
  readRange: async (_, start, length) =>
    Promise.resolve(Buffer.from(text).subarray(start, start + length)),
});

type Page = {
  readonly key?: string;
  readonly answer?: object;
  readonly pobCode?: string | null;
  readonly text?: string;
};

const documentOf = ({ pobCode = null, text = 'A guide' }: Page): object => ({
  error: null,
  data: {
    updatedAt: '2026-12-22T17:00:38Z',
    content: [{ text }],
    data: {
      name: '^1[1.0] Spark',
      pobCode,
      buildVariants: { values: [{ id: 'a' }, { id: 'b' }] },
    },
  },
});

/** The state of a page, nested as the site nests it. */
const stateOf = (page: Page = {}): string => {
  const { key = 'userGeneratedDocumentBySlug', answer = documentOf(page) } = page;
  return JSON.stringify({
    environmentState: { isSsr: true },
    poe2State: { queries: [{ data: [{ game: { documents: { types: [], [key]: answer } } }] }] },
  });
};

const htmlOf = (state: string): string =>
  `<!DOCTYPE html><html><head><script>window.other={"a":1};</script><script>window.__PRELOADED_STATE__=${state};</script></head><body>eNotTheCode</body></html>`;

const read = async (path: string, text: string, hidden: readonly string[] = []) =>
  fromSavedPage({ path, files: reading(text), hidden });
const saved = async (page?: Page, hidden?: readonly string[]) =>
  read('C:\\b.html', htmlOf(stateOf(page)), hidden);

describe('a saved page of a build', () => {
  it.each([
    ['a page', 'C:\\b.HTM', htmlOf(stateOf({ pobCode: ' eNpCODE\n' }))],
    [
      'a page of an author',
      'C:\\b.html',
      htmlOf(stateOf({ pobCode: 'eNpCODE', key: 'userGeneratedDocumentBySlugifiedName' })),
    ],
    ['its state alone', 'C:\\b.json', stateOf({ pobCode: 'eNpCODE' })],
  ])('gives the code of its author: %s', async (_, path, text) => {
    expect(await read(path, text)).toEqual({
      ok: true,
      value: {
        text: { kind: 'code', text: 'eNpCODE' },
        fileStamp: { sizeBytes: Buffer.byteLength(text), modifiedAtMs: 7.5 },
        notes: [
          'The export code of the page "[1.0] Spark" of mobalytics.gg as it was saved, last changed there 2026-12-22 17:00 UTC',
          "The page also shows 2 stages in the site's own planner: they can differ from this code and are not read",
        ],
      },
    });
  });

  it('gives the code of its field where the site sent the page without the build', async () => {
    const field = (value: string): string =>
      `<title data-rh="true">Spark - PoE 2 Build Guide</title><input class="a" id="poe2PobCode" readonly="" value="${value}" style="">`;
    const empty = JSON.stringify({ environmentState: { isSsr: true }, poe2State: {} });
    // The state of a page left inside the site is still that of the page it began on.
    for (const state of [empty, stateOf({ pobCode: 'eNpOTHER' })]) {
      expect(await read('C:\\b.html', field('eNpSHOWN') + htmlOf(state))).toMatchObject({
        value: {
          text: { kind: 'code', text: 'eNpSHOWN' },
          notes: [
            expect.stringMatching(
              /^The export code the page "Spark - PoE 2 Build Guide" of mobalytics\.gg showed/u,
            ),
          ],
        },
      });
    }
    const paste = field('https://pobb.in/kY4z_BV') + htmlOf(stateOf());
    expect(refusalText(await read('C:\\b.html', paste))).toContain('https://pobb.in/kY4z_BV');
  });

  it('without a code says what is there, and names the builds of its text as `link`', async () => {
    const bare = refusalText(await saved());
    expect(bare).toMatch(
      /^not-a-build: The page "\[1\.0\] Spark" of mobalytics\.gg holds no export code of Path of Building\. Its 2 stages stand in the site's own planner, which is not read\. Nothing was loaded\./u,
    );
    expect(bare).toContain('hint: nothing on this page can be loaded');

    const text = 'https://pobb.in/u/someone, https://pobb.in/kY4z_BV and https://pobb.in/kY4z_BV';
    for (const page of [{ text }, { pobCode: 'https://pobb.in/kY4z_BV' }]) {
      expect(refusalText(await saved(page))).toContain(
        'hint: the page names https://pobb.in/kY4z_BV: give the one you want as `link`',
      );
      expect(refusalText(await saved(page, ['link']))).not.toContain('`link`');
    }
  });

  it('that holds no document is no empty build', async () => {
    const gone = { error: 'NOT_FOUND', data: null };
    for (const page of [{ answer: gone }, { key: 'userGeneratedDocumentTypes' }]) {
      const text = refusalText(await saved(page));
      expect(text).toMatch(
        /^not-a-build: The saved page of mobalytics\.gg holds no build and shows no export code/u,
      );
      expect(text).toContain('wait until the build shows, save it');
    }
  });

  it('that is cut, or a page of another site, says so', async () => {
    const cut = htmlOf(stateOf()).slice(0, 200);
    expect(refusalText(await read('C:\\b.html', cut))).toContain('is cut or broken');
    const other = '<html><title>Just a moment...</title></html>';
    expect(refusalText(await read('C:\\b.html', other))).toMatch(
      /^not-a-build: This web page holds no build/u,
    );
  });

  it('is told from the JSON of a character', async () => {
    const inner = JSON.stringify({ userGeneratedDocumentBySlug: { data: { data: {} } } });
    for (const text of [stateOf(), inner]) {
      expect(await isPageState('C:\\b.json', reading(text))).toBe(true);
    }
    for (const text of ['{"character":{"name":"A"}}', '[]', 'null', '{']) {
      expect(await isPageState('C:\\b.json', reading(text)), text).toBe(false);
    }
  });
});

describe('a link to the site', () => {
  it('is refused with the two forms that work, another site is not', () => {
    for (const link of [
      'https://mobalytics.gg/poe-2/builds/a-b',
      ' HTTPS://www.Mobalytics.gg/poe-2/profile/x/builds/y?z=1',
      'mobalytics.gg/poe-2/builds/a-b',
    ]) {
      expect(JSON.stringify(closedSiteRefusal(link)), link).toMatch(
        /"needs-browser".*mobalytics\.gg answers no program.*give that as `code`\. .* saved \.html as `file`/u,
      );
    }
    for (const link of [
      'https://pobb.in/abc',
      'https://notmobalytics.gg/a',
      'https://mobalytics.gg.example/a',
      'https://example.com/mobalytics.gg/a',
    ]) {
      expect(closedSiteRefusal(link), link).toBeNull();
    }
  });
});
