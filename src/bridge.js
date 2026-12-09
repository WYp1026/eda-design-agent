import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { constants } from "node:fs";
import { access } from "node:fs/promises";

const CLI_CANDIDATES = [
  "D:/嘉立创/lceda-pro/lceda-pro.exe",
  "C:/Program Files/lceda-pro/lceda-pro.exe",
  "C:/Program Files (x86)/lceda-pro/lceda-pro.exe",
  "D:/lceda-pro/lceda-pro.exe",
  "C:/Program Files/easyeda-pro/easyeda-pro.exe",
];

export function runCli(exePath, args, { timeoutMs = 90000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(exePath, args, { shell: false, windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`CLI_TIMEOUT: ${path.basename(exePath)} ${args.slice(0, 3).join(" ")}`));
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function parseEnvelope(raw, context) {
  const trimmed = raw.trim();
  const start = trimmed.indexOf("{");
  if (start < 0) throw new Error(`${context}: 输出不是 JSON 信封: ${trimmed.slice(0, 200)}`);
  return JSON.parse(trimmed.slice(start));
}

export class EdaBridge {
  constructor({ cliPath = null, timeoutMs = 180000 } = {}) {
    this.cliPath = cliPath || process.env.EDA_CLI_PATH || null;
    this.timeoutMs = timeoutMs;
    this.version = null;
  }

  async detect() {
    if (this.cliPath) {
      await access(this.cliPath, constants.F_OK);
    } else {
      for (const candidate of CLI_CANDIDATES) {
        try {
          await access(candidate, constants.F_OK);
          this.cliPath = candidate;
          break;
        } catch { /* 尝试下一个候选 */ }
      }
      if (!this.cliPath) throw new Error("CLI_NOT_FOUND: 未找到 lceda-pro.exe / easyeda-pro.exe，请设置 EDA_CLI_PATH");
    }
    const help = await runCli(this.cliPath, ["--help"], { timeoutMs: 30000 });
    const match = `${help.stdout}\n${help.stderr}`.match(/(\d+\.\d+\.\d+)/);
    this.version = match ? match[1] : null;
    return { cliPath: this.cliPath, version: this.version };
  }

  async doctor() {
    const result = await runCli(this.cliPath, ["doctor"], { timeoutMs: 30000 });
    const envelope = parseEnvelope(result.stdout || result.stderr, "doctor");
    if (!envelope.ok) throw new Error(`DOCTOR_FAILED: ${envelope.error?.message}`);
    return envelope.value;
  }

  async mode() {
    const result = await runCli(this.cliPath, ["mode", "query"], { timeoutMs: 30000 });
    const envelope = parseEnvelope(result.stdout || result.stderr, "mode");
    return envelope.ok ? envelope.value.mode : null;
  }

  async listSessions() {
    const result = await runCli(this.cliPath, ["session", "list"], { timeoutMs: 30000 });
    const envelope = parseEnvelope(result.stdout || result.stderr, "session list");
    if (!envelope.ok) throw new Error(`SESSION_LIST_FAILED: ${envelope.error?.message}`);
    return envelope.value;
  }

  async openProject(projectPath, { headless = false } = {}) {
    const args = ["open", "--path", projectPath, "--headless", String(headless)];
    const result = await runCli(this.cliPath, args, { timeoutMs: 120000 });
    const envelope = parseEnvelope(result.stdout || result.stderr, "open");
    if (!envelope.ok) throw new Error(`OPEN_FAILED: ${envelope.error?.message || envelope.error?.code}`);
    return envelope.value;
  }

  async closeSession(sessionId) {
    const result = await runCli(this.cliPath, ["session", "close", "--session", sessionId, "--destroy"], { timeoutMs: 30000 });
    return parseEnvelope(result.stdout || result.stderr, "session close");
  }

  async resolveSession(projectPath) {
    const sessions = await this.listSessions();
    const normalized = String(projectPath).replace(/\\/g, "/").toLowerCase();
    const alive = sessions.filter((item) => item.status === "alive");
    const exact = alive.find((item) => String(item.path || "").replace(/\\/g, "/").toLowerCase() === normalized);
    if (exact) return { sessionId: exact.sessionId, opened: false, session: exact };
    const byName = alive.find((item) => String(item.path || "").toLowerCase().includes(path.basename(normalized, ".eprj3")));
    if (byName) return { sessionId: byName.sessionId, opened: false, session: byName };
    const opened = await this.openProject(projectPath);
    return { sessionId: opened.sessionId, opened: true, session: opened };
  }

  async invoke(sessionId, code, { args = null, timeoutMs = null } = {}) {
    const budget = timeoutMs || this.timeoutMs;
    const tempDir = await mkdtemp(path.join(tmpdir(), "eda-agent-"));
    const codeFile = path.join(tempDir, "operation.js");
    try {
      await writeFile(codeFile, code, "utf8");
      const cliArgs = ["invoke", "--session", sessionId, "--code-file", codeFile, "--timeout", String(budget)];
      if (args) cliArgs.push("--args", JSON.stringify(args));
      const result = await runCli(this.cliPath, cliArgs, { timeoutMs: budget + 30000 });
      const envelope = parseEnvelope(result.stdout || result.stderr, "invoke");
      if (!envelope.ok) {
        const executionState = envelope.error?.cause?.executionState;
        throw new Error(`INVOKE_FAILED: ${envelope.error?.code || ""} ${envelope.error?.message || ""}${executionState ? ` (executionState=${executionState})` : ""}`);
      }
      return envelope.value;
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }
}
