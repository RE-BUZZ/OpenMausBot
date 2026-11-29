// GET /api/knowledge-map: the bots, their memory and the Obsidian vault's notes as a graph, for the map view.

export type KnowledgeMapNodeKind = "bot" | "memory" | "note";

export interface KnowledgeMapNode {
  id: string;
  kind: KnowledgeMapNodeKind;
  label: string;
  /** The bot a bot or memory node belongs to. */
  botId?: string;
  /** A note's path inside the vault. */
  path?: string;
}

/** "owns": a bot and one of its memory files; "link": a [[wikilink]] from one note or memory file to a vault note. */
export interface KnowledgeMapEdge {
  source: string;
  target: string;
  kind: "owns" | "link";
}

export interface KnowledgeMap {
  nodes: KnowledgeMapNode[];
  edges: KnowledgeMapEdge[];
  /** An Obsidian vault is set up and was read. */
  vault: boolean;
  /** More notes than the map holds: the rest were left out. */
  truncated: boolean;
}

/** GET /api/obsidian: whether the vault is set up and how its last sync went. */
export interface ObsidianVaultWire {
  configured: boolean;
  repo: string | null;
  branch: string;
  state: "off" | "cloning" | "ready" | "syncing" | "failed";
  lastSyncAt: number | null;
  lastError: string | null;
}
