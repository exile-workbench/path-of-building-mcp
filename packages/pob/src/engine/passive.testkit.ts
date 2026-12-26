// A taken passive as the engine tells it: aPassive. Test code only.
import type { Passive } from './protocol.ts';

export const aPassive = (id: number, name: string, over: Partial<Passive> = {}): Passive => ({
  ...{ id, name, type: 'Notable', ascendancy: null, weaponSet: 0, lines: ['10% increased Damage'] },
  ...{ isQuestReward: false, choice: null },
  ...over,
});
