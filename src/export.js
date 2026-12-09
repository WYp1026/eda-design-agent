import { stat } from "node:fs/promises";
import path from "node:path";
import { activatePrelude } from "./context.js";

export async function exportFab(bridge, sessionId, context, { dir, prefix }) {
  const normalizedDir = dir.replace(/\\/g, "/").replace(/\/?$/, "/");
  const code = `${activatePrelude("pcb", context.pcbUuid)}
var exportDir = __CLI__.args.dir;
var prefix = __CLI__.args.prefix;
var outputs = [];
var gerber = await eda.pcb_ManufactureData.getGerberFile(prefix + '_Gerber');
if (!gerber) throw new Error('GERBER_UNDEFINED');
outputs.push({ kind: 'gerber', file: prefix + '_Gerber.zip', saved: await eda.sys_FileSystem.saveFileToFileSystem(exportDir, gerber, prefix + '_Gerber.zip') });
var bom = await eda.pcb_ManufactureData.getBomFile(prefix + '_BOM', 'xlsx');
if (!bom) throw new Error('BOM_UNDEFINED');
outputs.push({ kind: 'bom', file: prefix + '_BOM.xlsx', saved: await eda.sys_FileSystem.saveFileToFileSystem(exportDir, bom, prefix + '_BOM.xlsx') });
var pnp = await eda.pcb_ManufactureData.getPickAndPlaceFile(prefix + '_PickAndPlace', 'csv', 'mm');
if (!pnp) throw new Error('PNP_UNDEFINED');
outputs.push({ kind: 'pnp', file: prefix + '_PickAndPlace.csv', saved: await eda.sys_FileSystem.saveFileToFileSystem(exportDir, pnp, prefix + '_PickAndPlace.csv') });
var info = await eda.pcb_ManufactureData.getPcbInfoFile(prefix + '_PcbInfo');
if (info) {
  outputs.push({ kind: 'pcbinfo', file: prefix + '_PcbInfo.txt', saved: await eda.sys_FileSystem.saveFileToFileSystem(exportDir, info, prefix + '_PcbInfo.txt') });
}
return { outputs: outputs };`;
  const result = await bridge.invoke(sessionId, code, {
    args: { dir: normalizedDir, prefix },
    timeoutMs: 300000,
  });
  const verified = [];
  for (const output of result.outputs) {
    const filePath = path.join(dir, output.file);
    let size = null;
    try {
      const info = await stat(filePath);
      size = info.size;
    } catch { /* 文件不存在，size 保持 null */ }
    verified.push({ ...output, path: filePath, diskSize: size, diskOk: size !== null && size > 0 });
  }
  return { dir, outputs: verified, allOk: verified.every((item) => item.saved && item.diskOk) };
}
