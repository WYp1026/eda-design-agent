export async function projectContext(bridge, sessionId) {
  const code = `
var info = null;
for (var attempt = 0; attempt < 60; attempt++) {
  info = await eda.dmt_Project.getCurrentProjectInfo();
  if (info) break;
  await new Promise(function (resolve) { setTimeout(resolve, 200); });
}
if (!info) throw new Error('PROJECT_NOT_OPEN');
var schematics = (info.data || []).filter(function (item) { return item.itemType === 'Schematic'; });
var pcbs = (info.data || []).filter(function (item) { return item.itemType === 'PCB'; });
var boards = (info.data || []).filter(function (item) { return item.itemType === 'Board'; });
if (!schematics.length) {
  var allSchematics = await eda.dmt_Schematic.getAllSchematicsInfo();
  for (var schematicItem of (allSchematics || [])) schematics.push(schematicItem);
}
if (!pcbs.length) {
  var pcbInfos = await eda.dmt_Pcb.getAllPcbsInfo();
  for (var pcbInfo of (pcbInfos || [])) pcbs.push({ uuid: pcbInfo.uuid, name: pcbInfo.name });
}
var firstPage = null;
var firstSchematic = null;
for (var schematic of schematics) {
  if (schematic.page && schematic.page.length) { firstSchematic = schematic; firstPage = schematic.page[0]; break; }
}
return {
  projectUuid: info.uuid,
  friendlyName: info.friendlyName,
  projectName: info.name,
  schematicCount: schematics.length,
  pcbCount: pcbs.length,
  boardCount: boards.length,
  schematics: schematics.map(function (item) {
    return { uuid: item.uuid, name: item.name, pages: (item.page || []).map(function (page) { return { uuid: page.uuid, name: page.name }; }) };
  }),
  pcbs: pcbs.map(function (item) { return { uuid: item.uuid, name: item.name }; }),
  identity: firstPage ? { projectId: info.uuid, schematicName: firstSchematic.name, pageName: firstPage.name } : null,
  pageUuid: firstPage ? firstPage.uuid : null,
  pcbUuid: pcbs.length ? pcbs[0].uuid : null
};`;
  return bridge.invoke(sessionId, code, { timeoutMs: 60000 });
}

export function ensureIdentity(context) {
  if (!context.identity) throw new Error("NO_SCHEMATIC_PAGE: 工程没有可用的原理图图页");
  return context.identity;
}

export function activatePrelude(tabKind, uuid) {
  const label = tabKind === "pcb" ? "PCB" : "原理图";
  return `var tabId = await eda.dmt_EditorControl.openDocument(${JSON.stringify(uuid)});
if (!tabId) throw new Error('OPEN_DOC_FAILED: ${label}');
var ready = await eda.dmt_EditorControl.waitForDocumentReady(tabId, 60000);
var activated = await eda.dmt_EditorControl.activateDocument(tabId);
if (!ready || !activated) throw new Error('DOC_NOT_READY: ${label}');`;
}

export async function newProject(bridge, sessionId, { friendlyName, projectName = null, description = "" }) {
  const code = `
var args = __CLI__.args;
var uuid = await eda.dmt_Project.createProject(args.friendlyName, args.projectName || undefined, undefined, undefined, args.description || '');
var knownUuid = uuid || null;
if (!knownUuid) {
  var projectsRoot = null;
  try {
    var roots = await eda.sys_FileSystem.getProjectsPaths();
    projectsRoot = Array.isArray(roots) ? roots[0] : roots;
  } catch (error) { projectsRoot = null; }
  return {
    projectUuid: null,
    friendlyName: args.friendlyName,
    createdOnDisk: true,
    note: 'CREATE_RETURNED_UNDEFINED: HALF_OFFLINE 下 createProject 落盘但返回 undefined；用 open --path 打开新工程后 attach',
    expectedPath: projectsRoot ? String(projectsRoot).replace(/\\\\/g, '/').replace(/\\/?$/, '/') + args.friendlyName + '/' + (args.projectName || args.friendlyName) + '.eprj3' : null
  };
}
await new Promise(function (resolve) { setTimeout(resolve, 1500); });
var brief = await eda.dmt_Project.getProjectInfo(knownUuid);
return { projectUuid: knownUuid, friendlyName: brief && brief.friendlyName, name: brief && brief.name };`;
  const created = await bridge.invoke(sessionId, code, {
    args: { friendlyName, projectName, description },
    timeoutMs: 60000,
  });
  if (!created.projectUuid) return created;
  const schematicCode = `
var schematicUuid = await eda.dmt_Schematic.createSchematic();
if (!schematicUuid) throw new Error('CREATE_SCHEMATIC_FAILED');
if (!(await eda.dmt_Project.waitForReady())) throw new Error('PROJECT_TREE_NOT_READY');
var pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
var own = pages.filter(function (page) { return page.parentSchematicUuid === schematicUuid; });
return { schematicUuid: schematicUuid, pages: own.map(function (page) { return { uuid: page.uuid, name: page.name }; }) };`;
  const schematic = await bridge.invoke(sessionId, schematicCode, { timeoutMs: 60000 });
  return { ...created, ...schematic };
}
