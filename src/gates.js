import { identityPrelude, doubleBarrierSnippet } from "./jslib.js";
import { activatePrelude } from "./context.js";

export async function schematicGate(bridge, sessionId, identity, pageUuid) {
  const code = `${identityPrelude(identity)}
${activatePrelude("sch", pageUuid)}
var consistent = await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 60000 });
var items = await eda.sch_Drc.check(true, false, true);
var list = Array.isArray(items) ? items : [];
var passed = await eda.sch_Drc.check(true, false, false);
var byType = {};
for (var item of list) byType[item.type] = (byType[item.type] || 0) + 1;
var netlist = await eda.sch_Netlist.getNetlist('Protel2');
var nets = netlist ? (netlist.match(/\\(\\r\\n[\\s\\S]*?\\r\\n\\)/g) || []) : [];
var netNames = nets.map(function (group) {
  var lines = group.split(/\\r\\n/);
  return lines[1] ? lines[1].trim() : '';
});
var saved = await eda.sch_Document.save();
return {
  pass: Boolean(passed) && list.length === 0,
  passedFlag: Boolean(passed),
  total: list.length,
  byType: byType,
  items: list.slice(0, 50),
  netCount: nets.length,
  netNames: netNames,
  saved: Boolean(saved)
};`;
  const result = await bridge.invoke(sessionId, code, { timeoutMs: 180000 });
  return result;
}

export async function pcbGate(bridge, sessionId, pcbUuid) {
  const code = `${activatePrelude("pcb", pcbUuid)}
var drc = await eda.pcb_Drc.checkDetailed({ includeGroups: false });
var byType = {};
for (var violation of (drc.violations || [])) byType[violation.errorType] = (byType[violation.errorType] || 0) + 1;
var nets = await eda.pcb_Net.getAllNetsName();
var unrouted = [];
for (var net of (Array.isArray(nets) ? nets : [])) {
  var name = typeof net === 'string' ? net : (net.name || net.net || '');
  try {
    var length = await eda.pcb_Net.getNetLength(name);
    if (length === 0 || length === undefined) unrouted.push(name);
  } catch (error) { /* 某些网络无长度接口结果，跳过 */ }
}
return {
  pass: (drc.totalCount || 0) === 0 && drc.state !== 'FAILED',
  state: drc.state,
  totalCount: drc.totalCount || 0,
  byType: byType,
  violations: (drc.violations || []).slice(0, 50),
  netCount: Array.isArray(nets) ? nets.length : null,
  zeroLengthNets: unrouted
};`;
  return bridge.invoke(sessionId, code, { timeoutMs: 180000 });
}

export async function fullGate(bridge, sessionId, context) {
  const sch = context.identity
    ? await schematicGate(bridge, sessionId, context.identity, context.pageUuid)
    : { pass: false, error: "NO_SCHEMATIC_PAGE" };
  const pcb = context.pcbUuid
    ? await pcbGate(bridge, sessionId, context.pcbUuid)
    : { pass: false, error: "NO_PCB" };
  return { pass: Boolean(sch.pass && pcb.pass), schematic: sch, pcb };
}
