import { promises as fs } from "node:fs";
import path from "node:path";
import type { AppConfig } from "../config/loader.js";

export async function spoolAndAuditStatus(config: AppConfig): Promise<{
  ok: boolean;
  stateDir: string;
  logDir: string;
  shellSpoolBytes: number;
  searchSpoolBytes: number;
  auditLogBytes: number;
}> {
  async function directoryBytes(directory: string): Promise<number> {
    try {
      let total = 0;
      for (const entry of await fs.readdir(directory)) {
        const info = await fs.stat(path.join(directory, entry));
        if (info.isFile()) total += info.size;
      }
      return total;
    } catch {
      return 0;
    }
  }

  const stateDir = config.stateDir;
  const logDir = config.logDir;
  try {
    await fs.access(stateDir, fs.constants.W_OK);
    await fs.access(logDir, fs.constants.W_OK);
    return {
      ok: true,
      stateDir,
      logDir,
      shellSpoolBytes: await directoryBytes(path.join(stateDir, "shell")),
      searchSpoolBytes: await directoryBytes(path.join(stateDir, "search")),
      auditLogBytes: await directoryBytes(logDir)
    };
  } catch {
    return {
      ok: false,
      stateDir,
      logDir,
      shellSpoolBytes: await directoryBytes(path.join(stateDir, "shell")),
      searchSpoolBytes: await directoryBytes(path.join(stateDir, "search")),
      auditLogBytes: await directoryBytes(logDir)
    };
  }
}
