# agent fixtures

The M3d copies (S34 R25, S35 R18's map), taken 09.12.2026 from the old PoB client's `tests/fixtures/apt-agent-*.json`, the
pricer's contracts as the old PoB client reads them. Names became placeholders (S1 R10, the plan's rule: accounts
`Account<N>#<4 digits>`, characters `Character<N>`), numbered in the names' alphabetical order so every sort a fixture
pins holds; every other value is kept unless the line says otherwise, the text laid out by the repo's prettier. The old PoB client copies these files back verbatim (S35 R18).

- `agent-price-item.json` from `apt-agent-price-item.json`: the build label became `Character2`; the two
  502 cases this program has no such answer for dropped with their `blocked` member (D-S34-5), one of
  `agent-trade-search.json` too.
- `agent-ninja-prices.json` from `apt-agent-ninja-prices.json`: the build label became `Character2`.
- `agent-ninja-prices-poe2.json` from `apt-agent-ninja-prices-poe2.json`: verbatim (no name in it).
- `agent-item-filters.json` from `apt-agent-item-filters.json`: the build label became `Character2`.
- `agent-item-filters-poe2.json` from `apt-agent-item-filters-poe2.json`: verbatim (no name in it).
- 09.12.2026, re-recorded in place (this folder keeps no fixture versions): `agent-item-filters.json` and
  `agent-item-filters-poe2.json` now hold Exile Workbench's own door's answers (D47: the filters our price pipeline
  searches with), written by a one-off writer that posted every `cases`, `emptyStats` and `errors` request to the real
  route over the recorded game data (PoE2 EE2 core, PoE1 APT core). Moved by the answers: PoE2 `rareWithUnmapped`
  (a veiled item, now 400) from `cases` to `errors`; both files' `badCategory` (no longer refused) from `errors` to
  `cases`. `poe2NotServed` (a host without the PoE2 half), `unauthorized`, `bodyTooLarge`, `league`, `unknownMember`
  and `poe2StoreDown` are kept as they were. The route test compares every recorded answer's text with the door's.
- 10.12.2026: PoE2 `rareWithUnmapped` back from `errors` to `cases`: the door leaves an unrevealed
  desecrated mod unmapped and reads the rest, so the item answers 200 again.
- 10.12.2026: PoE2 `uniqueBelt` re-recorded: the lines EE2 folds into a hidden pseudo total (+Life, +Str,
  +Dex) now map to their own stat's trade id, hidden with the total's reason, instead of `unmapped`.
- 11.12.2026: every `unmapped` entry of both item filters files gains the additive `reason` the door now
  answers (`unrevealed`, `unmapped-lines`, `no-trade-id`, `not-searched`, `read-limit`; TS-MOD-27, S34 R24 amended
  11.12.2026), each the real route's answer as the route test compares it: PoE2 `rareWithUnmapped` `unrevealed` and
  `unmapped-lines`; PoE1 `rareWithUnmapped` and `emptyStats` `unrevealed` (a PoE1 veiled line no stat holds, the PoE1
  read unchanged). The old PoB client refreshes its copies.
- `agent-character.json` from `apt-agent-character.json`: the account -> `Account1#0001` (`%23` form too), the
  characters -> `Character1`..`Character3`.
- `agent-character-poe2.json` from `apt-agent-character-poe2.json`: the account -> `Account1#0001`, the synthetic
  characters -> `Character1`, `Character2`; the comment shortened to what this program does.
- `agent-builds.json` from `apt-agent-builds.json`: the synthetic accounts `a#1`..`e#5` -> `Account1#0001`..`Account5#0005`
  (`%23` form too), the synthetic characters -> `Character1`..`Character5`. Their lower- and upper-case echoes inside
  `itemSetHash` and the fake PoB codes (`sparky-1`, `eNpOLDSPARKY`) are kept: synthetic tokens, no name member.
- 14.12.2026 (S43 Task 2): `agent-build-site.json` is written by hand, no site was asked: one answer, one whose link named the
  other game, and each refusal code of the build-site door.
- 14.12.2026 (S42): PoE2 `crossbowEveryKind` re-recorded: the door now writes `Corrupted` into its copy, so a
  corrupted item answers the filters the price check sends for it. Here the fractured line answers its `explicit.*` id,
  shown; the `fractured.*` row and the hidden `explicit.*` and `desecrated.*` rows are gone. The old PoB client refreshes its copy.
