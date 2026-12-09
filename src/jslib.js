export const INTERNAL_PROPERTY_KEYS = [
  "Symbol", "SymbolName", "Device", "DeviceName", "Devices",
  "Footprint", "FootprintName", "Footprints", "Unique ID",
];

export const CANVAS_OTHER_PROPERTY_EXCLUDE = ["Symbol", "Designator", "Footprint", "3D Model", "Name"];

export function identityPrelude(identity) {
  return `var identity = ${JSON.stringify(identity)};`;
}

export function internalKeysPrelude() {
  return `var internalKeys = ${JSON.stringify(INTERNAL_PROPERTY_KEYS)};`;
}

export function deviceFetchSnippet(lcscExpression) {
  return `var device = await eda.lib_Device.getByLcscIds(${lcscExpression});
if (!device || !device.libraryUuid || !device.name) throw new Error('PART_NOT_FOUND: ' + (${lcscExpression}));
var supplierPart = device.otherProperty && device.otherProperty['Supplier Part'];
if (!supplierPart) throw new Error('FAKE_PART_NO_SUPPLIER: ' + (${lcscExpression}));
if (/^C99\\d{6,}$/.test(supplierPart)) throw new Error('PSEUDO_C99_PART: ' + supplierPart);
if (!device.otherProperty['Manufacturer Part']) {
  var enriched = await eda.lib_Device.searchByProperties({ supplierId: supplierPart }, undefined, undefined, undefined, 5, 1);
  for (var candidate of (enriched || [])) {
    if (candidate.otherProperty && candidate.otherProperty['Manufacturer Part']) {
      device = {
        libraryUuid: device.libraryUuid,
        name: candidate.name || device.name,
        otherProperty: candidate.otherProperty,
        description: candidate.description || device.description
      };
      break;
    }
  }
}`;
}

export function doubleBarrierSnippet(projectId, timeoutMs = 120000) {
  return `var persistReady = await eda.sch_SourceDocument.waitForPersistReady({ projectId: ${JSON.stringify(projectId)}, timeoutMs: ${timeoutMs} });
if (persistReady && persistReady.ok === false) throw new Error('PERSIST_BARRIER_FAILED: ' + JSON.stringify(persistReady.error || persistReady));
var consistent = await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: ${timeoutMs} });
if (consistent && consistent.ok === false && consistent.timeout !== true) throw new Error('CONSISTENCY_BARRIER_FAILED: ' + JSON.stringify(consistent));`;
}

export function summarizeDeviceSnippet() {
  return `function summarizeDevice(device) {
  var props = device.otherProperty || {};
  return {
    lcsc: props['Supplier Part'] || null,
    manufacturerPart: device.name,
    manufacturer: props['Manufacturer'] || null,
    footprint: props['Supplier Footprint'] || props['Footprint'] || null,
    partClass: props['JLCPCB Part Class'] || null,
    libraryUuid: device.libraryUuid,
    description: (device.description || '').slice(0, 80)
  };
}`;
}

export function pinSummarySnippet() {
  return `function summarizePins(pins) {
  return (pins.ok ? pins.value : []).map(function (pin) {
    return { pinId: pin.pinId, pinNumber: pin.pinNumber, pinName: pin.pinName, x: pin.x, y: pin.y, side: pin.side };
  });
}`;
}
