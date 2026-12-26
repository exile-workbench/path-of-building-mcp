# Third-party parts

What the server runs on or holds after a build, beside its own code, which is MIT ([`LICENSE`](LICENSE)). This repository holds no copy of
any of them: the submodules and the package manager bring each one with its own licence file.

## Path of Building

| Part                                                                                          | Licence                                                                                                            |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| [Path of Building](https://github.com/PathOfBuildingCommunity/PathOfBuilding) (`vendor/pob1`) | MIT, Copyright (c) 2016 David Gowor. The libraries it ships are named in its `LICENSE.md`                          |
| [Path of Building PoE2](https://github.com/exile-workbench/PathOfBuilding-PoE2) (`vendor/pob2`) | our fork of [the project](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2): the same licence and file |

The item, passive and modifier data in both is by Grinding Gear Games and is not covered by the MIT licence.

## npm packages

| Package                                                                                                                                                                                         | Licence                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| [`@modelcontextprotocol/server`](https://www.npmjs.com/package/@modelcontextprotocol/server), [`@modelcontextprotocol/core`](https://www.npmjs.com/package/@modelcontextprotocol/core)          | Apache-2.0, Copyright (c) 2024-2025 Model Context Protocol       |
| [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api)                                                                                                                        | Apache-2.0                                                       |
| [`koffi`](https://www.npmjs.com/package/koffi) with its Windows library `@koromix/koffi-win32-x64`                                                                                                                         | MIT, Copyright (C) 2026 Niels Martignène                         |
| [`pino`](https://www.npmjs.com/package/pino) and what it brings: `@pinojs/redact`, `atomic-sleep`, `on-exit-leak-free`, `pino-abstract-transport`, `pino-std-serializers`, `process-warning`, `quick-format-unescaped`, `real-require`, `safe-stable-stringify`, `sonic-boom`, `thread-stream` | MIT                                                              |
| [`split2`](https://www.npmjs.com/package/split2), by `pino` too                                                                                                                                 | ISC, Copyright (c) 2014-2018 Matteo Collina                      |
| [`fast-xml-parser`](https://www.npmjs.com/package/fast-xml-parser) and what it brings: `@nodable/entities`, `anynum`, `fast-xml-builder`, `is-unsafe`, `path-expression-matcher`, `strnum`, `xml-naming` | MIT, Copyright (c) 2017 Amit Kumar Gupta, 2026 Natural Intelligence |
| [`zod`](https://www.npmjs.com/package/zod)                                                                                                                                                      | MIT, Copyright (c) 2025 Colin McDonnell                          |
