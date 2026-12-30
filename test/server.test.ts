import { expect, test } from "bun:test";

const VERSION = "2026-07-28";
const meta = (version = VERSION) => ({
  "io.modelcontextprotocol/protocolVersion": version,
  "io.modelcontextprotocol/clientCapabilities": {},
});
const req = (id: number, method: string, params: object = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params: { _meta: meta(), ...params } });

// Starts the real server, sends the lines, closes stdin, returns every reply.
async function talk(...lines: string[]): Promise<any[]> {
  const server = Bun.spawn([process.execPath, `${import.meta.dir}/../src/server.ts`], {
    stdin: new Blob([lines.join("\n") + "\n"]),
    stdout: "pipe",
    stderr: "inherit",
  });
  const out = await new Response(server.stdout).text();
  return out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

test("server/discover says who we are and what we support", async () => {
  const [r] = await talk(req(1, "server/discover"));
  expect(r).toMatchObject({
    jsonrpc: "2.0",
    id: 1,
    result: { resultType: "complete", supportedVersions: [VERSION], capabilities: { tools: {} } },
  });
  expect(r.result.ttlMs).toBeNumber();
  expect(["public", "private"]).toContain(r.result.cacheScope);
});

test("tools/list describes the tools", async () => {
  const [r] = await talk(req(1, "tools/list"));
  expect(r.result.resultType).toBe("complete");
  expect(r.result.tools[0]).toMatchObject({ name: "hello", inputSchema: { type: "object" } });
  expect(r.result.ttlMs).toBeNumber();
  expect(["public", "private"]).toContain(r.result.cacheScope);
});

test("tools/call runs a tool", async () => {
  const [r] = await talk(req(1, "tools/call", { name: "hello", arguments: { name: "Arnav" } }));
  expect(r.result.resultType).toBe("complete");
  expect(r.result.content).toEqual([{ type: "text", text: "Hello, Arnav!" }]);
});

test("bad arguments are a tool error the model can read, not a protocol error", async () => {
  const replies = await talk(
    req(1, "tools/call", { name: "hello", arguments: {} }),
    req(2, "tools/call", { name: "hello" }),
  );
  expect(replies).toHaveLength(2);
  for (const r of replies) {
    expect(r.error).toBeUndefined();
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0].type).toBe("text");
  }
});

test("unknown tool is -32602, unknown method is -32601", async () => {
  const [a, b] = await talk(req(1, "tools/call", { name: "nope", arguments: {} }), req(2, "nope"));
  expect(a).toMatchObject({ id: 1, error: { code: -32602 } });
  expect(b).toMatchObject({ id: 2, error: { code: -32601 } });
});

test("missing _meta is rejected, and a wrong version is told what we support", async () => {
  const [a, b] = await talk(
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    req(2, "tools/list", { _meta: meta("1900-01-01") }),
  );
  expect(a).toMatchObject({ id: 1, error: { code: -32602 } });
  expect(b).toMatchObject({
    id: 2,
    error: { code: -32022, data: { supported: [VERSION], requested: "1900-01-01" } },
  });
});

test("notifications get no reply, and broken JSON does not kill the server", async () => {
  const replies = await talk(
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 9 } }),
    "{ not json",
    req(3, "tools/list"),
  );
  expect(replies).toHaveLength(2);
  expect(replies[0].error.code).toBe(-32700);
  expect("id" in replies[0]).toBe(false);
  expect(replies[1].id).toBe(3);
});
