import test from "node:test";
import assert from "node:assert/strict";
import { parseFlags } from "../src/cli-args.js";
import { INTERNAL_PROPERTY_KEYS, deviceFetchSnippet, doubleBarrierSnippet, identityPrelude } from "../src/jslib.js";
import { TOOL_DEFS, findTool } from "../src/tools.js";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

test("parseFlags 解析中文路径与 JSON 参数", () => {
  const { flags, positional } = parseFlags([
    "eda_gate_full",
    "--project", "C:/Users/示例用户/Documents/LCEDA-Pro/projects/我的板子/我的板子.eprj3",
    "--args", '{"lcsc":["C25744"]}',
  ]);
  assert.deepEqual(positional, ["eda_gate_full"]);
  assert.equal(flags.project, "C:/Users/示例用户/Documents/LCEDA-Pro/projects/我的板子/我的板子.eprj3");
  assert.equal(flags.args, '{"lcsc":["C25744"]}');
});

test("parseFlags 布尔开关与缺省值", () => {
  const { flags } = parseFlags(["mcp", "--help"]);
  assert.equal(flags.help, true);
});

test("内部属性键覆盖 Source update 保留键", () => {
  for (const key of ["Symbol", "Device", "Footprint", "Unique ID"]) {
    assert.ok(INTERNAL_PROPERTY_KEYS.includes(key), `缺少保留键 ${key}`);
  }
});

test("deviceFetchSnippet 生成合法异步代码且拒绝伪 C99 编号", async () => {
  const code = deviceFetchSnippet("job.lcsc");
  const fn = new AsyncFunction("job", "eda", code);
  const fakeEda = {
    lib_Device: {
      async getByLcscIds(lcsc) {
        return { libraryUuid: "lib", name: "MPN", otherProperty: { "Supplier Part": lcsc, "Manufacturer Part": "MPN" } };
      },
      async searchByProperties() { return []; },
    },
  };
  await fn({ lcsc: "C25744" }, fakeEda);
  await assert.rejects(() => fn({ lcsc: "C9900341456" }, fakeEda), /PSEUDO_C99_PART/);
  await fn({ lcsc: "C99001" }, fakeEda);
});

test("真实老料号 C99xxx 不被误判为伪编号", async () => {
  const code = deviceFetchSnippet("job.lcsc");
  const fn = new AsyncFunction("job", "eda", code);
  const fakeEda = {
    lib_Device: {
      async getByLcscIds(lcsc) {
        return { libraryUuid: "lib", name: "MPN", otherProperty: { "Supplier Part": lcsc, "Manufacturer Part": "MPN" } };
      },
      async searchByProperties() { return []; },
    },
  };
  await fn({ lcsc: "C99001" }, fakeEda);
});

test("doubleBarrierSnippet 与 identityPrelude 生成合法代码", () => {
  const code = `${identityPrelude({ projectId: "p", schematicName: "S", pageName: "P1" })}\n${doubleBarrierSnippet("p")}`;
  assert.doesNotThrow(() => new AsyncFunction("eda", code));
});

test("工具注册表完整且可查找", () => {
  assert.ok(TOOL_DEFS.length >= 20);
  for (const tool of TOOL_DEFS) {
    assert.ok(tool.name && tool.description && tool.inputSchema && typeof tool.run === "function");
  }
  assert.equal(findTool("eda_gate_full").name, "eda_gate_full");
  assert.equal(findTool("不存在"), null);
});
