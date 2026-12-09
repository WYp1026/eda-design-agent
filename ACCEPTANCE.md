# 验收记录（2026-12-07，客户端 4.1.126，HALF_OFFLINE）

## 案例 1：真实设计全量回归 — LiPo555BreathingTypeC

22 件锂电池 555 呼吸灯板（Type-C 充电 + TP4056 + DW01 保护），此前人工+CLI 完成设计。

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 环境体检 | `status` | 4.1.126，connected=true，versionMatch=true |
| 工程上下文 | `eda_attach --session <id>` | identity/图页/PCB uuid 全部解析正确 |
| 料号验真 | `eda_lookup_parts C25744,C7468513,C99999999` | 前两者 valid=true（真实厂商料号），无效编号 NOT_FOUND |
| 整页回读 | `eda_read_schematic` | 22 件全部有真实 Supplier Part 与 Unique ID，65 段导线 |
| 双零门禁 | `eda_gate_full` | **pass=true**：SCH 0 error 0 warning / 19 网；PCB 0 violation / 0 未布线 |
| 制造输出 | `eda_export_fab` | 四件套落盘核验 allOk=true（Gerber 57691B / BOM 8299B / PnP 9262B / Info 722B） |

## 案例 2：从零冒烟 — AgentSmokeLed（无 GUI 全程）

排针 J1（C124375）+ 电阻 R1（C7468513 100kΩ）+ LED（C2286），网络 VCC/LED_A/GND。

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 新建工程 | `eda_new_project` | HALF_OFFLINE 返回 undefined 但落盘成功；`open --path` + attach 恢复（已内置兜底） |
| 放置 | `eda_add_components` | Source add 注册工程库；重复调用幂等复用（reused=true） |
| 接线 | `eda_wire_nets` | 读真实引脚坐标，标签 5 网格吸附 |
| 换件 | `eda_swap_component J1→C124375` | replace 成功，canvasSync=true，引脚坐标不变 |
| 原理图门禁 | `eda_gate_schematic` | **pass=true**：0 error 0 warning / 3 网 |
| 建 PCB | `eda_pcb_create` | 返回 undefined 但落盘；差集回读兜底 |
| 导入 | `eda_pcb_import` | 3 件全部导入顶层 |
| 板框 | `eda_pcb_outline 800×600mil` | 板框层无折线时自动创建 |
| 布局 | `eda_pcb_layout` | 3 件定位，overlaps=[] |
| 布线 | `eda_pcb_route wait=true` | 作业 completed / progress=100 |
| PCB 门禁 | `eda_gate_pcb` | **pass=true**：0 violation / 0 未布线 |
| 制造输出 | `eda_export_fab` | allOk=true（Gerber 15165B / BOM 6968B / PnP 1514B / Info 701B） |

## 案例 3：护栏负向验证

| 检查 | 结果 |
| --- | --- |
| 伪 C99 编号（C9900341456 等） | `eda_search_parts` 标记 valid=false / PSEUDO_C99_PART；放置路径直接抛错 |
| 真实老料号 C99xxx（5 位尾数） | 不误杀（单元测试覆盖） |
| 不存在的 C 号 | NOT_FOUND，不放置 |
| 导出目录不存在 | saved=false + diskOk=false，allOk=false，退出码 1 |
| MCP 协议 | initialize / tools/list（24 工具）/ tools/call(eda_status) 全通过 |
| 单元测试 | `node --test test/unit.test.js` 7/7 通过 |

## 复现命令

```powershell
cd D:\嘉立创\PCB\eda-design-agent
node --test test/unit.test.js
node test/mcp-smoke.mjs
node bin/eda-design-agent.js eda_gate_full --project "C:/Users/王耀朋/Documents/LCEDA-Pro/projects/LiPo555BreathingTypeC/LiPo555BreathingTypeC.eprj3"
```
