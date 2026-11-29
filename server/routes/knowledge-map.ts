import { buildKnowledgeMap, type KnowledgeMapBot } from "../knowledge-map.ts";
import { memoryOverview, resolveMemoryPath, MEMORY_INDEX } from "../memory-store.ts";
import type { ObsidianVault } from "../obsidian-vault.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { ObsidianVaultWire } from "../../shared/knowledge-map.ts";
import { PASS, type RouteHandler } from "./table.ts";

export const KNOWLEDGE_MAP_PATH = "/api/knowledge-map";
export const OBSIDIAN_PATH = "/api/obsidian";
export const OBSIDIAN_SYNC_PATH = "/api/obsidian/sync";

export interface KnowledgeMapRouteDeps {
  /** The bots this caller may see. */
  bots(auth: RequestAuth): Array<{ id: string; name: string }>;
  vault: ObsidianVault;
}

function memoryOf(botId: string): KnowledgeMapBot["memory"] {
  try {
    const overview = memoryOverview(botId);
    const docs = [{ path: resolveMemoryPath(botId, MEMORY_INDEX), label: MEMORY_INDEX }];
    for (const topic of overview.topics) docs.push({ path: resolveMemoryPath(botId, topic.path), label: topic.path });
    return docs;
  } catch {
    return [];
  }
}

function wire(vault: ObsidianVault): ObsidianVaultWire {
  const { configured, repo, branch, state, lastSyncAt, lastError } = vault.status();
  return { configured, repo, branch, state, lastSyncAt, lastError };
}

export function createKnowledgeMapRoutes(deps: KnowledgeMapRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json }) => {
    if (path === KNOWLEDGE_MAP_PATH) {
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      res.setHeader("Cache-Control", "no-store");
      const bots = deps.bots(auth).map((bot) => ({ ...bot, memory: memoryOf(bot.id) }));
      return json(res, 200, buildKnowledgeMap(bots, deps.vault.folder()));
    }
    if (path === OBSIDIAN_PATH) {
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      return json(res, 200, wire(deps.vault));
    }
    if (path === OBSIDIAN_SYNC_PATH) {
      if (method !== "POST") return json(res, 405, { error: "method not allowed" });
      if (!auth.scopes.includes("admin") || (auth.kind === "loopback" && auth.trust === "service")) {
        return json(res, 403, { error: "Only the owner can sync the Obsidian vault." });
      }
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      if (!deps.vault.status().configured) return json(res, 409, { error: "Set OMB_OBSIDIAN_REPO on the server first." });
      await deps.vault.sync();
      return json(res, 200, wire(deps.vault));
    }
    return PASS;
  };
}
