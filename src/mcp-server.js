import readline from "node:readline";
import { TOOL_DEFS, runTool } from "./tools.js";

const PROTOCOL_VERSION = "2024-11-05";

function reply(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function replyError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export async function serveMcp(agent) {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let request;
    try {
      request = JSON.parse(trimmed);
    } catch {
      send(replyError(null, -32700, "Parse error"));
      continue;
    }
    const { id, method, params } = request;
    if (method === "initialize") {
      send(reply(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: "eda-design-agent", version: "0.1.0" },
      }));
    } else if (method === "notifications/initialized" || method === "initialized") {
      continue;
    } else if (method === "ping") {
      send(reply(id, {}));
    } else if (method === "tools/list") {
      send(reply(id, {
        tools: TOOL_DEFS.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      }));
    } else if (method === "tools/call") {
      const name = params?.name;
      const args = params?.arguments || {};
      try {
        const value = await runTool(agent, name, args);
        send(reply(id, {
          content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
          isError: false,
        }));
      } catch (error) {
        send(reply(id, {
          content: [{ type: "text", text: String(error?.message || error) }],
          isError: true,
        }));
      }
    } else if (id !== undefined) {
      send(replyError(id, -32601, `Method not found: ${method}`));
    }
  }
}
