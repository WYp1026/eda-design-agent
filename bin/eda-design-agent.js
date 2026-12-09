#!/usr/bin/env node
import path from "node:path";
import { readFile } from "node:fs/promises";
import { DesignAgent, runTool, TOOL_DEFS } from "../src/tools.js";
import { serveMcp } from "../src/mcp-server.js";
import { parseFlags } from "../src/cli-args.js";

function printUsage() {
  process.stdout.write(`eda-design-agent — 嘉立创EDA AI 设计代理（AI Agent 赛道参赛工具）

用法:
  eda-design-agent status
  eda-design-agent tools
  eda-design-agent <tool> [--project <.eprj3路径>] [--session <会话ID>] [--args <JSON>] [--args-file <文件>]
  eda-design-agent mcp [--project <.eprj3路径>]

示例:
  eda-design-agent eda_gate_full --project "C:/Users/xx/Documents/LCEDA-Pro/projects/MyBoard/MyBoard.eprj3"
  eda-design-agent eda_lookup_parts --session <id> --args "{\\"lcsc\\":[\\"C25744\\"]}"

工具列表:
${TOOL_DEFS.map((tool) => `  ${tool.name}`).join("\n")}
`);
}

async function main() {
  const { flags, positional } = parseFlags(process.argv.slice(2));
  const command = positional[0];
  if (!command || command === "help" || flags.help) {
    printUsage();
    return 0;
  }
  const agent = await new DesignAgent({
    cliPath: flags.cli || null,
    projectPath: flags.project || null,
    sessionId: flags.session || null,
  }).init();

  if (command === "status") {
    const value = await runTool(agent, "eda_status");
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
    return 0;
  }
  if (command === "tools") {
    process.stdout.write(`${JSON.stringify(TOOL_DEFS.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })), null, 2)}\n`);
    return 0;
  }
  if (command === "mcp") {
    if (flags.project) await agent.attach({ projectPath: flags.project });
    await serveMcp(agent);
    return 0;
  }

  let args = {};
  if (flags["args-file"]) {
    args = JSON.parse(await readFile(path.resolve(String(flags["args-file"])), "utf8"));
  } else if (typeof flags.args === "string") {
    args = JSON.parse(flags.args);
  }
  if (command !== "eda_status" && command !== "eda_attach") {
    if (flags.project || flags.session) await agent.attach({ projectPath: flags.project, sessionId: flags.session });
    else throw new Error("需要 --project 或 --session");
  } else if (command === "eda_attach" && (flags.project || flags.session)) {
    args = { ...args, projectPath: flags.project || args.projectPath || null, sessionId: flags.session || args.sessionId || null };
  }
  try {
    const value = await runTool(agent, command, args);
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
    if (value && value.pass === false) return 1;
    if (value && value.allOk === false) return 1;
    return 0;
  } finally {
    await agent.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    process.stderr.write(`${String(error?.message || error)}\n`);
    process.exit(2);
  },
);
