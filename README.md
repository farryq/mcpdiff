# @farryq/mcpdiff

[![npm version](https://img.shields.io/npm/v/@farryq/mcpdiff.svg)](https://www.npmjs.com/package/@farryq/mcpdiff)
[![CI](https://github.com/farryq/mcpdiff/actions/workflows/ci.yml/badge.svg)](https://github.com/farryq/mcpdiff/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Zero-dependency MCP `tools/list` snapshot diff & breaking-change detector for CI/CD.

Detects:
- **Breaking contract changes**: removed tools, removed parameters, newly required parameters, optional-to-required changes, type changes, narrowed enums
- **Silent rug-pull alerts**: suspicious instruction injections or credential exfiltration phrases added to tool/parameter descriptions (`DESCRIPTION_RUG_PULL`)
- **Non-breaking changes**: added tools, optional parameters, widened enums, benign description updates

## Install / Run

```bash
npx @farryq/mcpdiff before.json after.json
npx @farryq/mcpdiff before.json after.json --ci --format markdown
npx @farryq/mcpdiff before.json after.json --html --out mcpdiff.html
npx @farryq/mcpdiff before.json after.json --format sarif --out mcpdiff.sarif
```

Accepted JSON formats:
- `{ "tools": [...] }` (MCP tool manifest, e.g. from `@farryq/mcpgen` or `@farryq/toolmock`)
- `{ "jsonrpc": "2.0", "result": { "tools": [...] } }` (raw JSON-RPC `tools/list` response)
- `[ ... ]` (bare array of tool objects)

## GitHub Actions

```yaml
- uses: farryq/mcpdiff@v0.1.0
  with:
    before: snapshots/tools.baseline.json
    after: snapshots/tools.json
    fail-on-breaking: "true"
    fail-on-description: "false"
    sarif-file: mcpdiff.sarif
```

## Related Tools

- [`@farryq/toolmock`](https://github.com/farryq/toolmock) — Local mock MCP stdio server runner
- [`@farryq/toolbudget`](https://github.com/farryq/toolbudget) — MCP tool-count & schema token budget gate
- [`@farryq/mcpsync`](https://github.com/farryq/mcpsync) — Cross-client MCP config converter & sync CLI

## License

MIT © farryq
