# ninja-poe1 fixtures

| File                  | Source                                                                                                                                                    | sha256                                                             | Read       | Stripped             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------- | -------------------- |
| `dense-overview.json` | old pricer `service-dotnet/tests/fixtures/ninja/dense-economy.json` at `577812da` (13.09.2026), its own trimmed record of poe.ninja's PoE1 dense overview | `2ebc48d40d9c37d86771ffe4eee82013c981dde076e4e4aa8749599bc03ef89f` | 29.11.2026 | nothing: a byte copy |

The old record is pretty-printed; poe.ninja serves the body compact, the form APT's splitter reads
(`apt: renderer/src/web/background/Prices.ts:163-225`). A test that splits the body serialises this
file compact first. Refreshed later from one pre-registered live read (spec "Live checks owed").
