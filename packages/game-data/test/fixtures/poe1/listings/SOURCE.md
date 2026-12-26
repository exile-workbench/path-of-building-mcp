# Source of the PoE1 listing rows (S28 R4a)

Captured on 30.11.2026 (about 17:00 to 17:40 UTC) by one run through the Exile Workbench daemon's `/trade/search` and
`/trade/fetch` routes (so through the bank), league `Covens`, the game closed: one search per class and rarity, one fetch of up
to 10 rows each, 676 distinct rows in 68 files. The classes `card`, `currency.fragment`, `currency.scarab`, `sentinel`,
`memoryline`, `split` and `flask` rare answered empty or were refused. The capture stays private; the rows below are cut out
of it, one per class of outcome.

A row's `item.extended.text` is base64 of the PLAIN copy (no `{ ... }` header in any of the 676), and its mod objects carry
the affix name, tier letter, level and roll ranges. No Ctrl+Alt+C copy of these items exists: the rebuilt headers are checked
against PoB1's tables (`data/poe1/mod-affixes.json`) and by the round trip, not against the game.

Rows marked 13.12.2026: cut out of 120 rows (ten each of 12 classes) taken the same way from the same league, trimmed at the capture to
the id, the price and the item, so no seller was in them; `original sha256` is of that trimmed row, and the account and stash tab
names are written by the scrub's form.

## Scrub

As `poe2/listings/SOURCE.md`: account names read `Seller<N>#<4 digits>`, `lastCharacterName` `Seller<N>Char`, `whisper`
`fixture whisper`, `whisper_token` and `hideout_token` `fixture-token`, the stash tab name `fixture stash` (the seller types it). No other member is changed. Each file is the scrubbed
row as `JSON.stringify` writes it with a final newline; `original sha256` is of the unscrubbed row written the same way
without it, `file sha256` of the committed file.

## Rows

| File | Captured as | Rebuilt text | original sha256 | file sha256 |
|---|---|---|---|---|
| rare-boots | `armour.boots-rare` row 0 | ok | `e324ecc960b5707f920e28f61e267e1774ab05a955d5b974c9c56e6043538091` | `3706493dc0a48a817b34cafb7a3ed9b4ae60bca0bb992b927475e14709ddf21e` |
| rare-hybrid | `armour.boots-rare` row 1 | ok | `530721b510342bbaf8c35b65e15565477b5f3a656aea6f2df8edb29e8bd06ea7` | `b22d01d21aa6250209074f71d1f7230c54753ef50b7329a5e54262597a96f5be` |
| fractured | `misc-fractured_item` row 0 | ok | `6afd4c9d2be93485bc987d3da7b0b3ddc8306b07790dd8296550b54593c40bee` | `23ae730d73ec6ae43848d94fc804e8bf4dc1f1cd52b012d01c8265a61ffb1124` |
| crafted | `misc-crafted` row 0 | ok | `0878f1ca3f8fa8ae5c1af8654dd7b49d48c931689d8af75fceb533e2988b5374` | `fb1f3fca97a0b608f3b6b794a9d51719ef65aaf2475b094b1b8737860a8e7715` |
| synthesised | `misc-synthesised_item` row 0 | ok | `edce4897e24c8708f21235f48ee70436ec56da7f8ef6f6df4bdeec2de0525618` | `beab633688e939a4f333ca18cd62f0488c1261abc0098afb1ae2ed9f454db77a` |
| eldritch | `misc-searing_item` row 0 | ok | `f02cdd29b32e27dfa82fc4b7ef76881723ce022370337fb36735aa854069a750` | `ce828d34795ac253924985ea056b813d20c207a5fbd7d50c0caabd538be85d5b` |
| veiled | `misc-veiled` row 0 | ok | `2b16cb90236470b2efed2d3743c7612c1340f50f2dbb5c6d47bfc6c076ce4f37` | `bf9d9b4e468f06e688eed2a9b896fa2e63e3c46723be3900a0278cd34749cda8` |
| shaper | `misc-shaper_item` row 0 | ok | `ab52d3936380cf9f9915f0d4a4484ef9c13a30c118fd5dc85c33bc3264234687` | `dac1d87b75dec425403d03962072a83af806ffc5b644559061261dfd1ed616fc` |
| mirrored | `misc-mirrored` row 2 | ok | `f2adf4080dbbc19704af18ac9511b0bf53aff0ae101fd3bf2c9b2cacca016ed5` | `7e50578308825b590f907554897747a84a42b7e7a6e5e4daf736a0354f7e79bc` |
| corrupted-rare | `misc-corrupted` row 0 | ok | `d2a98b73c1d6f380ee58086570be2ff3fc6572fe945627e7e19952266014e314` | `60caf14fecfa0e4ef36a1fad375604e562c9c4fa5138e8d30be53e1adabe8492` |
| cluster-jewel | `jewel.cluster-rare` row 0 | ok | `e08f060e55046c5936ec0935987dd66c77647959d2d23805f442bd581a35cccd` | `21fe595fb0f411cf16b1f66d5286cbbb70aad116c1b1188bafcbf28b9d64bac4` |
| abyss-jewel | `jewel.abyss-rare` row 0 | ok | `573244dc8b8a58d462107c1bfac24297b2d63eab56090ef2e0bbd0840a943e58` | `d38108537fbda564c18f4691eae706df5fbf9f2a8e824f2b042f6f6f7809d7bf` |
| unique-ring | `accessory.ring-unique` row 1 | ok | `c8e93873e4ec2f9524da4cf05ec785377f58cb79e8a5c48b53d01ef6dc27f218` | `fcb8200f0cc8e45be25c8df3f0f71df24be7eedea42d5719f121af7bd228bc87` |
| foulborn-unique | `armour.boots-unique` row 0 | ok | `3c80c1160c222f03a8a3abbe3127cfa057c72a3b9042a9aa7a2d01c8b47950fc` | `984e1dd3f967740554db0ec1129200d15b9bd9143a0024cdd8d258189749c22b` |
| unique-support-gem | `armour.gloves-unique` row 8 | ok | `a4f1f48ee5eb8717184218e3795be04d889d1ddb69aaada986dec2e66da1313d` | `47a9825bf5acfa81de129b6a53313071b6748680397a4060dca2a3575faf9100` |
| unique-flask | `flask-unique` row 0 | ok | `608f54c5a7421b24c970f38623a5f68528a6a5a5de6a288876c7415cec11a49e` | `703031be75cd56b626e67acf0bbe2ffe7e655536d86c18afb29be8bbf2ee46fc` |
| unidentified-rare | `misc-identified` row 0 | ok | `5f64d28fc66dd98715a10fa3e996e3e6914e10f7386b306f692a178dad03aabf` | `05fd9de91bd16c26fd135ace89416dcaaec8ed995f33e79cf5899ac5e624b12c` |
| gem | `gem-any` row 0 | ok | `0fa03409367fd4873c0d538fd4ffbdfa13bc6aaa66b7d31df43f3f3beb062486` | `277b26b3b27d723d01fd829b80edb10966e9db099c6f0b1ad1ddfabc144f76d9` |
| beast | `monster.beast-any` row 0 | ok | `45140bbaa236172f44d8b12e6e5a32220c1a4486dbd3af995e571d32aef4107b` | `4512d7c390278aa5465c3e2706cf6c673b0b923ccba8e5640aa377ab98f31b91` |
| map | `map-any` row 0 | ok | `eab52d3120278d3f3219881e21613b4ea65472469be78c2a08a5848a0a607702` | `a44e42404d75cd1a566c24ea27ee75a1c756244575ce9cbeb951833ea65888f1` |
| refused-summed | `accessory.amulet-rare` row 3 | a line summed from two mods | `e92401f346a37848896e73e05f4c51970dda3fcd2360449feb5f4d490fa34997` | `bc391613d59ef2fb00ab4a61d856c73132b80ef3f309a3311d1a9bbe4bc8f087` |
| hybrid-apart | `armour.chest-rare` row 1 | ok | `86eddec4aa4958410b9f4dd7829c361007ebba139dd268b180e9d9c97b4bfad4` | `a196b8cac4df8c51df31f0759ee7d9dff2a0a17014cb4afd94658c7fd343eda9` |
| corrupted-unique | `armour.helmet-unique` row 3 | ok | `dc1465a8743fe306e38b6de4c8eb165eb2e31e442194af277baa10fde2d50f1d` | `08e3e4ee12089bc72f9c882d7fb867d464a3800a32fb6e3cbc02f7db1b6d58cf` |
| refused-tier-zero | `misc-mirrored` row 0 | a tier that reads P0 | `d71720ab18b0180ff110520743190a784dc2893eeff92cf3b9d7f8a84d3465e4` | `3793160a22108d2b383c19b977318593e33729ec77d8e24b334afd19294d831f` |
| refused-out-of-range | `weapon.rod-rare` row 1 | a value outside its roll range | `156a1df401eaf1f3cc083d4314c9db2928a035e453c622bf5578d4489efef6db` | `78e8259b6115248915915ebcc02672bfb80a117ae6e8969ffe4654d5089013f6` |
| refused-two-numbers | `misc-elder_item` row 0 | a roll range that reads two numbers | `faae238ae13d75a343303fc9b4cbf647b48c8af28e4f27d6b3cebdc266c54fe5` | `98b63f97eed3386e3c4f50f340ab6ab9eb8558f751fe71a296048943354f73fe` |
| refused-no-mod | `weapon.twosword-unique` row 2 | a mod line the row gives no mod for | `d7ccc105081187cda2a7ec447b79dc49ffc78c2ee879afed63bfaeff7d718f0a` | `e6f5acb15f3cb285f5544eb03fc225d09a5fc60b221d4e9b30f3862faf89698d` |
| refused-heist | `logbook-any` row 0 | the row's implicit hashes and mod lines disagree | `2e5d24f9e22f2d0c8eda8883fe8af968213a4777dacf85a8a5780413fd35d4f9` | `813c49043c70d0c599a81de78baa600c8ed55c184605c093ec7daec63c3884f5` |
| refused-veiled-no-name | `misc-veiled` row 6 | a veiled mod with no name | `265075c02fc09e46bcc452c8945c89a7b5a94822d2604cc45d00121bedf48ac0` | `ff301170bc835863db5d134cc2d5a0057d528ec186264f2ef7e4e0ddf626db6d` |
| refused-affix-table | `weapon.twoaxe-rare` row 9 | affix "of Radiance": tier 3 is not its place on base Noble Axe | `16f094cb1b1c70d3eb95990776e4f02f205288c45eb160eae27b1a4fb4050479` | `1bd9ed6142ba90bdc715830eb6cd4104eebf18d82e3fa1e5519d76c61038dd3d` |
| hybrid-apart-weapon | `weapon.oneaxe-rare` of 13.12.2026, row 5 | ok | `2af086e5a9680991fb7bd9d8f1f7caae6ace5ff54c703b630e3d5da7b2a6ce5e` | `37ea5722ae34ffd99125ce03a118b651c4d26692c864e115f99f4eddbe035a44` |
| crafted-rank-zero | `accessory.belt-rare` of 13.12.2026, row 8 | ok | `e986614846b5237ba4b6abd2e8cda5956de8ad44118b2bf512f7047233ddce8f` | `eafe9a99d270c5cc5cb80b7a5f790f4d73ee436f23fe52b9101a4a18c0f3e3e3` |
| essence-tier-zero | `accessory.ring-rare` of 13.12.2026, row 8 | ok | `07de1ed5e95fc33fddb071ef3ae6d5eb384f171654244112d6749c5c9fd5eb69` | `af16b3f1bf7369f8b84bd043ae494bf920dda9c96ce138695413af5698190076` |
| supporting-gem | `weapon.wand-rare` of 13.12.2026, row 5 | ok | `8b514cc6b67e43ddddd73ac366064c8583ad2f39ae47a19245fff0488266e8a6` | `bc29953ff6d022b0586bc278a51ceaedc306e6292a43927ed5f166bd74431f09` |
| maelstrom-staff | `weapon.staff-rare` of 13.12.2026, row 6 | ok | `ff100b4fe5d55e4fd4ab63d11f9e93aa4ae0be4ef4e1b310e9856e839d84e26a` | `28b4643dd6d09d9f3f7f5dac2dfe8b39a7bf097d977baf964dbfb594ed3a2d1a` |
| corrupted-unique-supporting-gem | `armour.gloves-unique` of 13.12.2026, row 5 | ok | `676837216c338542a90ec3cecf190408c80d83315df9fc1f4f3cf2d0862770b4` | `2120c9b13b0f86bda7dc29cec7827e043c9d040fe21ca943d1103d22cf9fa15f` |
| refused-mark-unsaid | `armour.gloves-unique` of 13.12.2026, row 6 | a corrupted unique's line that may be marked Unscalable Value (neither the row nor PoB says) | `de7f27378ae1da096d559145ff9b907af0c24249ae409a3bca8f748e79e3033e` | `0722df0cfc101d0ed2827acde17dd7bbc8f5d804c0a614d1140508fcbeb8d739` |
| vestigial-unique | `armour.gloves-unique` of 13.12.2026, row 0 | ok | `811c0ab51e4dc80db217fe71fbc91ec04615be073c338430cc00454c978a1c6b` | `febb0a907bfbc546fb30432b3825be5318d488de6d9698d2903e02bba72b0226` |
| negative-roll | `accessory.amulet-unique` of 13.12.2026, row 2 | ok | `2c024fcc22b41a2bb2db9423bfbdb947f53fe9b708fdf3ce23201e528f5f11d6` | `8737da398197bf7dde8e868c8b942fd9e9c7842e47b2585d2d17f6435783197d` |
