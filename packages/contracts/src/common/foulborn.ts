// undecoratedName (S23 R14): a Foulborn unique is read and searched under its plain name
// (`old: service-dotnet/src/Ladder/FoulbornName.cs:3-21`: "searching the prefix answers `400 Unknown item name`").

/** `Foulborn` and one U+0020 or U+00A0 at the start. */
const FOULBORN_PREFIX = /^Foulborn[ \u00A0]/u;

/** The name without its `Foulborn ` decoration; any other name unchanged. */
export const undecoratedName = (name: string): string => name.replace(FOULBORN_PREFIX, '');
