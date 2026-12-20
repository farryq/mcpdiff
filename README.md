# @farryq/mcpdiff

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

## License

MIT © farryq
