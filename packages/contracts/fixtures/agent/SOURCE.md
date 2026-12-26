# agent fixtures

One `cases` and `errors` file per door for outside agents. The first copies (09.12.2026) are an older client's fixtures
`tests/fixtures/apt-agent-*.json`, laid out by prettier. Names became placeholders (accounts `Account<N>#<4 digits>`,
also in the `%23` form, characters `Character<N>`), numbered in the names' alphabetical order so every sort a fixture
pins holds. Every other value is kept unless the line says otherwise.

- `agent-price-item.json`, `agent-trade-search.json`: without the 502 cases this program has no such answer for.
- `agent-ninja-prices.json`, `agent-ninja-prices-poe2.json`: as copied.
- `agent-item-filters.json`, `agent-item-filters-poe2.json`: re-recorded from the real route over the recorded game data
  (PoE2: the EE2 core, PoE1: the APT core), and the route test compares every answer's text with the door's.
  `poe2NotServed` (a host without the PoE2 half), `unauthorized`, `bodyTooLarge`, `league`, `unknownMember` and
  `poe2StoreDown` are the copied ones. An `unmapped` entry's `reason` is one of `unrevealed`, `unmapped-lines`,
  `no-trade-id`, `not-searched`, `read-limit`.
- `agent-character.json`, `agent-character-poe2.json`: as copied.
- `agent-builds.json`: as copied. The lower- and upper-case echoes of the names inside `itemSetHash` and the fake PoB
  codes (`sparky-1`, `eNpOLDSPARKY`) are synthetic tokens, no name member.
- `agent-build-site.json`: written by hand, no site was asked: one answer, one whose link named the other game, and each
  refusal code of the build-site door.
