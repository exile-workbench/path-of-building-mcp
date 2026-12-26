# The recorded PoE2 pobb.in build (S33 Task 15, R12, AC11, D1)

provenance: recorded on 10.12.2026 in the separate automation Chrome (not the user's profile), read
with `evaluate_script` only; nothing was clicked, typed, posted or saved on the site, no login.

Requests made (each once): `https://pobb.in/v5UTJqS57JbX` (one navigation; the page title ends "[PoE 2]", so the
other two candidates were not opened) and `https://pobb.in/v5UTJqS57JbX/raw` (one navigation, `text/plain`, 9792
characters: the same read the extension's worker makes).

| File                 | Source                                                  | What it holds                                                                                                                                                                                                                     |
| -------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page-poe2.html`     | RECORDED 10.12.2026, `https://pobb.in/v5UTJqS57JbX`     | the "Open" link (`pob2://pobbin/<id>`) with its two wrappers, the one `<select>` ("Select gear set", inside a `div.hidden`), the gear `div.inventory` (17 `img.item`), the gem column `div.columns-2xs` (13 `[data-gem-id]` rows) |
| `build-poe2.pob.txt` | RECORDED 10.12.2026, `https://pobb.in/v5UTJqS57JbX/raw` | line 1: the answer byte for byte (9792 characters, sha256 `2333aacce6caf0e0f61442302f3ae5c548a8a68abd7faddeec91e6bd71b96017`); line 2: a provenance line (the fixture rule, S32 R18)                                              |

What was trimmed and replaced:

- kept: the nodes named above as the page rendered them, with their `data-hk` attributes, inside the recorded wrapper
  chain (`main`, `div[data-hk=7.0]`, `div.flex.flex-wrap.gap-x-10.gap-y-16`, `div.flex-auto.w-60`,
  `div.flex.flex-col.justify-center.mt-5.sm:px-3`, `div.flex-auto.w-full.lg:w-auto`), their other children dropped;
- removed: every script and style, the header, the title, the meta tags, the share-code `<textarea>`, the stats
  sidebar, the tree preview, the footer, the inline `onerror` of the item images and the `style` of the select;
- replaced: each item image's `src` (`https://assets.pobb.in/2/<name>.webp`) by the 1x1 GIF data URL the page itself
  uses as its fallback;
- names: neither the page's kept nodes nor the build hold a character, account or author name (the build's `<Notes>`
  is empty and its `<Import>` carries no account), so nothing was replaced and line 1 is a byte copy.

What the recording shows (read with `evaluate_script` before trimming):

- the game: the "Open" link is `pob2://pobbin/v5UTJqS57JbX` (PoE1: `pob://pobbin/<id>`, recorded for
  `../page-poe1.html`), the title and `og:title` end "[PoE 2]", item and `og:image` URLs sit under
  `https://assets.pobb.in/2/` (PoE1: `/1/`); the build XML's root is `PathOfBuilding2` with `targetVersion="0_1"`.
  No `data-*` attribute or `<html>`/`<body>` attribute names the game;
- selects: one, `aria-label` "Select gear set", one option "Default", inside a `div.hidden` (pobb.in hides a select
  with one choice); no loadout, skill-set or tree select (the build has one of each);
- items: `img.item.<slot class>` for `weapon1`, `helmet`, `body_armour`, `gloves`, `boots`, `amulet`, `ring1`, `ring2`,
  `belt` (the PoE1 classes); this build has no off-hand, no flask and no charm, so no `weapon2`, flask or charm class
  was on the page;
- jewel sockets: 8 `img.item.socket` in the same `div.inventory`, alts in pobb.in's order: the three unique Diamonds
  (Megalomaniac, Prism of Belief, The Adorned), then five Sapphires;
- gems: 13 `div[data-gem-id]` rows with `data-gem-level` and `data-gem-quality` in one `.columns-2xs`; PoE2 gem ids
  use both `Metadata/Items/Gems/...` and `Metadata/Items/Gem/...` (support gems `.../SupportGem...`); a group whose
  skill comes from an item carries `data-slot="Weapon 1"` on its icon cell;
- the path is `/v5UTJqS57JbX`.

Read live on 13.12.2026 in Playwright's headless Chromium (`https://pobb.in/VTSS2Ln9VcSk` and
`https://pobb.in/34JANr-RG9d7`, one navigation and one `/raw` each, nothing kept as a fixture), for what the recorded
build lacks:

- flasks and charms share five classes: `flask1` is PoB2's "Flask 1", `flask2`, `flask3`, `flask4` its "Charm 1",
  "Charm 2", "Charm 3", `flask5` its "Flask 2" (alts "Ultimate Life Flask", "Nascent Hope", "Beira's Anguish",
  "Valako's Roar", "Ultimate Mana Flask" against the same build's XML slots); a build with one charm renders `flask1`,
  `flask2`, `flask5`;
- `weapon2` is the off hand ("Two-Point Quiver"); a build with two skill sets shows "Select skill set" beside "Select
  gear set".
