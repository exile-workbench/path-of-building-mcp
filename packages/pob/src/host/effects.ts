// What a command does to the user's things, as the hints an MCP client shows before it runs a tool. A command that is not listed, as one of a plugin, gets none.
import type { ToolAnnotations } from '@modelcontextprotocol/server';

const READS: ToolAnnotations = { readOnlyHint: true } as const;
/** It holds something new beside what was there. */
const ADDS: ToolAnnotations = { readOnlyHint: false, destructiveHint: false } as const;
/** It can put a file in the place of another. */
const REPLACES: ToolAnnotations = { readOnlyHint: false, destructiveHint: true } as const;

// To read = no build and no file of the user is made or changed. What a measurement keeps for the next one does not count.
const EFFECTS: readonly { readonly of: readonly string[]; readonly hints: ToolAnnotations }[] = [
  {
    of: [
      ...['builds', 'stats', 'why', 'show', 'check-config', 'try', 'rank', 'plan', 'run'],
      ...['compare', 'defence'],
    ],
    hints: READS,
  },
  { of: ['load', 'change', 'carry', 'guide', 'state', 'export'], hints: ADDS },
  { of: ['save'], hints: REPLACES },
] as const;

/** `asksNoSite`: the host's commands reach nothing outside this PC. */
export const annotationsOf = (
  name: string,
  { asksNoSite }: { readonly asksNoSite: boolean },
): ToolAnnotations => ({
  ...EFFECTS.find(({ of }) => of.includes(name))?.hints,
  ...(asksNoSite ? { openWorldHint: false } : {}),
});
