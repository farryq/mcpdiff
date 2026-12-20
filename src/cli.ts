import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { diffTools, extractTools, formatHtml, formatMarkdown, formatSarif, formatText } from "./diff.js";

const VERSION = "0.2.0";

function printHelp(): void {
  console.log(`mcpdiff v${VERSION} — MCP tools/list snapshot diff & breaking-change detector

Usage:
  mcpdiff <before.json> <after.json> [options]

Options:
  --format <fmt>     Output format: text | json | markdown | html | sarif (default: text)
  --markdown         Shortcut for --format markdown
  --html             Shortcut for --format html
  --out <file>       Write output to file instead of stdout
  --ci               Exit 1 if breaking changes (or rug-pull alerts) are found
  --fail-on-desc     Exit 1 if any tool/parameter description changed
  -h, --help         Show this help message
  -v, --version      Show version

Accepted JSON formats:
  • { "tools": [...] }
  • { "jsonrpc": "2.0", "result": { "tools": [...] } }
  • [ ... ]
`);
}

function main(): void {
  const args = process.argv.slice(2);
  let format: "text" | "json" | "markdown" | "html" | "sarif" = "text";
  let outFile: string | undefined;
  let ci = false;
  let failOnDesc = false;
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") {
      printHelp();
      return;
    }
    if (a === "-v" || a === "--version") {
      console.log(VERSION);
      return;
    }
    if (a === "--ci") {
      ci = true;
      continue;
    }
    if (a === "--fail-on-desc") {
      failOnDesc = true;
      continue;
    }
    if (a === "--markdown") {
      format = "markdown";
      continue;
    }
    if (a === "--html") {
      format = "html";
      continue;
    }
    if (a === "--out") {
      outFile = args[++i];
      if (!outFile) {
        console.error("Error: --out requires a file path.");
        process.exit(2);
      }
      continue;
    }
    if (a === "--format") {
      const next = args[++i];
      if (next !== "text" && next !== "json" && next !== "markdown" && next !== "html" && next !== "sarif") {
        console.error(`Error: invalid --format "${next}". Use text, json, markdown, html, or sarif.`);
        process.exit(2);
      }
      format = next;
      continue;
    }
    if (a.startsWith("-")) {
      console.error(`Error: unknown option "${a}". Use --help for usage.`);
      process.exit(2);
    }
    positional.push(a);
  }

  if (positional.length !== 2) {
    console.error("Error: expected exactly two snapshot files: mcpdiff <before.json> <after.json>");
    process.exit(2);
  }

  const [beforeArg, afterArg] = positional;
  let beforeRaw: unknown;
  let afterRaw: unknown;

  try {
    beforeRaw = JSON.parse(readFileSync(resolve(beforeArg), "utf8"));
  } catch (err) {
    console.error(`Error reading "${beforeArg}": ${(err as Error).message}`);
    process.exit(2);
  }

  try {
    afterRaw = JSON.parse(readFileSync(resolve(afterArg), "utf8"));
  } catch (err) {
    console.error(`Error reading "${afterArg}": ${(err as Error).message}`);
    process.exit(2);
  }

  let beforeTools;
  let afterTools;
  try {
    beforeTools = extractTools(beforeRaw);
    afterTools = extractTools(afterRaw);
  } catch (err) {
    console.error(`Error parsing tool list: ${(err as Error).message}`);
    process.exit(2);
  }

  const report = diffTools(beforeTools, afterTools, beforeArg, afterArg);

  let output = "";
  if (format === "json") {
    output = JSON.stringify(report, null, 2);
  } else if (format === "markdown") {
    output = formatMarkdown(report);
  } else if (format === "html") {
    output = formatHtml(report);
  } else if (format === "sarif") {
    output = JSON.stringify(formatSarif(report, VERSION), null, 2);
  } else {
    output = formatText(report);
  }

  if (outFile) {
    writeFileSync(resolve(outFile), output + "\n", "utf8");
  } else {
    console.log(output);
  }

  const descChanged = report.changes.some(
    (c) =>
      c.code === "DESCRIPTION_CHANGED" ||
      c.code === "PARAM_DESCRIPTION_CHANGED" ||
      c.code === "DESCRIPTION_RUG_PULL"
  );

  if ((ci && report.summary.breaking > 0) || (failOnDesc && descChanged)) {
    process.exit(1);
  }
}

main();
