import { describe, expect, it } from "vitest";
import { diffTools, formatHtml } from "../src/index.js";

describe("mcpdiff v0.2.0", () => {
  it("diffs nested array item schemas using [] notation", () => {
    const before = [
      {
        name: "batch_create",
        inputSchema: {
          type: "object",
          properties: {
            records: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  count: { type: "number" },
                },
                required: ["id"],
              },
            },
          },
        },
      },
    ];

    const after = [
      {
        name: "batch_create",
        inputSchema: {
          type: "object",
          properties: {
            records: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  count: { type: "string" },
                  tenant: { type: "string" },
                },
                required: ["id", "tenant"],
              },
            },
          },
        },
      },
    ];

    const report = diffTools(before, after, "v1.json", "v2.json");
    expect(report.changes.some((c) => c.path === "records[].count" && c.code === "PARAM_TYPE_CHANGED")).toBe(true);
    expect(report.changes.some((c) => c.path === "records[].tenant" && c.code === "PARAM_ADDED_REQUIRED")).toBe(true);

    const html = formatHtml(report);
    expect(html).toContain("mcpdiff Contract Report");
    expect(html).toContain("records[].count");
    expect(html).toContain("PARAM_ADDED_REQUIRED");
  });
});
