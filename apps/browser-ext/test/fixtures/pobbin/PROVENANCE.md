# The four recorded pobb.in builds (S33 Task 1, R5)

provenance: copied on 09.12.2026 from the old extension's recorded fixtures, see apps/browser-ext/test/fixtures/golden/CAPTURE.md

The source: `pts:` = the checkout of the old extension, which is not public. No request to pobb.in or any other site was made. The golden files in
`../golden/` were captured from these four files.

Each file has two lines: line 1 is the Path of Building share code (URL-safe base64, zlib), line 2 is a provenance
line, because the extension's fixture rule (`packages/config/fitness/browser-ext.ts`, S32 R18) wants a source and a
date in every fixture file. A reader takes line 1 only.

| File             | Source                                            | sha256 of the source = of line 1                                   | sha256 of line 1 when changed                                      | Line 1 changed                               |
| ---------------- | ------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ | -------------------------------------------- |
| `build1.pob.txt` | `pts: test/fixtures/build.pob.txt` (46924 bytes)  | `f127f78a8b14e17a38e6bfb7f2dced37269215a1cee18e8fbaf4ebacbdbd29b4` | `ab755fe769d1f9b5a6fdd58409d7b6b43e8cd7e708ba6ce43f092b7301953e3a` | an account name replaced, re-encoded (below) |
| `build2.pob.txt` | `pts: test/fixtures/build2.pob.txt` (83900 bytes) | `34c2ce5e3fae2634e8a8b14229f8b324b6c390703f6ebe8cfc84f7efd61dbb08` | -                                                                  | nothing: a byte copy                         |
| `build3.pob.txt` | `pts: test/fixtures/build3.pob.txt` (50120 bytes) | `4b7ca140394b893b81dd706c4c6383f02a4b16f4c8b15c03c5960b6dcf5bac86` | -                                                                  | nothing: a byte copy                         |
| `build4.pob.txt` | `pts: test/fixtures/build4.pob.txt` (11248 bytes) | `90ce8a445286ac5b27820d8515e71e3f2f30e6c982c21c1003f8cf38fdc0d836` | -                                                                  | nothing: a byte copy                         |

## The replacement in `build1.pob.txt`

The build's `<Notes>` named its author's trade account twice. In the decoded XML, two strings were replaced and the XML
was deflated again (zlib level 9, the same URL-safe padded alphabet), so line 1 of `build1.pob.txt` is no longer a byte
copy:

| Was (in `<Notes>`)                                                    | Now                   |
| --------------------------------------------------------------------- | --------------------- |
| the account name in `.../account/view-profile/<account>/item-filters` | `AccountName-0000`    |
| the author's site name after `Website --->`                           | `author-site.example` |

Nothing outside `<Notes>` changed; the golden output captured from the original and from the copy is byte-identical
(`../golden/CAPTURE.md`). Kept as they are: the `<Import>` element's `lastAccountHash` / `lastCharacterHash` (40-hex
PoB import hashes, not names) in builds 1-4, the `importLink` pobb.in ids of builds 1 and 2, and the public guide,
video and wiki links in the notes. No build carries a character name.

## The pobb.in build page (S33 Task 9, R1, AC1, A-S33-1)

provenance: recorded on the tenth of December 2026 from `https://pobb.in/7vZ0sp0OUsV-` (A-S33-1), one navigation, read
with `evaluate_script` in the separate automation Chrome (not the user's profile); nothing was clicked, typed or
saved on the site, and `/raw` was not fetched.

| File             | Source                                                                                   | What it holds                                                                                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page-poe1.html` | RECORDED 10.12.2026, `https://pobb.in/7vZ0sp0OUsV-` (the same build as `build1.pob.txt`) | the page's four loadout `<select>`s with their wrappers, the gear `div.inventory` (14 `img.item.<slot class>`), the gem column `div.columns-2xs` (13 `[data-gem-id]` rows and their label rows), inside the recorded wrapper chain |

What was trimmed and replaced:

- kept: each `<select>` with its direct wrapper (the "Loadout" `<h2>` included), the `div.inventory` and the
  `div.columns-2xs` as the page rendered them, with their `data-hk` attributes; the wrapper `<div>`s between them carry
  the class chains read from the page (`main`, `div.flex.flex-wrap.gap-x-10.gap-y-16`, `div.flex-auto.w-60`,
  `div.flex-auto.w-full.lg:w-auto`, `div.basis-full`), with their other children dropped;
- removed: every script, style, the header, the page title (it names the class and level only), the share-code
  `<textarea>`, the notes `<pre>`, the tree preview, the footer; the inline `onchange` of the selects and `onerror`
  of the item images (inline script);
- replaced: each item image's `src` (`https://assets.pobb.in/1/<base>.webp`) by the 1x1 GIF data URL the page itself
  uses as its fallback;
- names: the page shows no character, account or author name in the kept nodes (item `alt` texts are base types,
  gem rows gem names, label rows the build's own skill-group labels), so nothing was replaced.

Read live on 13.12.2026 in Playwright's headless Chromium (`https://pobb.in/c0XitC5Xuc5O`, `/h-si3kweTn_N`,
`/p57_dInKO_bI`, one navigation and one `/raw` each, nothing kept as a fixture): tree jewels are `img.item.socket` after
the gear in the same `div.inventory`, and each of their 11, 12 and 7 sockets opened the search of the jewel its `alt`
names.

What the recording shows (and the old selectors' fit):

- equipped items: `img.item.<slot class>` confirmed for `weapon1`, `helmet`, `body_armour`, `gloves`, `boots`,
  `amulet`, `ring1`, `ring2`, `belt`, `flask1`..`flask5` (flasks inside `div.flasks`); this build's set holds a
  two-handed weapon, so `weapon2`, swap weapons and abyss sockets were not on the page; no identity attribute but
  `data-hk` (a render key);
- tree jewels: NONE on the page. The selected loadout ("Lvl 01-30") holds no jewel, and switching it would be a click;
  `img.item.socket` and the socket order stay unconfirmed, and the tests add three sockets in the old shape by hand;
- gems: every rendered gem row is a `div[data-gem-id]` (with `data-gem-level`, `data-gem-quality`, classes `truncate`,
  a colour class, `gem-middle` / `gem-last` for supports) inside one `div.columns-2xs`, 13 rows, one wrapper on the
  page; label rows (`div.truncate[title]`) sit between the groups. No tooltip copy was in the DOM at rest (it appears on
  hover only): the tests add one by hand;
- selects: four, in DOM order "Select loadout", "Select gear set", "Select skill set", "Select tree" as their
  `aria-label`; none has a `name` or an `id`. Their option texts are the set titles with PoB colour codes gone (the
  colour went into a class) and inner spaces kept ("Lvl 41-60 {3}"), equal to the titles of `build1.pob.txt`;
- the path is `/7vZ0sp0OUsV-`; the page carries the build's share code in a read-only `<textarea>` (46924 characters,
  the size of `build1.pob.txt`'s source) and a `pob://pobbin/<id>` link; neither is kept.
