# Path of Building MCP

An MCP server that lets an AI assistant answer questions about your **Path of Exile 1 or 2** build with numbers from Path of Building itself.

![A chat: a player gives a build and a ring; the assistant answers that the ring breaks cold resistance, shows five numbers before and after, and names the best anoint](media/chat.png)

The build is a made-up one and the chat is drawn, but the numbers are what `load`, `try` and `rank` answered for it.

- **Path of Building does the maths.** The server runs the real program without its window. A number is measured, not estimated.
- **Both games**, each with its own Path of Building.
- **It says what a number stands on:** the config, the enemy, the flasks, and what has no source on the character.
- **Your files are safe.** A change makes a new build beside the old one. A file of yours is replaced only when you say so, after a copy, and only a build inside the folders you name with `--builds-poe1` and `--builds-poe2`.
- **It sends nothing.** No port, no account, no request to any site.

## Install

There is no release yet: you build it. You need Windows, [Git](https://git-scm.com), [Node.js 24](https://nodejs.org) and [pnpm](https://pnpm.io). In PowerShell:

```powershell
git clone https://github.com/exile-workbench/path-of-building-mcp.git
cd path-of-building-mcp
git submodule update --init --depth 1
pnpm install --frozen-lockfile
pnpm --filter @exile-workbench/pob-mcp build
```

The submodules are Path of Building for both games: about 700 MB to download and 2.1 GB on disk.

## Connect your assistant

**Claude Code**, in the same folder:

```powershell
claude mcp add --scope user path-of-building -- node "$PWD\apps\pob-mcp\dist\path-of-building-mcp.mjs"
```

**Claude Desktop** and **Cursor** take the same lines in a file, with the path of your folder:

```json
{
  "mcpServers": {
    "path-of-building": {
      "command": "node",
      "args": ["C:\\path\\to\\path-of-building-mcp\\apps\\pob-mcp\\dist\\path-of-building-mcp.mjs"]
    }
  }
}
```

| Client         | File                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| Claude Desktop | `%APPDATA%\Claude\claude_desktop_config.json` (Settings, Developer, Edit Config); quit it and start it again |
| Cursor         | `%USERPROFILE%\.cursor\mcp.json`                                                                             |

Any other client that starts a server over standard input and output works the same way.

Then give the assistant a build: the path of a Path of Building `.xml` file, or an export code. "Load C:\builds\deadeye.xml. Why do I die?" is enough.

## Tools

| Tool               | What it is for                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `pob_load`         | Read a build from a file, an export code, its XML, or a character's JSON from GGG's API  |
| `pob_builds`       | List the builds that are held                                                            |
| `pob_show`         | What the character wears, runs and has allocated                                         |
| `pob_stats`        | Damage, pools, resistances, costs, or any single output of Path of Building              |
| `pob_why`          | Where one number comes from, or why it moved                                             |
| `pob_defence`      | The smallest hit that kills, and what holds the defence up                               |
| `pob_check-config` | Which config options, flasks and charms have no source on the character, and their worth |
| `pob_try`          | What one change would do: what breaks, what is lost, what is gained                      |
| `pob_rank`         | The best anoint, support, passive, rune or item of a list                                |
| `pob_plan`         | Where to put passive points, or the way to a keystone                                    |
| `pob_compare`      | Two builds side by side, and which piece of the other one is worth most                  |
| `pob_change`       | Keep a change as a new build                                                             |
| `pob_carry`        | Take config, main skill and flasks over from an earlier build                            |
| `pob_guide`        | Remember the guide a character follows                                                   |
| `pob_state`        | Remember how a character is played: each later import of it gets that state              |
| `pob_run`          | Read the rest of a long measurement                                                      |
| `pob_save`         | Write a build to a file that Path of Building opens                                      |
| `pob_export`       | Give its export code                                                                     |

## Settings

All are optional and go after the path of the server.

| Flag                     | What it sets                                                                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `--builds-poe1 <folder>` | The folder where your Path of Building 1 lists its builds; saved builds go into its subfolder `path-of-building-mcp`                      |
| `--builds-poe2 <folder>` | The same for Path of Building 2                                                                                                           |
| `--max-engines <1-16>`   | At most so many Path of Building processes at once; lower it if the PC is busy                                                            |
| `--data-dir <folder>`    | Where held builds, the log and, with no builds folder set, saved builds are kept: `%LOCALAPPDATA%\path-of-building-mcp` if you do not say |

## What needs Exile Workbench

[Exile Workbench](https://github.com/exile-workbench/exile-workbench) is the toolkit this server comes from. It has the same tools and six more, because
it can ask the trade site and the game's site:

- prices of an item or a whole build, a search for upgrades within a budget, a trade query of your own measured, and the best set
  of items (`upgrades`, `search`, `outfit`, `price`, `listing`);
- your characters by name (`characters`), and builds from a link.

Here a link or a character's name is refused with what to do instead: copy the export code, or import the character in Path of Building
and save it. Exile Workbench also has `ew-pob`, the same commands on a command line.

## Development

It is developed in [Exile Workbench](https://github.com/exile-workbench/exile-workbench), and this repository is published from there.
Issues are welcome here. A pull request too: the change is taken into the main repository and comes back with the next publication.

## Licence

MIT, see [`LICENSE`](LICENSE). Path of Building is the work of [Path of Building Community](https://github.com/PathOfBuildingCommunity), also under the
MIT licence. Every part with its licence is in [`THIRD_PARTY.md`](THIRD_PARTY.md).

This is a fan project. It is not affiliated with or endorsed by Grinding Gear Games or Path of Building Community.
