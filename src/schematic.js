import {
  identityPrelude, internalKeysPrelude, deviceFetchSnippet,
  doubleBarrierSnippet, pinSummarySnippet, CANVAS_OTHER_PROPERTY_EXCLUDE,
} from "./jslib.js";
import { activatePrelude } from "./context.js";

export async function addComponents(bridge, sessionId, identity, pageUuid, components) {
  const jobs = JSON.stringify(components);
  const code = `${identityPrelude(identity)}
${internalKeysPrelude()}
${pinSummarySnippet()}
${activatePrelude("sch", pageUuid)}
var jobs = ${jobs};
var added = [];
for (var job of jobs) {
  ${deviceFetchSnippet("job.lcsc")}
  var response = await eda.sch_SourcePrimitiveComponent.add({
    ...identity,
    libraryUuid: device.libraryUuid,
    name: device.name,
    x: job.x,
    y: job.y,
    designator: job.designator,
    rotation: job.rotation || 0,
    mirror: Boolean(job.mirror)
  });
  var primitiveId;
  var reused = false;
  if (response.ok) {
    primitiveId = response.value.primitiveId;
  } else if (response.error && response.error.code === 'DUPLICATE_DESIGNATOR') {
    var existing = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: job.designator });
    if (!existing.ok) throw new Error(job.designator + ' DUPLICATE_BUT_NOT_READABLE');
    var existingPart = existing.value.properties && existing.value.properties['Supplier Part'];
    if (existingPart !== supplierPart) throw new Error(job.designator + ' DUPLICATE_DESIGNATOR_DIFFERENT_PART: 现有=' + existingPart + ' 请求=' + supplierPart);
    primitiveId = existing.value.primitiveId;
    reused = true;
  } else {
    throw new Error(job.designator + ' ADD_FAILED: ' + JSON.stringify(response.error));
  }
  var got = await eda.sch_SourcePrimitiveComponent.get({ ...identity, primitiveId: primitiveId });
  if (!got.ok) throw new Error(job.designator + ' GET_AFTER_ADD_FAILED: ' + JSON.stringify(got.error));
  var props = got.value.properties || {};
  var libName = device.otherProperty && device.otherProperty.Name;
  if (job.value) props.Value = job.value;
  props.Name = libName || (props.Value ? '={Value}' : '={Manufacturer Part}');
  var libPropsForSource = device.otherProperty || {};
  for (var libKey of ['Manufacturer', 'Manufacturer Part', 'Supplier', 'Supplier Footprint', 'JLCPCB Part Class', 'LCSC Part Name', 'Datasheet']) {
    if (libPropsForSource[libKey] !== undefined) props[libKey] = libPropsForSource[libKey];
  }
  for (var key of internalKeys) delete props[key];
  var propsResponse = await eda.sch_SourcePrimitiveComponent.update({ ...identity, primitiveId: primitiveId, properties: props });
  if (!propsResponse.ok) throw new Error(job.designator + ' PROPS_FAILED: ' + JSON.stringify(propsResponse.error));
  await eda.sch_SourceDocument.waitForPersistReady({ projectId: identity.projectId, timeoutMs: 120000 });
  added.push({
    designator: job.designator,
    primitiveId: primitiveId,
    lcsc: supplierPart,
    manufacturerPart: device.name,
    reused: reused,
    device: device
  });
}
${doubleBarrierSnippet(identity.projectId)}
for (var item of added) {
  var device = item.device;
  var libProps = device.otherProperty || {};
  var otherProperty = {};
  for (var libKey in libProps) {
    if (${JSON.stringify(CANVAS_OTHER_PROPERTY_EXCLUDE)}.indexOf(libKey) === -1) otherProperty[libKey] = libProps[libKey];
  }
  var jobValue = null;
  for (var originalJob of jobs) { if (originalJob.designator === item.designator) jobValue = originalJob.value || null; }
  if (jobValue) otherProperty.Value = jobValue;
  try {
    await eda.sch_PrimitiveComponent.modify(item.primitiveId, {
      manufacturer: libProps.Manufacturer,
      manufacturerId: libProps['Manufacturer Part'],
      supplier: libProps.Supplier,
      supplierId: libProps['Supplier Part'],
      otherProperty: otherProperty
    });
    item.canvasSync = true;
  } catch (error) {
    item.canvasSync = false;
    item.canvasSyncNote = String(error && error.message || error);
  }
  var pins = await eda.sch_SourcePin.getGeometry({ ...identity, primitiveId: item.primitiveId });
  item.pins = summarizePins(pins);
  delete item.device;
}
${doubleBarrierSnippet(identity.projectId)}
return added;`;
  return bridge.invoke(sessionId, code, { timeoutMs: 300000 });
}

export async function wireNets(bridge, sessionId, identity, connections, { snapGrid = 5 } = {}) {
  const jobs = JSON.stringify(connections);
  const code = `${identityPrelude(identity)}
${pinSummarySnippet()}
var jobs = ${jobs};
var snapGrid = ${snapGrid};
function snap(value) { return Math.round(value / snapGrid) * snapGrid; }
var wired = [];
for (var job of jobs) {
  var got = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: job.designator });
  if (!got.ok) throw new Error(job.designator + ' NOT_FOUND: ' + JSON.stringify(got.error));
  var primitiveId = got.value.primitiveId;
  var pins = await eda.sch_SourcePin.getGeometry({ ...identity, primitiveId: primitiveId });
  if (!pins.ok) throw new Error(job.designator + ' PINS_FAILED: ' + JSON.stringify(pins.error));
  var pin = pins.value.find(function (item) { return String(item.pinNumber) === String(job.pin); });
  if (!pin) throw new Error(job.designator + '.' + job.pin + ' PIN_NOT_FOUND');
  var length = job.length || 15;
  var endX = pin.x;
  var endY = pin.y;
  var side = String(pin.side || '').toLowerCase();
  if (side === 'l') side = 'left';
  if (side === 'r') side = 'right';
  if (side === 't') side = 'top';
  if (side === 'b') side = 'bottom';
  if (job.dir === 'left' || (!job.dir && side === 'left')) endX = pin.x - length;
  else if (job.dir === 'right' || (!job.dir && side === 'right')) endX = pin.x + length;
  else if (job.dir === 'up' || (!job.dir && (side === 'top' || side === 'up'))) endY = pin.y - length;
  else if (job.dir === 'down' || (!job.dir && (side === 'bottom' || side === 'down'))) endY = pin.y + length;
  else if (side === 'right') endX = pin.x + length;
  else endX = pin.x - length;
  var line = [pin.x, pin.y, snap(endX), snap(endY)];
  var wireResponse = await eda.sch_SourcePrimitiveWire.add({ ...identity, line: line, net: job.net });
  if (!wireResponse.ok) throw new Error(job.net + ' WIRE_FAILED: ' + JSON.stringify(wireResponse.error));
  var labelResponse = await eda.sch_SourcePrimitiveAttribute.addNetLabel({ ...identity, net: job.net, x: line[2], y: line[3] });
  if (!labelResponse.ok) throw new Error(job.net + ' LABEL_FAILED: ' + JSON.stringify(labelResponse.error));
  wired.push({ designator: job.designator, pin: job.pin, net: job.net, line: line, wireId: wireResponse.value.primitiveId, labelId: labelResponse.value.primitiveId });
}
${doubleBarrierSnippet(identity.projectId)}
return wired;`;
  return bridge.invoke(sessionId, code, { timeoutMs: 300000 });
}

export async function setNoConnect(bridge, sessionId, identity, pins) {
  const jobs = JSON.stringify(pins);
  const code = `${identityPrelude(identity)}
var jobs = ${jobs};
var results = [];
for (var job of jobs) {
  var got = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: job.designator });
  if (!got.ok) throw new Error(job.designator + ' NOT_FOUND');
  var primitiveId = got.value.primitiveId;
  var pinList = await eda.sch_SourcePin.getGeometry({ ...identity, primitiveId: primitiveId });
  if (!pinList.ok) throw new Error(job.designator + ' PINS_FAILED');
  var pin = pinList.value.find(function (item) { return String(item.pinNumber) === String(job.pin); });
  if (!pin) throw new Error(job.designator + '.' + job.pin + ' PIN_NOT_FOUND');
  var response = await eda.sch_SourcePin.setNoConnect({ ...identity, primitiveId: primitiveId, pinId: pin.pinId, noConnect: job.noConnect !== false });
  if (!response.ok) throw new Error(job.designator + '.' + job.pin + ' NC_FAILED: ' + JSON.stringify(response.error));
  results.push({ designator: job.designator, pin: job.pin, pinId: pin.pinId, noConnect: job.noConnect !== false });
}
${doubleBarrierSnippet(identity.projectId)}
return results;`;
  return bridge.invoke(sessionId, code, { timeoutMs: 180000 });
}

export async function repairComponents(bridge, sessionId, identity, pageUuid) {
  const code = `${identityPrelude(identity)}
${internalKeysPrelude()}
${activatePrelude("sch", pageUuid)}
var region = { minX: -100000, minY: -100000, maxX: 100000, maxY: 100000 };
var elements = await eda.sch_Document.getElementsInRegion({ ...identity, region: region, types: ['Component'] });
var list = elements.ok ? elements.value : [];
var maxId = 0;
var repairs = [];
var needUniqueId = [];
for (var element of list) {
  var got = await eda.sch_SourcePrimitiveComponent.get({ ...identity, primitiveId: element.primitiveId });
  if (!got.ok) continue;
  var component = got.value;
  var uniqueId = (component.properties && component.properties['Unique ID']) || '';
  var match = uniqueId.match(/^gge(\\d+)$/);
  if (match) { var num = parseInt(match[1], 10); if (num > maxId) maxId = num; }
  else if (!uniqueId) needUniqueId.push({ designator: component.designator, primitiveId: element.primitiveId });
}
var next = maxId + 1;
for (var item of needUniqueId) {
  var canvas = await eda.sch_PrimitiveComponent.get(item.primitiveId);
  var newUniqueId = 'gge' + next;
  canvas.setState_UniqueId(newUniqueId);
  await canvas.done();
  repairs.push({ designator: item.designator, fix: 'UNIQUE_ID', value: newUniqueId });
  next += 1;
}
${doubleBarrierSnippet(identity.projectId)}
return { scanned: list.length, repaired: repairs };`;
  return bridge.invoke(sessionId, code, { timeoutMs: 300000 });
}

export async function swapComponent(bridge, sessionId, identity, pageUuid, { designator, lcsc, value = null, name = null }) {
  const code = `${identityPrelude(identity)}
${internalKeysPrelude()}
${pinSummarySnippet()}
${activatePrelude("sch", pageUuid)}
${deviceFetchSnippet(JSON.stringify(lcsc))}
var got = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: ${JSON.stringify(designator)} });
if (!got.ok) throw new Error('OLD_NOT_FOUND: ' + JSON.stringify(got.error));
var oldId = got.value.primitiveId;
var oldPins = await eda.sch_SourcePin.getGeometry({ ...identity, primitiveId: oldId });
var oldPinMap = {};
for (var pin of (oldPins.ok ? oldPins.value : [])) oldPinMap[String(pin.pinNumber)] = { x: pin.x, y: pin.y };
var replaceResponse = await eda.sch_SourcePrimitiveComponent.replace({ ...identity, primitiveId: oldId, libraryUuid: device.libraryUuid, name: device.name });
var method = 'replace';
var newId = oldId;
if (!replaceResponse.ok) {
  method = 'remove-add';
  var anchorX = got.value.x;
  var anchorY = got.value.y;
  var removed = await eda.sch_SourcePrimitiveComponent.remove({ ...identity, primitiveId: oldId });
  if (removed && removed.ok === false) throw new Error('REMOVE_FAILED: ' + JSON.stringify(removed.error));
  var addResponse = await eda.sch_SourcePrimitiveComponent.add({
    ...identity, libraryUuid: device.libraryUuid, name: device.name,
    x: anchorX, y: anchorY, designator: ${JSON.stringify(designator)},
    rotation: got.value.rotation, mirror: got.value.mirror
  });
  if (!addResponse.ok) throw new Error('RE_ADD_FAILED: ' + JSON.stringify(addResponse.error));
  newId = addResponse.value.primitiveId;
  var newPins = await eda.sch_SourcePin.getGeometry({ ...identity, primitiveId: newId });
  var firstShared = null;
  for (var newPin of (newPins.ok ? newPins.value : [])) {
    var oldPos = oldPinMap[String(newPin.pinNumber)];
    if (oldPos) { firstShared = { dx: oldPos.x - newPin.x, dy: oldPos.y - newPin.y }; break; }
  }
  if (firstShared && (firstShared.dx !== 0 || firstShared.dy !== 0)) {
    var moved = await eda.sch_SourcePrimitiveComponent.update({ ...identity, primitiveId: newId, x: anchorX + firstShared.dx, y: anchorY + firstShared.dy });
    if (!moved.ok) throw new Error('REALIGN_FAILED: ' + JSON.stringify(moved.error));
  }
}
var refreshed = await eda.sch_SourcePrimitiveComponent.get({ ...identity, primitiveId: newId });
var props = refreshed.value.properties || {};
props.Name = ${JSON.stringify(name)} || (props.Value ? '={Value}' : '={Manufacturer Part}');
if (${JSON.stringify(value)}) props.Value = ${JSON.stringify(value)};
var swapLibProps = device.otherProperty || {};
for (var swapKey of ['Manufacturer', 'Manufacturer Part', 'Supplier', 'Supplier Footprint', 'JLCPCB Part Class', 'LCSC Part Name', 'Datasheet']) {
  if (swapLibProps[swapKey] !== undefined) props[swapKey] = swapLibProps[swapKey];
}
for (var key of internalKeys) delete props[key];
var propsResponse = await eda.sch_SourcePrimitiveComponent.update({ ...identity, primitiveId: newId, properties: props });
if (!propsResponse.ok) throw new Error('PROPS_FAILED: ' + JSON.stringify(propsResponse.error));
await eda.sch_SourceDocument.waitForPersistReady({ projectId: identity.projectId, timeoutMs: 120000 });
var libProps = device.otherProperty || {};
var otherProperty = {};
for (var libKey in libProps) {
  if (${JSON.stringify(CANVAS_OTHER_PROPERTY_EXCLUDE)}.indexOf(libKey) === -1) otherProperty[libKey] = libProps[libKey];
}
if (${JSON.stringify(value)}) otherProperty.Value = ${JSON.stringify(value)};
var canvasSync = true;
var canvasSyncNote = null;
try {
  await eda.sch_PrimitiveComponent.modify(newId, {
    manufacturer: libProps.Manufacturer,
    manufacturerId: libProps['Manufacturer Part'],
    supplier: libProps.Supplier,
    supplierId: libProps['Supplier Part'],
    otherProperty: otherProperty
  });
} catch (error) {
  canvasSync = false;
  canvasSyncNote = String(error && error.message || error);
}
${doubleBarrierSnippet(identity.projectId)}
var finalPins = await eda.sch_SourcePin.getGeometry({ ...identity, primitiveId: newId });
return { designator: ${JSON.stringify(designator)}, method: method, primitiveId: newId, lcsc: supplierPart, canvasSync: canvasSync, canvasSyncNote: canvasSyncNote, pins: summarizePins(finalPins) };`;
  return bridge.invoke(sessionId, code, { timeoutMs: 300000 });
}

export async function readSchematic(bridge, sessionId, identity, pageUuid) {
  const code = `${identityPrelude(identity)}
${pinSummarySnippet()}
${activatePrelude("sch", pageUuid)}
var region = { minX: -100000, minY: -100000, maxX: 100000, maxY: 100000 };
var elements = await eda.sch_Document.getElementsInRegion({ ...identity, region: region, types: ['Component'] });
var components = [];
for (var element of (elements.ok ? elements.value : [])) {
  var got = await eda.sch_SourcePrimitiveComponent.get({ ...identity, primitiveId: element.primitiveId });
  if (!got.ok) continue;
  var component = got.value;
  var props = component.properties || {};
  var pins = await eda.sch_SourcePin.getGeometry({ ...identity, primitiveId: element.primitiveId });
  components.push({
    designator: component.designator,
    primitiveId: element.primitiveId,
    value: props.Value || null,
    name: props.Name || null,
    manufacturerPart: props['Manufacturer Part'] || null,
    supplierPart: props['Supplier Part'] || null,
    footprint: props['Supplier Footprint'] || props.Footprint || null,
    uniqueId: props['Unique ID'] || null,
    x: component.x, y: component.y, rotation: component.rotation, mirror: component.mirror,
    pins: summarizePins(pins)
  });
}
var wires = await eda.sch_PrimitiveWire.getAll();
return {
  components: components,
  wireCount: wires.length,
  wires: wires.map(function (wire) { return { primitiveId: wire.primitiveId, net: wire.net, line: wire.line }; })
};`;
  return bridge.invoke(sessionId, code, { timeoutMs: 180000 });
}
