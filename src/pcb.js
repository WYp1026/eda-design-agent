import { activatePrelude } from "./context.js";

export async function createPcb(bridge, sessionId, { boardName = null } = {}) {
  const code = `var boards = await eda.dmt_Board.getAllBoardsInfo();
var boardName = __CLI__.args.boardName || (boards && boards.length ? boards[0].name : undefined);
var before = await eda.dmt_Pcb.getAllPcbsInfo();
var beforeUuids = (before || []).map(function (item) { return item.uuid; });
var pcbUuid = await eda.dmt_Pcb.createPcb(boardName);
await eda.dmt_Project.waitForReady();
await new Promise(function (resolve) { setTimeout(resolve, 1500); });
var after = await eda.dmt_Pcb.getAllPcbsInfo();
var created = (after || []).filter(function (item) { return beforeUuids.indexOf(item.uuid) === -1; });
if (!pcbUuid && created.length) pcbUuid = created[0].uuid;
if (!pcbUuid) throw new Error('CREATE_PCB_FAILED');
var info = await eda.dmt_Pcb.getPcbInfo(pcbUuid);
return { pcbUuid: pcbUuid, name: info && info.name, parentBoardName: info && info.parentBoardName, boards: (boards || []).map(function (board) { return board.name; }) };`;
  return bridge.invoke(sessionId, code, { args: { boardName }, timeoutMs: 60000 });
}

export async function importChanges(bridge, sessionId, pcbUuid) {
  const code = `${activatePrelude("pcb", pcbUuid)}
var imported = await eda.pcb_Document.importChanges(undefined, true);
await eda.dmt_Project.waitForReady();
var comps = await eda.pcb_PrimitiveComponent.getAll();
return {
  imported: imported,
  components: comps.map(function (comp) {
    return {
      primitiveId: comp.getState_PrimitiveId(),
      designator: comp.getState_Designator(),
      x: comp.getState_X(), y: comp.getState_Y(),
      rotation: comp.getState_Rotation(), layer: comp.getState_Layer()
    };
  })
};`;
  return bridge.invoke(sessionId, code, { timeoutMs: 180000 });
}

export async function setBoardOutline(bridge, sessionId, pcbUuid, { widthMil, heightMil, originX = 0, originY = 0 }) {
  const code = `${activatePrelude("pcb", pcbUuid)}
var widthMil = __CLI__.args.widthMil;
var heightMil = __CLI__.args.heightMil;
var originX = __CLI__.args.originX;
var originY = __CLI__.args.originY;
var outlineIds = await eda.pcb_PrimitivePolyline.getAllPrimitiveId();
var boardLayerIds = [];
for (var outlineId of (Array.isArray(outlineIds) ? outlineIds : [])) {
  var polyline = await eda.pcb_PrimitivePolyline.get(outlineId);
  if (polyline && polyline.getState_Layer && polyline.getState_Layer() === 11) boardLayerIds.push(outlineId);
}
var points = [originX, originY, 'L', originX, originY + heightMil, originX + widthMil, originY + heightMil, originX + widthMil, originY, originX, originY];
var results = [];
if (boardLayerIds.length) {
  var polygon = eda.pcb_MathPolygon.createPolygon(points);
  await eda.pcb_PrimitivePolyline.modify(boardLayerIds[0], { polygon: polygon });
  results.push({ action: 'modify', primitiveId: boardLayerIds[0] });
  for (var extra = 1; extra < boardLayerIds.length; extra++) {
    await eda.pcb_PrimitivePolyline.delete([boardLayerIds[extra]]);
    results.push({ action: 'delete-extra', primitiveId: boardLayerIds[extra] });
  }
} else {
  var polygon = eda.pcb_MathPolygon.createPolygon(points);
  var created = await eda.pcb_PrimitivePolyline.create('', 11, polygon, 10, false);
  boardLayerIds.push(created.getState_PrimitiveId());
  results.push({ action: 'create', primitiveId: created.getState_PrimitiveId() });
}
var bbox = await eda.pcb_Primitive.getPrimitivesBBox([boardLayerIds[0]]);
return { results: results, bbox: bbox };`;
  return bridge.invoke(sessionId, code, {
    args: { widthMil, heightMil, originX, originY },
    timeoutMs: 120000,
  });
}

export async function layoutComponents(bridge, sessionId, pcbUuid, placements) {
  const jobs = JSON.stringify(placements);
  const code = `${activatePrelude("pcb", pcbUuid)}
var jobs = ${jobs};
var comps = await eda.pcb_PrimitiveComponent.getAll();
var byDesignator = {};
for (var comp of comps) byDesignator[comp.getState_Designator()] = comp;
var results = [];
for (var job of jobs) {
  var target = byDesignator[job.designator];
  if (!target) throw new Error(job.designator + ' PCB_COMPONENT_NOT_FOUND');
  var options = { x: job.x, y: job.y };
  if (job.rotation !== undefined) options.rotation = job.rotation;
  if (job.layer !== undefined) options.layer = job.layer;
  await eda.pcb_PrimitiveComponent.modify(target.getState_PrimitiveId(), options);
  results.push({ designator: job.designator, x: job.x, y: job.y, rotation: job.rotation });
}
var ids = comps.map(function (comp) { return comp.getState_PrimitiveId(); });
var boxes = [];
for (var comp2 of comps) {
  var bbox = await eda.pcb_Primitive.getPrimitivesBBox([comp2.getState_PrimitiveId()]);
  boxes.push({ designator: comp2.getState_Designator(), bbox: bbox });
}
var overlaps = [];
for (var left = 0; left < boxes.length; left++) {
  for (var right = left + 1; right < boxes.length; right++) {
    var boxA = boxes[left].bbox;
    var boxB = boxes[right].bbox;
    if (!boxA || !boxB) continue;
    if (boxA.minX < boxB.maxX && boxB.minX < boxA.maxX && boxA.minY < boxB.maxY && boxB.minY < boxA.maxY) {
      overlaps.push([boxes[left].designator, boxes[right].designator]);
    }
  }
}
return { placed: results, overlaps: overlaps };`;
  return bridge.invoke(sessionId, code, { timeoutMs: 300000 });
}

export async function addKeepout(bridge, sessionId, pcbUuid, { boxes, marginMil = 3, name = "Agent_Keepout" }) {
  const code = `${activatePrelude("pcb", pcbUuid)}
var boxes = __CLI__.args.boxes;
var margin = __CLI__.args.marginMil;
var name = __CLI__.args.name;
var regions = [];
for (var box of boxes) {
  var minX = box.minX - margin;
  var minY = box.minY - margin;
  var width = box.maxX - box.minX + margin * 2;
  var height = box.maxY - box.minY + margin * 2;
  var polygon = eda.pcb_MathPolygon.createPolygon([minX, minY, 'L', minX, minY + height, minX + width, minY + height, minX + width, minY, minX, minY]);
  var region = await eda.pcb_PrimitiveRegion.create(12, polygon, [5], name, 5, false);
  regions.push(region.getState_PrimitiveId());
}
return { regions: regions };`;
  return bridge.invoke(sessionId, code, {
    args: { boxes, marginMil, name },
    timeoutMs: 120000,
  });
}

export async function startRouting(bridge, sessionId, pcbUuid, { netClasses, mode = "REMOVE", layers = null }) {
  const layerConfig = layers || [{ id: 1, dir: "H" }, { id: 2, dir: "V" }];
  const code = `${activatePrelude("pcb", pcbUuid)}
var netClasses = __CLI__.args.netClasses;
var mode = __CLI__.args.mode;
var layers = __CLI__.args.layers;
var job = await eda.pcb_Document.startAutoRouting({
  optimization: EPCB_AutoRoutingOptimization.ULTRA_FAST,
  existingPrimitiveMode: mode === 'KEEP' ? EPCB_AutoRoutingExistingPrimitiveMode.KEEP : EPCB_AutoRoutingExistingPrimitiveMode.REMOVE,
  engineConfig: { layers: layers, classes: netClasses }
});
var status = await eda.pcb_Document.getAutoJobStatus(job.jobId);
return { jobId: job.jobId, status: status };`;
  return bridge.invoke(sessionId, code, {
    args: { netClasses, mode, layers: layerConfig },
    timeoutMs: 120000,
  });
}

export async function pollRouting(bridge, sessionId, jobId) {
  const code = `var status = await eda.pcb_Document.getAutoJobStatus(__CLI__.args.jobId);
return status;`;
  return bridge.invoke(sessionId, code, { args: { jobId }, timeoutMs: 30000 });
}

export async function waitRouting(bridge, sessionId, jobId, { pollMs = 3000, maxWaitMs = 600000 } = {}) {
  const deadline = Date.now() + maxWaitMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await pollRouting(bridge, sessionId, jobId);
    if (!last) throw new Error(`ROUTING_JOB_LOST: ${jobId}`);
    if (last.state === "completed") return last;
    if (last.state === "failed" || last.state === "canceled") {
      throw new Error(`ROUTING_${String(last.state).toUpperCase()}: ${last.error?.code || ""} ${last.error?.message || ""}`);
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  throw new Error(`ROUTING_WAIT_TIMEOUT: jobId=${jobId} lastState=${last?.state} progress=${last?.progress}`);
}

export async function rebuildPours(bridge, sessionId, pcbUuid, { fitBoard = false } = {}) {
  const code = `${activatePrelude("pcb", pcbUuid)}
var fitBoard = __CLI__.args.fitBoard;
var modified = [];
if (fitBoard) {
  var outlineIds = await eda.pcb_PrimitivePolyline.getAllPrimitiveId();
  var boardPolyline = null;
  for (var outlineId of (Array.isArray(outlineIds) ? outlineIds : [])) {
    var polyline = await eda.pcb_PrimitivePolyline.get(outlineId);
    if (polyline && polyline.getState_Layer && polyline.getState_Layer() === 11) { boardPolyline = polyline; break; }
  }
  if (boardPolyline) {
    var boardBox = await eda.pcb_Primitive.getPrimitivesBBox([boardPolyline.getState_PrimitiveId()]);
    var pourIds = await eda.pcb_PrimitivePour.getAllPrimitiveId();
    for (var pourId of (Array.isArray(pourIds) ? pourIds : [])) {
      var polygon = eda.pcb_MathPolygon.createPolygon([boardBox.minX, boardBox.minY, 'L', boardBox.minX, boardBox.maxY, boardBox.maxX, boardBox.maxY, boardBox.maxX, boardBox.minY, boardBox.minX, boardBox.minY]);
      await eda.pcb_PrimitivePour.modify(pourId, { complexPolygon: polygon });
      modified.push(pourId);
    }
  }
}
await eda.pcb_PrimitivePour.rebuildAllCopperRegions();
var pouredIds = await eda.pcb_PrimitivePoured.getAllPrimitiveId();
return { modified: modified, pouredCount: Array.isArray(pouredIds) ? pouredIds.length : null };`;
  return bridge.invoke(sessionId, code, { args: { fitBoard }, timeoutMs: 180000 });
}
