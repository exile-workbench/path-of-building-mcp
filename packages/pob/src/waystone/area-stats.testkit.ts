// What EE2's data knows from waystones, for the tests that hold our lists against it. Test code only.
import { bundleReader } from '@exile-workbench/config/testing';
import { parseJsonText } from '@exile-workbench/contracts';
import { z } from 'zod';
import { wordingOf } from './lines.ts';

const StatSchema = z.object({
  matchers: z.array(z.object({ string: z.string() })),
  fromAreaMods: z.boolean().optional(),
});
// Stats that share a wording stand in one row, as `stats`.
const RowSchema = z.union([z.object({ stats: z.array(StatSchema) }), StatSchema]);

/** The wordings of each stat EE2 knows from waystones, as the table writes them. */
export const areaStats = (): readonly (readonly string[])[] => {
  const read = bundleReader(
    new URL('../../../../vendor/ee2/renderer/public/data/en/', import.meta.url),
  );
  return new TextDecoder()
    .decode(read('stats.ndjson'))
    .split('\n')
    .filter((row) => row.includes('"fromAreaMods"'))
    .flatMap((text) => {
      const json = parseJsonText(text);
      const row = RowSchema.parse(json.ok ? json.value : null);
      return 'stats' in row ? row.stats : [row];
    })
    .filter((stat) => stat.fromAreaMods === true)
    .map((stat) => stat.matchers.map(({ string }) => wordingOf(string)));
};
