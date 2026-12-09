import { summarizeDeviceSnippet } from "./jslib.js";

export async function lookupParts(bridge, sessionId, lcscCodes) {
  const code = `${summarizeDeviceSnippet()}
var codes = __CLI__.args.codes;
var results = [];
for (var lcsc of codes) {
  try {
    var device = await eda.lib_Device.getByLcscIds(lcsc);
    if (!device || !device.libraryUuid) {
      results.push({ lcsc: lcsc, valid: false, reason: 'NOT_FOUND' });
      continue;
    }
    var summary = summarizeDevice(device);
    summary.valid = Boolean(summary.lcsc);
    if (!summary.valid) summary.reason = 'NO_SUPPLIER_PART';
    if (summary.valid && /^C99\\d{6,}$/.test(summary.lcsc)) { summary.valid = false; summary.reason = 'PSEUDO_C99_PART'; }
    results.push(summary);
  } catch (error) {
    results.push({ lcsc: lcsc, valid: false, reason: String(error && error.message || error) });
  }
}
return results;`;
  return bridge.invoke(sessionId, code, { args: { codes: lcscCodes }, timeoutMs: 120000 });
}

export async function searchParts(bridge, sessionId, queries, { limit = 5 } = {}) {
  const code = `${summarizeDeviceSnippet()}
var queries = __CLI__.args.queries;
var groups = [];
var batchQueries = queries.filter(function (query) { return Boolean(query.wd); });
if (batchQueries.length) {
  var batchGroups = null;
  try {
    batchGroups = await eda.lib_Device.batchSearchDevices({
      queries: batchQueries.map(function (query) { return { wd: query.wd, limit: query.limit || 5 }; })
    });
  } catch (error) {
    batchGroups = null;
  }
  if (!batchGroups) {
    for (var failedQuery of batchQueries) {
      var fallbackItems = [];
      try {
        fallbackItems = await eda.lib_Device.search(failedQuery.wd, undefined, undefined, undefined, failedQuery.limit || 5, 1);
      } catch (error) {
        fallbackItems = [];
      }
      groups.push({
        query: failedQuery,
        backend: 'search-fallback',
        items: (fallbackItems || []).map(function (item) {
          var summary = summarizeDevice(item);
          summary.valid = Boolean(summary.lcsc) && !/^C99\\d{6,}$/.test(summary.lcsc);
          if (!summary.valid) summary.reason = summary.lcsc ? 'PSEUDO_C99_PART' : 'NO_SUPPLIER_PART';
          return summary;
        })
      });
    }
    batchQueries = [];
  }
  for (var wd of batchQueries) {
    var group = (batchGroups || []).find(function (item) { return item.wd === wd.wd; });
    var devices = group ? group.devices : [];
    groups.push({
      query: wd,
      total: group ? group.total : 0,
      items: (devices || []).map(function (device) {
        var props = device.otherProperty || {};
        var lcsc = props['Supplier Part'] || null;
        var valid = Boolean(lcsc) && !/^C99\\d{6,}$/.test(lcsc);
        return {
          lcsc: lcsc,
          manufacturerPart: device.displayTitle || device.name || null,
          manufacturer: props['Manufacturer'] || null,
          footprint: device.footprint ? device.footprint.displayTitle : (props['Supplier Footprint'] || null),
          partClass: props['JLCPCB Part Class'] || null,
          description: (device.description || '').slice(0, 80),
          valid: valid,
          reason: valid ? undefined : (lcsc ? 'PSEUDO_C99_PART' : 'NO_SUPPLIER_PART')
        };
      })
    });
  }
}
for (var query of queries) {
  if (query.wd) continue;
  var items = [];
  try {
    items = await eda.lib_Device.searchByProperties(query.properties, undefined, undefined, undefined, query.limit || 5, 1);
  } catch (error) {
    groups.push({ query: query, error: String(error && error.message || error), items: [] });
    continue;
  }
  groups.push({
    query: query,
    items: (items || []).map(function (item) {
      var summary = summarizeDevice(item);
      summary.valid = Boolean(summary.lcsc);
      if (summary.valid && /^C99\\d{6,}$/.test(summary.lcsc)) { summary.valid = false; summary.reason = 'PSEUDO_C99_PART'; }
      return summary;
    })
  });
}
return groups;`;
  const normalized = queries.map((query) => typeof query === "string" ? { properties: { name: query }, limit } : { limit, ...query });
  return bridge.invoke(sessionId, code, { args: { queries: normalized }, timeoutMs: 180000 });
}
