import { EdaBridge } from "./bridge.js";
import { projectContext, ensureIdentity, newProject } from "./context.js";
import { lookupParts, searchParts } from "./parts.js";
import { addComponents, wireNets, setNoConnect, repairComponents, swapComponent, readSchematic } from "./schematic.js";
import { schematicGate, pcbGate, fullGate } from "./gates.js";
import { createPcb, importChanges, setBoardOutline, layoutComponents, addKeepout, startRouting, pollRouting, waitRouting, rebuildPours } from "./pcb.js";
import { exportFab } from "./export.js";

export class DesignAgent {
  constructor(options = {}) {
    this.bridge = new EdaBridge(options);
    this.sessionId = options.sessionId || null;
    this.projectPath = options.projectPath || null;
    this.context = null;
    this.ownsSession = false;
  }

  async init() {
    await this.bridge.detect();
    return this;
  }

  async attach({ projectPath = null, sessionId = null } = {}) {
    if (sessionId) {
      this.sessionId = sessionId;
    } else {
      const target = projectPath || this.projectPath;
      if (!target) throw new Error("NO_PROJECT: 需要 projectPath 或 sessionId");
      const resolved = await this.bridge.resolveSession(target);
      this.sessionId = resolved.sessionId;
      this.ownsSession = resolved.opened;
      this.projectPath = target;
    }
    this.context = await projectContext(this.bridge, this.sessionId);
    return this.context;
  }

  requireContext() {
    if (!this.sessionId || !this.context) throw new Error("NOT_ATTACHED: 先调用 attach / eda_attach");
    return this.context;
  }

  async close() {
    if (this.sessionId && this.ownsSession) {
      await this.bridge.closeSession(this.sessionId);
      this.ownsSession = false;
    }
  }
}

const noArgs = { type: "object", properties: {}, additionalProperties: false };

export const TOOL_DEFS = [
  {
    name: "eda_status",
    description: "检测嘉立创EDA CLI 安装、bridge 连接状态与运行模式（只读）",
    inputSchema: noArgs,
    async run(agent) {
      const detected = await agent.bridge.detect();
      const doctor = await agent.bridge.doctor();
      const mode = await agent.bridge.mode();
      return { ...detected, doctor, mode };
    },
  },
  {
    name: "eda_attach",
    description: "绑定工程：优先复用已打开的会话，否则用 CLI 打开 .eprj3；返回工程上下文（identity/图页/PCB uuid）",
    inputSchema: {
      type: "object",
      properties: {
        projectPath: { type: "string", description: ".eprj3 工程绝对路径" },
        sessionId: { type: "string", description: "已有会话 ID（可选，优先于 projectPath）" },
      },
      additionalProperties: false,
    },
    async run(agent, args) {
      return agent.attach(args);
    },
  },
  {
    name: "eda_context",
    description: "重新读取当前工程上下文（工程树变化后调用）",
    inputSchema: noArgs,
    async run(agent) {
      agent.requireContext();
      agent.context = await projectContext(agent.bridge, agent.sessionId);
      return agent.context;
    },
  },
  {
    name: "eda_new_project",
    description: "在当前会话中新建 EPRJ3 工程并创建首个原理图（不打开新窗口；beta API）",
    inputSchema: {
      type: "object",
      properties: {
        friendlyName: { type: "string", description: "工程友好名称" },
        projectName: { type: "string", description: "工程链接名（a-zA-Z0-9-，可省略自动生成）" },
        description: { type: "string" },
      },
      required: ["friendlyName"],
      additionalProperties: false,
    },
    async run(agent, args) {
      agent.requireContext();
      return newProject(agent.bridge, agent.sessionId, args);
    },
  },
  {
    name: "eda_lookup_parts",
    description: "按立创 C 编号精确反查器件并校验真实 Supplier Part（防 C99 伪编号），返回厂商料号/封装/贴片类别",
    inputSchema: {
      type: "object",
      properties: {
        lcsc: { type: "array", items: { type: "string" }, description: "C 编号列表，如 [\"C25744\"]" },
      },
      required: ["lcsc"],
      additionalProperties: false,
    },
    async run(agent, args) {
      agent.requireContext();
      return lookupParts(agent.bridge, agent.sessionId, args.lcsc);
    },
  },
  {
    name: "eda_search_parts",
    description: "搜索候选器件：wd 关键词走 batchSearchDevices（推荐，命中准确），properties 走属性过滤，supplierId 精确反查；每条结果标注 valid=是否有真实可下单 C 编号",
    inputSchema: {
      type: "object",
      properties: {
        queries: {
          type: "array",
          items: {
            type: "object",
            properties: {
              wd: { type: "string", description: "搜索关键词，如 \"2.54 排针 1x2P\"（推荐）" },
              properties: { type: "object", description: "属性过滤，如 {\"value\":\"10kΩ\",\"supplierFootprint\":\"0603\"} 或 {\"supplierId\":\"C124375\"}" },
              limit: { type: "number" },
            },
          },
        },
      },
      required: ["queries"],
      additionalProperties: false,
    },
    async run(agent, args) {
      agent.requireContext();
      return searchParts(agent.bridge, agent.sessionId, args.queries);
    },
  },
  {
    name: "eda_add_components",
    description: "用 Source add 放置真实器件（自动注册工程库+绑定封装），一次完成 Value/Name/厂商属性同步；返回每个器件的引脚几何",
    inputSchema: {
      type: "object",
      properties: {
        components: {
          type: "array",
          items: {
            type: "object",
            properties: {
              designator: { type: "string" },
              lcsc: { type: "string" },
              x: { type: "number" },
              y: { type: "number" },
              value: { type: "string" },
              rotation: { type: "number" },
              mirror: { type: "boolean" },
            },
            required: ["designator", "lcsc", "x", "y"],
          },
        },
      },
      required: ["components"],
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      return addComponents(agent.bridge, agent.sessionId, ensureIdentity(context), context.pageUuid, args.components);
    },
  },
  {
    name: "eda_wire_nets",
    description: "给指定器件引脚加引出短线+网络标签（自动读取引脚真实坐标、标签吸附 5 网格）；connections=[{designator,pin,net,dir?,length?}]",
    inputSchema: {
      type: "object",
      properties: {
        connections: {
          type: "array",
          items: {
            type: "object",
            properties: {
              designator: { type: "string" },
              pin: { type: ["string", "number"] },
              net: { type: "string" },
              dir: { type: "string", enum: ["left", "right", "up", "down"] },
              length: { type: "number" },
            },
            required: ["designator", "pin", "net"],
          },
        },
      },
      required: ["connections"],
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      return wireNets(agent.bridge, agent.sessionId, ensureIdentity(context), args.connections);
    },
  },
  {
    name: "eda_set_no_connect",
    description: "把指定引脚显式设为非连接（空脚必须设置，否则 DRC 无法区分漏接）；pins=[{designator,pin,noConnect?}]",
    inputSchema: {
      type: "object",
      properties: {
        pins: {
          type: "array",
          items: {
            type: "object",
            properties: {
              designator: { type: "string" },
              pin: { type: ["string", "number"] },
              noConnect: { type: "boolean" },
            },
            required: ["designator", "pin"],
          },
        },
      },
      required: ["pins"],
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      return setNoConnect(agent.bridge, agent.sessionId, ensureIdentity(context), args.pins);
    },
  },
  {
    name: "eda_repair_components",
    description: "扫描整页器件并修复空 Unique ID（canvas setState_UniqueId + done，编号取现有最大值+1）",
    inputSchema: noArgs,
    async run(agent) {
      const context = agent.requireContext();
      return repairComponents(agent.bridge, agent.sessionId, ensureIdentity(context), context.pageUuid);
    },
  },
  {
    name: "eda_swap_component",
    description: "换件：优先 replace（5% 外框容差+引脚号一致），被拒时自动 remove+add 并按共享引脚复原坐标；同步修复属性三件套",
    inputSchema: {
      type: "object",
      properties: {
        designator: { type: "string" },
        lcsc: { type: "string" },
        value: { type: "string" },
        name: { type: "string", description: "Name 表达式，缺省按 Value 有无选 ={Value} 或 ={Manufacturer Part}" },
      },
      required: ["designator", "lcsc"],
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      return swapComponent(agent.bridge, agent.sessionId, ensureIdentity(context), context.pageUuid, args);
    },
  },
  {
    name: "eda_read_schematic",
    description: "只读回读整页器件（位号/值/料号/封装/Unique ID/引脚坐标）与全部导线",
    inputSchema: noArgs,
    async run(agent) {
      const context = agent.requireContext();
      return readSchematic(agent.bridge, agent.sessionId, ensureIdentity(context), context.pageUuid);
    },
  },
  {
    name: "eda_gate_schematic",
    description: "原理图门禁：DRC/ERC 明细+布尔双查（warning 也算失败），Protel2 网表分组统计，通过后保存",
    inputSchema: noArgs,
    async run(agent) {
      const context = agent.requireContext();
      return schematicGate(agent.bridge, agent.sessionId, ensureIdentity(context), context.pageUuid);
    },
  },
  {
    name: "eda_gate_pcb",
    description: "PCB 门禁：checkDetailed 违例统计 + 零长度网络（未布线）检测",
    inputSchema: noArgs,
    async run(agent) {
      const context = agent.requireContext();
      if (!context.pcbUuid) throw new Error("NO_PCB");
      return pcbGate(agent.bridge, agent.sessionId, context.pcbUuid);
    },
  },
  {
    name: "eda_gate_full",
    description: "双零门禁：原理图 0 error 0 warning + PCB 0 violation 才返回 pass=true",
    inputSchema: noArgs,
    async run(agent) {
      const context = agent.requireContext();
      return fullGate(agent.bridge, agent.sessionId, context);
    },
  },
  {
    name: "eda_pcb_create",
    description: "在工程内创建 PCB（默认挂到第一块 Board），回读 parentBoardName 确认归属",
    inputSchema: {
      type: "object",
      properties: { boardName: { type: "string" } },
      additionalProperties: false,
    },
    async run(agent, args) {
      agent.requireContext();
      const created = await createPcb(agent.bridge, agent.sessionId, args);
      agent.context = await projectContext(agent.bridge, agent.sessionId);
      return created;
    },
  },
  {
    name: "eda_pcb_import",
    description: "把原理图变更强制导入 PCB（importChanges force），返回导入后器件列表",
    inputSchema: noArgs,
    async run(agent) {
      const context = agent.requireContext();
      if (!context.pcbUuid) throw new Error("NO_PCB");
      return importChanges(agent.bridge, agent.sessionId, context.pcbUuid);
    },
  },
  {
    name: "eda_pcb_outline",
    description: "改板框尺寸（mil，'L' 折线格式 + MathPolygon 对象；板框层必须已有折线）",
    inputSchema: {
      type: "object",
      properties: {
        widthMil: { type: "number" },
        heightMil: { type: "number" },
        originX: { type: "number" },
        originY: { type: "number" },
      },
      required: ["widthMil", "heightMil"],
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      if (!context.pcbUuid) throw new Error("NO_PCB");
      return setBoardOutline(agent.bridge, agent.sessionId, context.pcbUuid, args);
    },
  },
  {
    name: "eda_pcb_layout",
    description: "按位号批量布局（x/y/rotation/layer，mil），布局后自动做两两包围盒重叠检测",
    inputSchema: {
      type: "object",
      properties: {
        placements: {
          type: "array",
          items: {
            type: "object",
            properties: {
              designator: { type: "string" },
              x: { type: "number" },
              y: { type: "number" },
              rotation: { type: "number" },
              layer: { type: "number" },
            },
            required: ["designator", "x", "y"],
          },
        },
      },
      required: ["placements"],
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      if (!context.pcbUuid) throw new Error("NO_PCB");
      return layoutComponents(agent.bridge, agent.sessionId, context.pcbUuid, args.placements);
    },
  },
  {
    name: "eda_pcb_keepout",
    description: "给金属化槽等自动布线器不避让的区域加禁布区（boxes 为 mil 包围盒，margin 默认 3mil）",
    inputSchema: {
      type: "object",
      properties: {
        boxes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              minX: { type: "number" }, minY: { type: "number" },
              maxX: { type: "number" }, maxY: { type: "number" },
            },
            required: ["minX", "minY", "maxX", "maxY"],
          },
        },
        marginMil: { type: "number" },
        name: { type: "string" },
      },
      required: ["boxes"],
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      if (!context.pcbUuid) throw new Error("NO_PCB");
      return addKeepout(agent.bridge, agent.sessionId, context.pcbUuid, args);
    },
  },
  {
    name: "eda_pcb_route",
    description: "启动异步自动布线作业（ULTRA_FAST + 网络类线宽），wait=true 时轮询到终态；不要用阻塞版 autoRouting",
    inputSchema: {
      type: "object",
      properties: {
        netClasses: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              nets: { type: "array", items: { type: "string" } },
              width: { type: "number" },
              priority: { type: "number" },
            },
            required: ["name", "nets", "width"],
          },
        },
        mode: { type: "string", enum: ["REMOVE", "KEEP"] },
        wait: { type: "boolean" },
        maxWaitMs: { type: "number" },
      },
      required: ["netClasses"],
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      if (!context.pcbUuid) throw new Error("NO_PCB");
      const started = await startRouting(agent.bridge, agent.sessionId, context.pcbUuid, args);
      if (args.wait === false) return started;
      const final = await waitRouting(agent.bridge, agent.sessionId, started.jobId, { maxWaitMs: args.maxWaitMs || 600000 });
      return { jobId: started.jobId, final };
    },
  },
  {
    name: "eda_pcb_route_status",
    description: "查询自动布线作业状态（queued/running/completed/failed + progress）",
    inputSchema: {
      type: "object",
      properties: { jobId: { type: "string" } },
      required: ["jobId"],
      additionalProperties: false,
    },
    async run(agent, args) {
      agent.requireContext();
      return pollRouting(agent.bridge, agent.sessionId, args.jobId);
    },
  },
  {
    name: "eda_pcb_pours",
    description: "重灌铺铜；fitBoard=true 时先把铺铜边界缩到当前板框（铺铜不会随板框自动缩小）",
    inputSchema: {
      type: "object",
      properties: { fitBoard: { type: "boolean" } },
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      if (!context.pcbUuid) throw new Error("NO_PCB");
      return rebuildPours(agent.bridge, agent.sessionId, context.pcbUuid, args);
    },
  },
  {
    name: "eda_export_fab",
    description: "导出制造文件（Gerber zip / BOM xlsx / 坐标 csv / 板信息），写盘后逐个核验文件存在且非空",
    inputSchema: {
      type: "object",
      properties: {
        dir: { type: "string", description: "输出目录（必须在 EDA 允许的工程根内，且已存在）" },
        prefix: { type: "string", description: "文件名前缀" },
      },
      required: ["dir", "prefix"],
      additionalProperties: false,
    },
    async run(agent, args) {
      const context = agent.requireContext();
      if (!context.pcbUuid) throw new Error("NO_PCB");
      return exportFab(agent.bridge, agent.sessionId, context, args);
    },
  },
];

export function findTool(name) {
  return TOOL_DEFS.find((tool) => tool.name === name) || null;
}

export async function runTool(agent, name, args = {}) {
  const tool = findTool(name);
  if (!tool) throw new Error(`UNKNOWN_TOOL: ${name}`);
  return tool.run(agent, args);
}
