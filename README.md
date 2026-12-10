# eda-design-agent — 嘉立创EDA AI 设计代理

> 嘉立创EDA AI 驱动硬件开发工具生态热身赛 · **AI Agent 赛道**参赛作品
> 话题：#嘉立创EDA AI生态热身赛

让 AI Agent 通过一套**带护栏的工具**驱动嘉立创EDA专业版（JLCEDA Pro / EasyEDA Pro）完成硬件设计：从真实料号选型、原理图放置接线，到 PCB 布局布线、双零门禁，再到可直接下单的制造文件输出。

## 三个差异点

1. **真实料号校验**：所有选型走 `lib_Device.getByLcscIds` / `supplierId` 精确反查，自动识别并拒绝 `C99` 伪编号（不可下单）与无 `Supplier Part` 器件；库器件缺失厂商料号时自动二次补齐。
2. **双零门禁**：原理图 DRC/ERC `0 error 0 warning` + PCB DRC `0 violation` + 零长度网络（未布线）检测，全部通过才算 `pass=true`，warning 不放行。
3. **可下单制造输出**：Gerber zip / BOM xlsx / 坐标 csv / 板信息一键导出，写盘后逐个核验文件存在且非空，不信任 API 返回值。

## 环境要求

- 嘉立创EDA专业版桌面客户端 **v4.1.70+**（本工具在 **4.1.126** / HALF_OFFLINE 实测）
- Node.js **≥ 20**（零第三方依赖）
- Windows / macOS / Linux（Windows 中文路径实测）

CLI 路径自动探测，也可用 `EDA_CLI_PATH` 环境变量或 `--cli` 指定。

## 快速开始

```powershell
# 1. 环境体检
node bin/eda-design-agent.js status

# 2. 绑定工程（复用已打开会话，或自动打开 .eprj3）
node bin/eda-design-agent.js eda_attach --project "C:/Users/你/Documents/LCEDA-Pro/projects/MyBoard/MyBoard.eprj3"

# 3. 双零门禁（CI 可用：pass=false 时退出码 1）
node bin/eda-design-agent.js eda_gate_full --project ".../MyBoard.eprj3"

# 4. 导出制造文件（目录须在 EDA 工程根内且已存在）
node bin/eda-design-agent.js eda_export_fab --project ".../MyBoard.eprj3" --args-file examples/regression_export_args.json
```

`examples/*.json` 里的路径是模板（`<你的用户名>`），运行前替换成自己的实际路径；导出目录必须已存在，否则工具报 `diskOk=false` 并以退出码 1 结束。

含中文/空格的 JSON 参数一律用 `--args-file`（UTF-8），避免 shell 转义问题。

## 作为 MCP Server 接入 AI Agent

```powershell
node bin/eda-design-agent.js mcp
```

stdio JSON-RPC（协议 `2024-11-05`），暴露全部 24 个工具。Claude Code / Cursor / Codex 等 MCP 客户端配置示例：

```json
{
  "mcpServers": {
    "eda-design-agent": {
      "command": "node",
      "args": ["<仓库绝对路径>/bin/eda-design-agent.js", "mcp"]
    }
  }
}
```

Agent 的典型工作流：`eda_attach` → `eda_lookup_parts`（验真）→ `eda_add_components` → `eda_wire_nets` + `eda_set_no_connect` → `eda_gate_schematic` → `eda_pcb_create`/`eda_pcb_import` → `eda_pcb_outline` → `eda_pcb_layout` → `eda_pcb_route` → `eda_gate_full` → `eda_export_fab`。

## 工具清单（24 个）

| 分组 | 工具 | 说明 |
| --- | --- | --- |
| 环境 | `eda_status` | CLI/bridge/运行模式体检 |
| 工程 | `eda_attach` / `eda_context` / `eda_new_project` | 绑定、上下文、新建工程 |
| 选型 | `eda_lookup_parts` / `eda_search_parts` | C 号验真；关键词/属性/supplierId 搜索 |
| 原理图 | `eda_add_components` | Source add 放置（自动注册工程库+绑定封装），幂等 |
| | `eda_wire_nets` | 引脚短线+网络标签（读真实引脚坐标、5 网格吸附） |
| | `eda_set_no_connect` | 空脚显式 NC |
| | `eda_repair_components` | 修复空 Unique ID |
| | `eda_swap_component` | replace 优先，被拒自动 remove+add 复原引脚坐标 |
| | `eda_read_schematic` | 整页只读回读 |
| 门禁 | `eda_gate_schematic` / `eda_gate_pcb` / `eda_gate_full` | 双零门禁 |
| PCB | `eda_pcb_create` / `eda_pcb_import` | 建 PCB、强制导入变更 |
| | `eda_pcb_outline` / `eda_pcb_layout` | 板框（无则创建）、布局+重叠检测 |
| | `eda_pcb_keepout` | 金属化槽等禁布区 |
| | `eda_pcb_route` / `eda_pcb_route_status` | 异步布线作业+轮询 |
| | `eda_pcb_pours` | 铺铜缩边界+重灌 |
| 输出 | `eda_export_fab` | 制造四件套+磁盘核验 |

## 内置护栏（实测踩坑总结）

- **写后双等待**：`waitForPersistReady` + `waitForAllDocsConsistent`，写后立读不再拿到旧数据。
- **Source 属性整表覆盖前删内部保留键**（`Symbol/Device/Footprint/Unique ID` 等），并把厂商料号写进 Source 属性（只写 canvas 会 ATTRMATCHCODE）。
- **replace 5% 外框容差 + 引脚号一致**；被拒时 remove+add 并按共享引脚复原坐标，既有导线不动。
- **伪 C99 编号识别**（`C99` + 6 位以上尾数），不误杀真实老料号 `C99xxx`。
- **布线用异步作业** `startAutoRouting` + `getAutoJobStatus` 轮询，不用阻塞版。
- **板框/铺铜 polygon 必须传 `MathPolygon.createPolygon` 对象**，字面量会被静默忽略。
- **铺铜不随板框缩小**：`eda_pcb_pours fitBoard=true` 先缩边界再重灌。
- **HALF_OFFLINE 下 create 类 API 返回 undefined 但已落盘**：工具用回读差集/磁盘路径兜底。

## 测试

```powershell
node --test test/unit.test.js   # 离线单元测试（7 项）
node test/mcp-smoke.mjs         # MCP 协议冒烟（需 EDA 客户端在运行）
```

端到端验收记录见 [ACCEPTANCE.md](ACCEPTANCE.md)：
- 22 件锂电池 555 呼吸灯板（真实设计）全量回归：双零门禁 + 制造四件套
- 从零冒烟板 `AgentSmokeLed`（排针+电阻+LED）：新建工程 → 放置接线 → PCB → 布线 → 导出，全程无 GUI

## 演示视频

[video/eda-design-agent-demo.mp4](video/eda-design-agent-demo.mp4)（1920×1080，约 1 分 21 秒）：真实 CLI 调用的环境体检、料号验真（含伪 C99 拦截）、555 板双零门禁、原理图/PCB 渲染图、制造四件套落盘核验。重新生成方式见 [video/README.md](video/README.md)。

## 已知限制

- `batchSearchDevices` 在 4.1.126 HALF_OFFLINE 下后端返回异常，工具自动降级 `search` + 验真。
- 关键词模糊搜索可能返回不相关结果（后端行为），推荐 `supplierId` 精确反查或 `value+supplierFootprint` 属性过滤。
- PCB Source API 为 alpha，本工具 PCB 路径全部走 canvas API。
- 窗口最小化可能导致 invoke 挂起；headless 会话（`open --headless true`）实测可用。

## 目录结构

```text
eda-design-agent/
├─ bin/eda-design-agent.js    # CLI 入口（子命令 = 工具名 / status / tools / mcp）
├─ src/
│  ├─ bridge.js               # CLI 探测、session、invoke JSON 信封
│  ├─ jslib.js                # 生成 JS 公共安全片段（验真/双等待/保留键）
│  ├─ context.js              # 工程上下文、新建工程
│  ├─ parts.js                # 选型验真与搜索
│  ├─ schematic.js            # 放置/接线/NC/换件/修复/回读
│  ├─ gates.js                # 双零门禁
│  ├─ pcb.js                  # 建板/导入/板框/布局/禁布/布线/铺铜
│  ├─ export.js               # 制造输出+磁盘核验
│  ├─ tools.js                # 24 工具注册表（CLI 与 MCP 共用）
│  └─ mcp-server.js           # MCP stdio JSON-RPC
├─ test/                      # 单元测试 + MCP 冒烟
├─ examples/                  # 实测参数文件（UTF-8）
└─ ACCEPTANCE.md              # 端到端验收记录
```
