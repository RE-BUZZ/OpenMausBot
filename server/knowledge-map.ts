import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

import type { KnowledgeMap, KnowledgeMapEdge, KnowledgeMapNode } from "../shared/knowledge-map.ts";

export const KNOWLEDGE_MAP_LIMITS = { notes: 1_500, fileBytes: 256 * 1024, depth: 8 } as const;

const WIKILINK = /\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g;

/** The note names a Markdown text links to with [[wikilinks]], lowercased as Obsidian matches them. */
export function wikilinks(text: string): string[] {
  const names = new Set<string>();
  for (const [, target] of text.matchAll(WIKILINK)) {
    const name = basename(target!.trim()).replace(/\.md$/i, "").toLowerCase();
    if (name) names.add(name);
  }
  return [...names];
}

function readSmall(path: string): string | null {
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.size > KNOWLEDGE_MAP_LIMITS.fileBytes) return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** Markdown files under `root`, never through a link or into a dot folder (.git, .obsidian, .trash). */
function markdownFiles(root: string, limit: number): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    let names: string[];
    try {
      names = readdirSync(dir).sort();
    } catch {
      return;
    }
    for (const name of names) {
      if (found.length >= limit) return;
      if (name.startsWith(".")) continue;
      const full = join(dir, name);
      let info;
      try {
        info = lstatSync(full);
      } catch {
        continue;
      }
      if (info.isDirectory() && depth < KNOWLEDGE_MAP_LIMITS.depth) walk(full, depth + 1);
      else if (info.isFile() && name.toLowerCase().endsWith(".md")) found.push(full);
    }
  };
  walk(root, 0);
  return found;
}

export interface KnowledgeMapBot {
  id: string;
  name: string;
  /** The bot's memory files, as absolute paths with their label (MEMORY.md, memory/<topic>.md). */
  memory: Array<{ path: string; label: string }>;
}

/** Bots, their memory and the vault's notes as one graph. Labels and links only: no note's text leaves the server. */
export function buildKnowledgeMap(bots: readonly KnowledgeMapBot[], vault: string | null): KnowledgeMap {
  const nodes: KnowledgeMapNode[] = [];
  const edges: KnowledgeMapEdge[] = [];
  const pending: Array<{ from: string; links: string[] }> = [];
  const byName = new Map<string, string>();
  let budget: number = KNOWLEDGE_MAP_LIMITS.notes;

  for (const bot of bots) {
    const botNode = `bot:${bot.id}`;
    nodes.push({ id: botNode, kind: "bot", label: bot.name, botId: bot.id });
    for (const doc of bot.memory) {
      if (budget-- <= 0) break;
      const id = `memory:${bot.id}:${doc.label}`;
      nodes.push({ id, kind: "memory", label: doc.label.replace(/^memory\//, "").replace(/\.md$/, ""), botId: bot.id });
      edges.push({ source: botNode, target: id, kind: "owns" });
      const text = readSmall(doc.path);
      if (text) pending.push({ from: id, links: wikilinks(text) });
    }
  }

  let truncated = budget <= 0;
  if (vault) {
    const files = markdownFiles(vault, Math.max(0, budget));
    truncated ||= files.length >= budget;
    for (const file of files) {
      const rel = relative(vault, file).split(/[\\/]/).join("/");
      const name = basename(file).replace(/\.md$/i, "");
      const id = `note:${rel}`;
      nodes.push({ id, kind: "note", label: name, path: rel });
      if (!byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), id);
      const text = readSmall(file);
      if (text) pending.push({ from: id, links: wikilinks(text) });
    }
  }

  const seen = new Set<string>();
  for (const { from, links } of pending) {
    for (const name of links) {
      const to = byName.get(name);
      const key = `${from}>${to}`;
      if (!to || to === from || seen.has(key)) continue;
      seen.add(key);
      edges.push({ source: from, target: to, kind: "link" });
    }
  }
  return { nodes, edges, vault: vault !== null, truncated };
}
