// The league notice (S16 R41, amendment of 09.12.2026): what the Hub, Configure and the price panel show for one game's
// league watch and its switch. In the contracts: the Hub and the panel (which takes only the kit's recipes) share it.

/** A game's name as every page spells it (review W6: one table for the Hub and the panel). */
export const GAME_LABEL = { poe1: 'PoE1', poe2: 'PoE2' } as const;

/** The members of `/status.leagues.<game>` the notice reads (`LeagueWatch` in the contracts). */
export type LeagueNoticeWatch = {
  readonly configured: string;
  readonly list: 'known' | 'unknown';
  readonly listed: boolean | null;
  readonly offered: string | null;
  readonly dismissed: boolean;
  readonly unknownSinceMs: number | null;
};

/** One switch as the page saw it. `failed` keeps the old league named: it stays configured. */
export type LeagueSwitchPhase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'switching'; readonly league: string }
  | { readonly kind: 'switched'; readonly league: string }
  | { readonly kind: 'failed'; readonly league: string; readonly reason: string }
  /** Review W7: the watch could not be read; a quiet line, no action. */
  | { readonly kind: 'unread'; readonly reason: string };

export type LeagueNoticeInput = {
  /** `PoE1` or `PoE2`. */
  readonly game: string;
  readonly watch: LeagueNoticeWatch;
  readonly phase: LeagueSwitchPhase;
  /**
   * Now, for the unknown-since time: HH:MM today, DD.MM.YYYY HH:MM on an earlier day (review W4); null where the page
   * holds no clock (the price panel): the date is always written.
   */
  readonly nowMs: number | null;
};

export type LeagueNotice = {
  /** `quiet` a fact, `info` an offer, `loud` a league that no longer works or a failed switch, `ok` a done switch. */
  readonly tone: 'quiet' | 'info' | 'loud' | 'ok';
  readonly text: string;
  /** The league `Switch` moves to, null with no Switch. */
  readonly switchTo: string | null;
  /** The Switch button's text: `Switch`, or `Switch to <league>` on a loud notice (review W4). */
  readonly switchText: string | null;
  /** The league `Dismiss` hides, null with no Dismiss. */
  readonly dismiss: string | null;
  readonly busy: boolean;
};

const pad = (n: number): string => String(n).padStart(2, '0');

/** The S14 HS10 form, by Date's local getters: HH:MM on `nowMs`'s day, else (or with no clock) DD.MM.YYYY HH:MM. */
export const sinceText = (ms: number, nowMs: number | null): string => {
  const d = new Date(ms);
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (nowMs !== null && d.toDateString() === new Date(nowMs).toDateString()) {
    return clock;
  }
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear())} ${clock}`;
};

/** The Switch button's text: `Switch to <league>` on a loud notice, where the league it moves to is not named yet. */
const switchTextOf = (
  tone: LeagueNotice['tone'],
  league: string | null | undefined,
): string | null => {
  if (league === undefined || league === null) {
    return null;
  }
  return tone === 'loud' ? `Switch to ${league}` : 'Switch';
};

/** R38's read-back (review W6): a switch is done only once the daemon names the league it was asked for. */
export const switchedPhaseOf = (league: string, configured: string | null): LeagueSwitchPhase =>
  configured === league
    ? { kind: 'switched', league }
    : { kind: 'failed', league, reason: 'the daemon still names the old league' };

const notice = (
  tone: LeagueNotice['tone'],
  text: string,
  actions: Partial<Pick<LeagueNotice, 'switchTo' | 'dismiss' | 'busy'>> = {},
): LeagueNotice => ({
  tone,
  text,
  switchTo: actions.switchTo ?? null,
  switchText: switchTextOf(tone, actions.switchTo),
  dismiss: actions.dismiss ?? null,
  busy: actions.busy ?? false,
});

const phaseNotice = (input: LeagueNoticeInput): LeagueNotice | null => {
  const { phase, game, watch } = input;
  switch (phase.kind) {
    case 'idle':
      return null;
    case 'unread':
      return notice('quiet', `Could not read the ${game} league: ${phase.reason}`);
    case 'switching':
      return notice('info', `Switching ${game} to ${phase.league}`, { busy: true });
    case 'switched':
      return notice('ok', `${game} switched to ${phase.league}`);
    case 'failed': {
      const old = watch.configured === '' ? 'no league' : watch.configured;
      // Review W4: with the list unknown a second Switch is refused 409 again: none is offered.
      return notice('loud', `Switch failed: ${phase.reason}. ${old} stays`, {
        switchTo: watch.list === 'unknown' ? null : phase.league,
      });
    }
  }
};

/** R41: the notice for one game, null when there is nothing to say. Never offers an action on an unknown list. */
export const leagueNoticeOf = (input: LeagueNoticeInput): LeagueNotice | null => {
  const shown = phaseNotice(input);
  if (shown !== null) {
    return shown;
  }
  const { game, watch } = input;
  if (watch.list === 'unknown') {
    const since =
      watch.unknownSinceMs === null ? '' : ` since ${sinceText(watch.unknownSinceMs, input.nowMs)}`;
    return notice('quiet', `${game} league list unknown${since}`);
  }
  if (watch.listed === false) {
    return notice('loud', `Your ${game} league ${watch.configured} is no longer listed`, {
      switchTo: watch.offered,
    });
  }
  if (watch.offered !== null && !watch.dismissed) {
    return notice('info', `New ${game} league: ${watch.offered}`, {
      switchTo: watch.offered,
      dismiss: watch.offered,
    });
  }
  return null;
};
