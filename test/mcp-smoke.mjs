import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const child = spawn(process.execPath, [path.join(root, "bin", "eda-design-agent.js"), "mcp"], { stdio: ["pipe", "pipe", "pipe"] });

let buffer = "";
const pending = new Map();
child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    const message = JSON.parse(line);
    if (message.id !== undefined && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  }
});

let nextId = 1;
function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MCP 超时: ${method}`)), 60000);
    pending.set(id, (message) => { clearTimeout(timer); resolve(message); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
}

const initialize = await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "0" } });
console.log("initialize.serverInfo:", JSON.stringify(initialize.result.serverInfo));
child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

const tools = await request("tools/list", {});
console.log("tools.count:", tools.result.tools.length);

const status = await request("tools/call", { name: "eda_status", arguments: {} });
console.log("eda_status.isError:", status.result.isError);
const statusValue = JSON.parse(status.result.content[0].text);
console.log("eda_status.version:", statusValue.version, "connected:", statusValue.doctor.connected);

child.stdin.end();
child.kill();
if (!status.result.isError && tools.result.tools.length >= 20) {
  console.log("MCP_SMOKE_PASS");
  process.exit(0);
}
console.log("MCP_SMOKE_FAIL");
process.exit(1);
