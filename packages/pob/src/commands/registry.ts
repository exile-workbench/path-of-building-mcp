// The one command list: the command line and the MCP tools are both made of it; plugins add theirs at start.
import type { PobCommand } from '@exile-workbench/contracts/pob';
import type { CommandAnswer } from '../answers/answer.ts';
import { buildsCommand } from './builds.ts';
import { carryCommand } from './carry.ts';
import { changeCommand } from './change.ts';
import { charactersCommand } from './characters.ts';
import { checkConfigCommand } from './check-config.ts';
import type { Command } from './command.ts';
import { compareCommand } from './compare.ts';
import { defenceCommand } from './defence.ts';
import { exportCommand } from './export.ts';
import { guideCommand } from './guide.ts';
import { listingCommand } from './listing.ts';
import { loadCommand } from './load.ts';
import { outfitCommand } from './outfit.ts';
import { planCommand } from './plan.ts';
import { priceCommand } from './price.ts';
import { showCommand } from './show.ts';
import { stateCommand } from './state.ts';
import { rankCommand } from './rank.ts';
import { runCommand } from './read-run.ts';
import { saveCommand } from './save.ts';
import { searchCommand } from './search.ts';
import { statsCommand } from './stats.ts';
import { tryCommand } from './try.ts';
import { upgradesCommand } from './upgrades.ts';
import { whyCommand } from './why.ts';

export const COMMANDS: readonly Command[] = [
  loadCommand,
  buildsCommand,
  statsCommand,
  whyCommand,
  showCommand,
  checkConfigCommand,
  tryCommand,
  rankCommand,
  planCommand,
  upgradesCommand,
  searchCommand,
  outfitCommand,
  listingCommand,
  priceCommand,
  runCommand,
  changeCommand,
  compareCommand,
  defenceCommand,
  carryCommand,
  guideCommand,
  stateCommand,
  charactersCommand,
  saveCommand,
  exportCommand,
] as const;

/** The names, purposes and argument schemas: no PoB and no build is needed to list them. */
export const POB_COMMANDS: readonly PobCommand[] = [
  loadCommand.listed,
  buildsCommand.listed,
  statsCommand.listed,
  whyCommand.listed,
  showCommand.listed,
  checkConfigCommand.listed,
  tryCommand.listed,
  rankCommand.listed,
  planCommand.listed,
  upgradesCommand.listed,
  searchCommand.listed,
  outfitCommand.listed,
  listingCommand.listed,
  priceCommand.listed,
  runCommand.listed,
  changeCommand.listed,
  compareCommand.listed,
  defenceCommand.listed,
  carryCommand.listed,
  guideCommand.listed,
  stateCommand.listed,
  charactersCommand.listed,
  saveCommand.listed,
  exportCommand.listed,
] as const;

/** A command added at start, a plugin's `<plugin>.<name>`: its listing and its run. */
export type AddedCommand = {
  readonly listed: PobCommand;
  readonly run: (args: unknown, signal: AbortSignal) => Promise<CommandAnswer>;
};

/** The built-in commands, then the ones added at start; both faces list it. */
export type CommandRegistry = {
  readonly listed: () => readonly PobCommand[];
  readonly added: (name: string) => AddedCommand | undefined;
  /** The rule it refuses with, or null once added. */
  readonly add: (command: AddedCommand) => string | null;
};

export const createCommandRegistry = (): CommandRegistry => {
  const added = new Map<string, AddedCommand>();
  return {
    listed: () => [...POB_COMMANDS, ...[...added.values()].map((c) => c.listed)],
    added: (name) => added.get(name),
    add: (command) => {
      const { name } = command.listed;
      if (added.has(name) || POB_COMMANDS.some((c) => c.name === name)) {
        return 'name clash';
      }
      added.set(name, command);
      return null;
    },
  };
};
