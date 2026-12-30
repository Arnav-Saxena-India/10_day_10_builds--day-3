// MCP server over stdio: one JSON message per line in on stdin, one per line out on stdout.
// Never console.log() for debugging here: stdout belongs to the protocol. Use console.error().

import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";

const VERSION = "2026-07-28";
const META = "io.modelcontextprotocol";

type Message = {
  jsonrpc: "2.0";
  id?: string | number; // no id = notification = never reply
  method: string;
  params?: any;
};

const tools = [
  {
    name: "hello",
    description: "Greet someone by name",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    },
  },
];

function ok(id: Message["id"], result: object): object {
  return {
    jsonrpc: "2.0",
    id: id,
    result:{
      resultType:"complete",
      ...result,// spread means take everything out of this object and put it here
    }
  }
}
function fail(id: Message["id"], code: number, message: string, data?: unknown): object {
  return {
    jsonrpc: "2.0",
    id: id,
    error: { code: code, message: message, data: data },
  };
}

function callTool(msg: Message): object {
  const tool =tools.find((t)=>t.name ===msg.params.name);
  if(!tool) return fail(msg.id,-32602,"Unknown tool");
  const person = msg.params.arguments?.name;
  if(typeof person !=="string"){
    return ok(msg.id,{
      isError:true,
      content:[{type:"text",text:"name must be a string"}],
    });
  }
  return ok(msg.id,{
    content:[{type:"text",text:`Hello, ${person}!`}],
  });
}

//   no id                                         -> undefined
//   _meta lacks protocolVersion/clientCapabilities -> fail -32602
//   version is not VERSION                         -> fail -32022, data: { supported, requested }
//   "server/discover" -> supportedVersions, capabilities: { tools: {} }, ttlMs, cacheScope
//   "tools/list"      -> tools, ttlMs, cacheScope
//   "tools/call"      -> callTool(msg)
//   anything else                                  -> fail -32601
function handle(msg: Message): object | undefined {
  if(msg.id===undefined) return undefined;
  const meta= msg.params?._meta;
  const version = meta?.[`${META}/protocolVersion`];
  if(!version || !meta[`${META}/clientCapabilities`]){
    return fail(msg.id,-32602,"Missing_meta");
  }
  if(version!==VERSION){
    return fail(msg.id,-32022,"Unsupported protocol version",{
      supported: [VERSION],
      requested: version,
    });
  }
    const cache = { ttlMs: 0, cacheScope: "private" };

  switch (msg.method) {
    case "server/discover": // "who are you?"
      return ok(msg.id, { supportedVersions: [VERSION], capabilities: { tools: {} }, ...cache });
    case "tools/list": // "what can you do?"
      return ok(msg.id, { tools, ...cache });
    case "tools/call": // "do this"
      return callTool(msg);
    default: // no such method, like a 404
      return fail(msg.id, -32601, "Method not found");
  }
}
//   JSON.parse it (if that throws: fail(undefined, -32700, "Parse error") and keep going),
//   handle() it, and if there is a reply, write it as one line with console.log(JSON.stringify(...)).
for await (const line of createInterface({ input: process.stdin })) {
  let msg: Message;
  try {
    msg = JSON.parse(line);
  } catch {
    console.log(JSON.stringify(fail(undefined, -32700, "Parse error")));
    continue;
  }
  const reply = handle(msg);
  if (reply) console.log(JSON.stringify(reply));
}