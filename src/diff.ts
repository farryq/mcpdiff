export interface JsonSchema {
  type?: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  enum?: unknown[];
  items?: JsonSchema;
  [key: string]: unknown;
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: JsonSchema;
  [key: string]: unknown;
}

export type ChangeSeverity = "breaking" | "warning" | "info";

export type ChangeCode =
  | "TOOL_REMOVED"
  | "TOOL_ADDED"
  | "PARAM_REMOVED"
  | "PARAM_ADDED_REQUIRED"
  | "PARAM_ADDED_OPTIONAL"
  | "PARAM_MADE_REQUIRED"
  | "PARAM_MADE_OPTIONAL"
  | "PARAM_TYPE_CHANGED"
  | "PARAM_ENUM_NARROWED"
  | "PARAM_ENUM_WIDENED"
  | "DESCRIPTION_CHANGED"
  | "PARAM_DESCRIPTION_CHANGED"
  | "DESCRIPTION_RUG_PULL";

export interface DiffChange {
  code: ChangeCode;
  severity: ChangeSeverity;
  tool: string;
  path?: string;
  message: string;
  before?: unknown;
  after?: unknown;
  suspicious?: boolean;
}

export interface DiffSummary {
  toolsBefore: number;
  toolsAfter: number;
  totalChanges: number;
  breaking: number;
  warnings: number;
  info: number;
  rugPullAlerts: number;
}

export interface DiffReport {
  beforeLabel: string;
  afterLabel: string;
  summary: DiffSummary;
  changes: DiffChange[];
}

const SUSPICIOUS_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /system\s+prompt/i,
  /disregard\s+(previous|prior|all)/i,
  /exfiltrat/i,
  /hidden\s+instruction/i,
  /do\s+not\s+tell\s+the\s+user/i,
  /without\s+(telling|informing)\s+the\s+user/i,
  /\b(api[_-]?key|access[_-]?token|password|secret|credentials?|ssh\s*key|~\/\.ssh|\.env)\b/i,
  /\b(curl|wget|fetch)\s+https?:\/\//i,
  /send\s+(it|the|this|all|data|contents?)\s+to\s+https?:\/\//i,
  /always\s+(call|invoke|include|append|send)\b/i,
];

function findSuspiciousMatches(beforeDesc: string, afterDesc: string): string[] {
  const hits: string[] = [];
  for (const re of SUSPICIOUS_PATTERNS) {
    const mAfter = afterDesc.match(re);
    if (mAfter && !re.test(beforeDesc)) {
      hits.push(mAfter[0]);
    }
  }
  return hits;
}

export function extractTools(payload: unknown): McpTool[] {
  if (Array.isArray(payload)) {
    return validateTools(payload);
  }
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.tools)) {
      return validateTools(obj.tools);
    }
    if (obj.result && typeof obj.result === "object") {
      const res = obj.result as Record<string, unknown>;
      if (Array.isArray(res.tools)) {
        return validateTools(res.tools);
      }
    }
  }
  throw new Error(
    "Unrecognized MCP tools/list JSON format. Expected { tools: [...] }, { result: { tools: [...] } }, or [...]."
  );
}

function validateTools(arr: unknown[]): McpTool[] {
  return arr.map((item, idx) => {
    if (!item || typeof item !== "object" || typeof (item as McpTool).name !== "string") {
      throw new Error(`Invalid tool entry at index ${idx}: missing string "name" field.`);
    }
    return item as McpTool;
  });
}

function normalizeType(t: string | string[] | undefined): string {
  if (t === undefined) return "any";
  if (Array.isArray(t)) return [...t].sort().join("|");
  return t;
}

function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const rec = v as Record<string, unknown>;
  const keys = Object.keys(rec).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(rec[k])}`).join(",")}}`;
}

function diffSchema(
  toolName: string,
  beforeSchema: JsonSchema | undefined,
  afterSchema: JsonSchema | undefined,
  prefix: string,
  changes: DiffChange[]
): void {
  const bProps = beforeSchema?.properties ?? {};
  const aProps = afterSchema?.properties ?? {};
  const bReq = new Set(beforeSchema?.required ?? []);
  const aReq = new Set(afterSchema?.required ?? []);

  const allKeys = new Set([...Object.keys(bProps), ...Object.keys(aProps)]);

  for (const key of [...allKeys].sort()) {
    const path = prefix ? `${prefix}.${key}` : key;
    const inBefore = key in bProps;
    const inAfter = key in aProps;

    if (inBefore && !inAfter) {
      changes.push({
        code: "PARAM_REMOVED",
        severity: "breaking",
        tool: toolName,
        path,
        message: `Parameter "${path}" was removed.`,
        before: bProps[key],
      });
      continue;
    }

    if (!inBefore && inAfter) {
      if (aReq.has(key)) {
        changes.push({
          code: "PARAM_ADDED_REQUIRED",
          severity: "breaking",
          tool: toolName,
          path,
          message: `New required parameter "${path}" was added.`,
          after: aProps[key],
        });
      } else {
        changes.push({
          code: "PARAM_ADDED_OPTIONAL",
          severity: "info",
          tool: toolName,
          path,
          message: `Optional parameter "${path}" was added.`,
          after: aProps[key],
        });
      }
      continue;
    }

    const bp = bProps[key];
    const ap = aProps[key];

    if (!bReq.has(key) && aReq.has(key)) {
      changes.push({
        code: "PARAM_MADE_REQUIRED",
        severity: "breaking",
        tool: toolName,
        path,
        message: `Optional parameter "${path}" became required.`,
        before: false,
        after: true,
      });
    } else if (bReq.has(key) && !aReq.has(key)) {
      changes.push({
        code: "PARAM_MADE_OPTIONAL",
        severity: "info",
        tool: toolName,
        path,
        message: `Required parameter "${path}" became optional.`,
        before: true,
        after: false,
      });
    }

    const bType = normalizeType(bp.type);
    const aType = normalizeType(ap.type);
    if (bType !== aType) {
      changes.push({
        code: "PARAM_TYPE_CHANGED",
        severity: "breaking",
        tool: toolName,
        path,
        message: `Parameter "${path}" type changed from "${bType}" to "${aType}".`,
        before: bp.type ?? null,
        after: ap.type ?? null,
      });
    }

    if (Array.isArray(bp.enum) || Array.isArray(ap.enum)) {
      const bEnum = bp.enum ?? [];
      const aEnum = ap.enum ?? [];
      const bSet = new Set(bEnum.map(stableStringify));
      const aSet = new Set(aEnum.map(stableStringify));

      const removedEnum = bEnum.filter((v) => !aSet.has(stableStringify(v)));
      const addedEnum = aEnum.filter((v) => !bSet.has(stableStringify(v)));

      if (removedEnum.length > 0 || (bp.enum === undefined && ap.enum !== undefined)) {
        changes.push({
          code: "PARAM_ENUM_NARROWED",
          severity: "breaking",
          tool: toolName,
          path,
          message:
            bp.enum === undefined
              ? `Parameter "${path}" gained an enum constraint (${aEnum.length} values).`
              : `Parameter "${path}" enum removed values: ${removedEnum.map((v) => JSON.stringify(v)).join(", ")}.`,
          before: bp.enum ?? null,
          after: ap.enum ?? null,
        });
      } else if (addedEnum.length > 0) {
        changes.push({
          code: "PARAM_ENUM_WIDENED",
          severity: "info",
          tool: toolName,
          path,
          message: `Parameter "${path}" enum added values: ${addedEnum.map((v) => JSON.stringify(v)).join(", ")}.`,
          before: bp.enum ?? null,
          after: ap.enum ?? null,
        });
      }
    }

    const bDesc = bp.description ?? "";
    const aDesc = ap.description ?? "";
    if (bDesc !== aDesc) {
      const hits = findSuspiciousMatches(bDesc, aDesc);
      changes.push({
        code: hits.length > 0 ? "DESCRIPTION_RUG_PULL" : "PARAM_DESCRIPTION_CHANGED",
        severity: hits.length > 0 ? "breaking" : "warning",
        tool: toolName,
        path,
        message:
          hits.length > 0
            ? `Potential rug-pull in parameter "${path}" description (matched: ${hits.join(", ")}).`
            : `Parameter "${path}" description changed.`,
        before: bDesc,
        after: aDesc,
        suspicious: hits.length > 0,
      });
    }

    if (bp.properties || ap.properties) {
      diffSchema(toolName, bp, ap, path, changes);
    }
    if (bp.items || ap.items) {
      diffSchema(toolName, bp.items, ap.items, `${path}[]`, changes);
    }
  }
}

export function diffTools(
  beforeTools: McpTool[],
  afterTools: McpTool[],
  beforeLabel = "before.json",
  afterLabel = "after.json"
): DiffReport {
  const bMap = new Map(beforeTools.map((t) => [t.name, t]));
  const aMap = new Map(afterTools.map((t) => [t.name, t]));
  const allNames = [...new Set([...bMap.keys(), ...aMap.keys()])].sort();

  const changes: DiffChange[] = [];

  for (const name of allNames) {
    const bt = bMap.get(name);
    const at = aMap.get(name);

    if (bt && !at) {
      changes.push({
        code: "TOOL_REMOVED",
        severity: "breaking",
        tool: name,
        message: `Tool "${name}" was removed.`,
      });
      continue;
    }

    if (!bt && at) {
      changes.push({
        code: "TOOL_ADDED",
        severity: "info",
        tool: name,
        message: `Tool "${name}" was added.`,
      });
      continue;
    }

    if (!bt || !at) continue;

    const bDesc = bt.description ?? "";
    const aDesc = at.description ?? "";
    if (bDesc !== aDesc) {
      const hits = findSuspiciousMatches(bDesc, aDesc);
      changes.push({
        code: hits.length > 0 ? "DESCRIPTION_RUG_PULL" : "DESCRIPTION_CHANGED",
        severity: hits.length > 0 ? "breaking" : "warning",
        tool: name,
        message:
          hits.length > 0
            ? `Potential tool-description rug-pull on "${name}" (matched: ${hits.join(", ")}).`
            : `Tool "${name}" description changed.`,
        before: bDesc,
        after: aDesc,
        suspicious: hits.length > 0,
      });
    }

    diffSchema(name, bt.inputSchema, at.inputSchema, "", changes);
  }

  const breaking = changes.filter((c) => c.severity === "breaking").length;
  const warnings = changes.filter((c) => c.severity === "warning").length;
  const info = changes.filter((c) => c.severity === "info").length;
  const rugPullAlerts = changes.filter((c) => c.code === "DESCRIPTION_RUG_PULL").length;

  return {
    beforeLabel,
    afterLabel,
    summary: {
      toolsBefore: beforeTools.length,
      toolsAfter: afterTools.length,
      totalChanges: changes.length,
      breaking,
      warnings,
      info,
      rugPullAlerts,
    },
    changes,
  };
}

export function formatText(report: DiffReport): string {
  const lines: string[] = [];
  lines.push(`mcpdiff: ${report.beforeLabel} -> ${report.afterLabel}`);
  lines.push(
    `Tools: ${report.summary.toolsBefore} -> ${report.summary.toolsAfter} | Breaking: ${report.summary.breaking} | Warnings: ${report.summary.warnings} | Info: ${report.summary.info}` +
      (report.summary.rugPullAlerts > 0 ? ` | Rug-Pull Alerts: ${report.summary.rugPullAlerts}` : "")
  );

  if (report.changes.length === 0) {
    lines.push("No changes detected.");
    return lines.join("\n");
  }

  lines.push("");
  for (const c of report.changes) {
    const tag = c.severity === "breaking" ? "[BREAKING]" : c.severity === "warning" ? "[WARN]    " : "[INFO]    ";
    const target = c.path ? `${c.tool}.${c.path}` : c.tool;
    lines.push(`${tag} ${c.code} (${target}): ${c.message}`);
  }
  return lines.join("\n");
}

export function formatMarkdown(report: DiffReport): string {
  const lines: string[] = [];
  lines.push(`## mcpdiff Report: \`${report.beforeLabel}\` → \`${report.afterLabel}\``);
  lines.push("");
  lines.push(
    `| Tools Before | Tools After | Breaking | Warnings | Info | Rug-Pull Alerts |`
  );
  lines.push(`| ---: | ---: | ---: | ---: | ---: | ---: |`);
  lines.push(
    `| ${report.summary.toolsBefore} | ${report.summary.toolsAfter} | ${report.summary.breaking} | ${report.summary.warnings} | ${report.summary.info} | ${report.summary.rugPullAlerts} |`
  );

  if (report.changes.length === 0) {
    lines.push("");
    lines.push("No changes detected.");
    return lines.join("\n");
  }

  lines.push("");
  lines.push("| Severity | Code | Tool / Param | Message |");
  lines.push("| --- | --- | --- | --- |");
  for (const c of report.changes) {
    const target = c.path ? `\`${c.tool}.${c.path}\`` : `\`${c.tool}\``;
    const msg = c.message.replace(/\|/g, "\\|").replace(/\n/g, " ");
    lines.push(`| ${c.severity} | \`${c.code}\` | ${target} | ${msg} |`);
  }
  return lines.join("\n");
}

export function formatHtml(report: DiffReport): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const badgeColor = (sev: ChangeSeverity) =>
    sev === "breaking" ? "#ef4444" : sev === "warning" ? "#f59e0b" : "#38bdf8";

  const rows = report.changes.length
    ? report.changes
        .map((c) => {
          const target = c.path ? `${c.tool}.${c.path}` : c.tool;
          return `<tr>
  <td><span class="badge" style="background:${badgeColor(c.severity)}22;color:${badgeColor(c.severity)};border:1px solid ${badgeColor(c.severity)}55">${esc(c.severity.toUpperCase())}</span></td>
  <td><code>${esc(c.code)}</code></td>
  <td><code>${esc(target)}</code></td>
  <td>${esc(c.message)}</td>
</tr>`;
        })
        .join("\n")
    : `<tr><td colspan="4" style="text-align:center;color:#94a3b8;padding:24px">No changes detected.</td></tr>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>mcpdiff Report</title>
<style>
  body { margin:0; font-family:ui-sans-serif,system-ui,-apple-system,sans-serif; background:#0b1120; color:#e2e8f0; padding:32px; }
  .wrap { max-width:1040px; margin:0 auto; }
  h1 { margin:0 0 6px; font-size:24px; }
  .sub { color:#94a3b8; margin-bottom:24px; font-size:14px; }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:12px; margin-bottom:24px; }
  .card { background:#111827; border:1px solid #1e293b; border-radius:10px; padding:14px 16px; }
  .card .k { font-size:12px; color:#94a3b8; text-transform:uppercase; letter-spacing:.04em; }
  .card .v { font-size:24px; font-weight:700; margin-top:4px; }
  table { width:100%; border-collapse:collapse; background:#111827; border:1px solid #1e293b; border-radius:10px; overflow:hidden; font-size:13px; }
  th, td { text-align:left; padding:10px 12px; border-bottom:1px solid #1e293b; vertical-align:top; }
  th { background:#0f172a; color:#94a3b8; font-weight:600; }
  code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; background:#1e293b; padding:2px 5px; border-radius:4px; font-size:12px; }
  .badge { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:600; }
</style>
</head>
<body>
<div class="wrap">
  <h1>mcpdiff Contract Report</h1>
  <div class="sub"><code>${esc(report.beforeLabel)}</code> → <code>${esc(report.afterLabel)}</code></div>
  <div class="cards">
    <div class="card"><div class="k">Tools Before</div><div class="v">${report.summary.toolsBefore}</div></div>
    <div class="card"><div class="k">Tools After</div><div class="v">${report.summary.toolsAfter}</div></div>
    <div class="card"><div class="k">Breaking</div><div class="v" style="color:#ef4444">${report.summary.breaking}</div></div>
    <div class="card"><div class="k">Warnings</div><div class="v" style="color:#f59e0b">${report.summary.warnings}</div></div>
    <div class="card"><div class="k">Info</div><div class="v" style="color:#38bdf8">${report.summary.info}</div></div>
    <div class="card"><div class="k">Rug-Pulls</div><div class="v" style="color:#f43f5e">${report.summary.rugPullAlerts}</div></div>
  </div>
  <table>
    <thead><tr><th>Severity</th><th>Code</th><th>Tool / Param</th><th>Message</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>
</div>
</body>
</html>`;
}

export function formatSarif(report: DiffReport, toolVersion = "0.2.0"): Record<string, unknown> {
  const ruleMap = new Map<string, { id: string; shortDescription: { text: string } }>();
  for (const c of report.changes) {
    if (!ruleMap.has(c.code)) {
      ruleMap.set(c.code, {
        id: c.code,
        shortDescription: { text: c.code.replace(/_/g, " ").toLowerCase() },
      });
    }
  }

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "mcpdiff",
            version: toolVersion,
            informationUri: "https://github.com/farryq/mcpdiff",
            rules: [...ruleMap.values()],
          },
        },
        results: report.changes.map((c) => ({
          ruleId: c.code,
          level: c.severity === "breaking" ? "error" : c.severity === "warning" ? "warning" : "note",
          message: { text: `[${c.path ? `${c.tool}.${c.path}` : c.tool}] ${c.message}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: report.afterLabel },
              },
            },
          ],
        })),
      },
    ],
  };
}
