// @layer unit. The command line of the MCP server: what each flag gives, the defaults, and a wrong one refused by its name.
import { describe, expect, it } from 'vitest';
import { readFlags } from './flags.ts';

const HOME = 'C:\\Users\\u\\AppData\\Local';

describe('the command line', () => {
  it('without flags keeps its files in a folder of its own and lets the PC decide on engines', () => {
    expect(readFlags([], HOME)).toEqual({
      ok: true,
      value: {
        kind: 'serve',
        dataDir: 'C:\\Users\\u\\AppData\\Local\\path-of-building-mcp',
        buildsFolder: { poe1: '', poe2: '' },
        maxEngines: 'auto',
      },
    });
  });

  it('takes the data folder, the builds folder of each game and the most engines', () => {
    const argv = ['--data-dir', 'D:\\pob', '--builds-poe1', 'D:\\b1', '--builds-poe2=D:\\b2'];

    expect(readFlags([...argv, '--max-engines', '3'], undefined)).toEqual({
      ok: true,
      value: {
        kind: 'serve',
        dataDir: 'D:\\pob',
        buildsFolder: { poe1: 'D:\\b1', poe2: 'D:\\b2' },
        maxEngines: 3,
      },
    });
  });

  it.each(['help', 'version'])('--%s is answered in place of a start', (kind) => {
    expect(readFlags([`--${kind}`], HOME)).toEqual({ ok: true, value: { kind } });
  });

  it.each([
    { argv: ['--max-engines', '0'], why: /--max-engines/u },
    { argv: ['--max-engines', 'many'], why: /--max-engines/u },
    { argv: ['--builds-poe2', 'builds'], why: /--builds-poe2: an absolute path/u },
    { argv: ['--data-dir', 'here'], why: /--data-dir: an absolute path/u },
    { argv: ['--data-dir', ''], why: /--data-dir: an absolute path/u },
    { argv: ['--port', '1'], why: /--port/u },
    { argv: ['serve'], why: /serve/u },
  ])('refuses $argv', ({ argv, why }) => {
    const read = readFlags(argv, HOME);

    expect(read.ok ? '' : read.error).toMatch(why);
  });

  it('with no local folder of the user asks for a data folder', () => {
    const read = readFlags([], undefined);

    expect(read.ok ? '' : read.error).toMatch(/--data-dir/u);
  });
});
