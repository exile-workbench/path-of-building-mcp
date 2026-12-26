// The lint block of the MCP server's entry (apps/pob-mcp), spread into index.js: it finds the user's folder for local data, and ends the process when a stop hangs.
import { localeCompare, propertiesWithout } from './restricted.js';

/** @returns {import('eslint').Linter.Config[]} */
export const pobMcpBlocks = () => [
  {
    files: ['apps/pob-mcp/src/main.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...propertiesWithout('process.env', 'process.exit'),
        localeCompare,
      ],
    },
  },
];
