import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { intlLocale, t } from "@/lib/i18n";
import { useShowThreads } from "@/lib/thread-preferences";
import { api, openBot, useStore } from "@/state/store";
import type { KnowledgeMap as KnowledgeMapData, KnowledgeMapNode, ObsidianVaultWire } from "../../shared/knowledge-map";

interface Point { node: KnowledgeMapNode; x: number; y: number; vx: number; vy: number; degree: number }

const RADIUS: Record<KnowledgeMapNode["kind"], number> = { bot: 9, memory: 4.5, note: 3.5 };

/** A few hundred steps of a plain force layout: every node pushes the others away, every edge pulls its two ends in. */
export function layoutGraph(map: KnowledgeMapData, steps = 300): Point[] {
  const index = new Map<string, number>();
  const points: Point[] = map.nodes.map((node, i) => {
    index.set(node.id, i);
    const angle = i * 2.399963;
    const r = 12 * Math.sqrt(i + 1);
    return { node, x: Math.cos(angle) * r, y: Math.sin(angle) * r, vx: 0, vy: 0, degree: 0 };
  });
  const links = map.edges.flatMap((edge) => {
    const a = index.get(edge.source), b = index.get(edge.target);
    if (a === undefined || b === undefined) return [];
    points[a]!.degree++;
    points[b]!.degree++;
    return [[a, b, edge.kind === "owns" ? 30 : 60] as const];
  });
  for (let step = 0; step < steps; step++) {
    const cool = 1 - step / steps;
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      for (let j = i + 1; j < points.length; j++) {
        const q = points[j]!;
        const dx = p.x - q.x, dy = p.y - q.y;
        const d2 = Math.max(dx * dx + dy * dy, 25);
        if (d2 > 90_000) continue;
        const f = 400 / d2;
        p.vx += dx * f; p.vy += dy * f; q.vx -= dx * f; q.vy -= dy * f;
      }
      p.vx -= p.x * 0.004; p.vy -= p.y * 0.004;
    }
    for (const [a, b, length] of links) {
      const p = points[a]!, q = points[b]!;
      const dx = q.x - p.x, dy = q.y - p.y;
      const d = Math.max(Math.hypot(dx, dy), 1);
      const f = ((d - length) / d) * 0.05;
      p.vx += dx * f; p.vy += dy * f; q.vx -= dx * f; q.vy -= dy * f;
    }
    for (const p of points) {
      p.x += Math.max(-20, Math.min(20, p.vx)) * cool;
      p.y += Math.max(-20, Math.min(20, p.vy)) * cool;
      p.vx *= 0.6; p.vy *= 0.6;
    }
  }
  return points;
}

function cssColor(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function VaultStatus({ vault, onSynced }: { vault: ObsidianVaultWire | null; onSynced: () => void }) {
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!vault) return null;
  if (!vault.configured) return <p className="text-[12px] text-ink-secondary">{t("canvas.knowledge.noVault")}</p>;
  const sync = async () => {
    setSyncing(true);
    setError(null);
    try {
      await api("/api/obsidian/sync", { method: "POST", body: "{}", timeoutMs: 180_000 });
      onSynced();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSyncing(false);
    }
  };
  const when = vault.lastSyncAt ? new Date(vault.lastSyncAt).toLocaleTimeString(intlLocale(), { hour: "numeric", minute: "2-digit" }) : null;
  return (
    <div className="flex flex-wrap items-center gap-3 text-[12px] text-ink-secondary">
      <span>{vault.repo}</span>
      <span className={vault.state === "failed" ? "text-danger" : undefined}>
        {vault.state === "failed" ? t("canvas.knowledge.failed", { error: vault.lastError ?? "" }) : when ? t("canvas.knowledge.synced", { time: when }) : t("canvas.knowledge.syncing")}
      </span>
      <button type="button" className="ui-button" disabled={syncing} onClick={() => void sync()}>
        {syncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{t("canvas.knowledge.sync")}
      </button>
      {error && <span role="alert" className="text-danger">{error}</span>}
    </div>
  );
}

/** The bots, their memory and the Obsidian vault's notes as one map, in the style of Obsidian's graph view. */
export function KnowledgeMap() {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const [map, setMap] = useState<KnowledgeMapData | null>(null);
  const [vault, setVault] = useState<ObsidianVaultWire | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef({ x: 0, y: 0, scale: 1 });
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const [graph, status] = await Promise.all([api<KnowledgeMapData>("/api/knowledge-map"), api<ObsidianVaultWire>("/api/obsidian")]);
      setMap(graph);
      setVault(status);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const points = useMemo(() => (map ? layoutGraph(map) : []), [map]);
  const byId = useMemo(() => new Map(points.map((p) => [p.node.id, p])), [points]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !map) return;
    const ratio = window.devicePixelRatio || 1;
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const { x: ox, y: oy, scale } = view.current;
    const at = (p: Point) => [width / 2 + (p.x + ox) * scale, height / 2 + (p.y + oy) * scale] as const;
    const ink = cssColor("--color-ink", "#111"), hairline = cssColor("--color-hairline", "#ccc"), accent = cssColor("--color-accent", "#111");
    const linked = hover ? new Set(map.edges.flatMap((e) => (e.source === hover.node.id ? [e.target] : e.target === hover.node.id ? [e.source] : []))) : null;
    ctx.lineWidth = 1;
    for (const edge of map.edges) {
      const a = byId.get(edge.source), b = byId.get(edge.target);
      if (!a || !b) continue;
      const active = hover && (a === hover || b === hover);
      ctx.strokeStyle = active ? accent : hairline;
      ctx.globalAlpha = hover && !active ? 0.25 : 0.9;
      ctx.beginPath();
      ctx.moveTo(...at(a));
      ctx.lineTo(...at(b));
      ctx.stroke();
    }
    for (const p of points) {
      const [x, y] = at(p);
      const r = (RADIUS[p.node.kind] + Math.min(p.degree, 12) * 0.35) * Math.sqrt(scale);
      const dim = hover && p !== hover && !linked?.has(p.node.id);
      ctx.globalAlpha = dim ? 0.25 : 1;
      ctx.fillStyle = p.node.kind === "bot" ? accent : p.node.kind === "memory" ? cssColor("--color-success", "#2a2") : ink;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (p.node.kind === "bot" || p === hover || linked?.has(p.node.id) || scale > 1.6) {
        ctx.fillStyle = ink;
        ctx.font = `${p.node.kind === "bot" ? 600 : 400} 12px ${cssColor("--font-sans", "sans-serif")}`;
        ctx.textAlign = "center";
        ctx.fillText(p.node.label, x, y + r + 13);
      }
    }
    ctx.globalAlpha = 1;
  }, [map, points, byId, hover]);
  useEffect(() => {
    draw();
    const observer = new ResizeObserver(draw);
    if (canvasRef.current) observer.observe(canvasRef.current);
    return () => observer.disconnect();
  }, [draw]);

  const pointAt = (clientX: number, clientY: number): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const { x: ox, y: oy, scale } = view.current;
    const gx = (clientX - rect.left - rect.width / 2) / scale - ox, gy = (clientY - rect.top - rect.height / 2) / scale - oy;
    let best: Point | null = null, bestD = (12 / scale) ** 2;
    for (const p of points) {
      const d = (p.x - gx) ** 2 + (p.y - gy) ** 2;
      if (d < bestD) { best = p; bestD = d; }
    }
    return best;
  };

  const counts = map ? { bots: map.nodes.filter((n) => n.kind === "bot").length, notes: map.nodes.filter((n) => n.kind === "note").length, memory: map.nodes.filter((n) => n.kind === "memory").length } : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-hairline/40 px-6 py-3">
        <p className="text-[12px] text-ink-secondary">{counts ? t("canvas.knowledge.counts", counts) : t("canvas.knowledge.loading")}{map?.truncated ? ` · ${t("canvas.knowledge.truncated")}` : ""}</p>
        <VaultStatus vault={vault} onSynced={() => void load()} />
      </div>
      {error && <div role="alert" className="border-b border-danger/20 bg-danger/10 px-6 py-2 text-[12px] text-danger">{error}</div>}
      <div className="relative min-h-0 flex-1">
        {!map && !error && <Loader2 size={20} className="absolute inset-0 m-auto animate-spin text-ink-secondary" />}
        <canvas ref={canvasRef} data-knowledge-map="" aria-label={t("canvas.knowledge.label")} role="img" className="size-full cursor-grab touch-none active:cursor-grabbing"
          onPointerDown={(event) => { drag.current = { x: event.clientX, y: event.clientY, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerMove={(event) => {
            if (drag.current) {
              const dx = event.clientX - drag.current.x, dy = event.clientY - drag.current.y;
              if (Math.abs(dx) + Math.abs(dy) > 2) drag.current.moved = true;
              view.current.x += dx / view.current.scale;
              view.current.y += dy / view.current.scale;
              drag.current.x = event.clientX;
              drag.current.y = event.clientY;
              draw();
            } else setHover(pointAt(event.clientX, event.clientY));
          }}
          onPointerUp={(event) => {
            const clicked = drag.current && !drag.current.moved ? pointAt(event.clientX, event.clientY) : null;
            drag.current = null;
            const bot = clicked?.node.botId ? state.bots.find((one) => one.id === clicked.node.botId) : undefined;
            if (bot) openBot(dispatch, bot, showThreads);
          }}
          onPointerLeave={() => setHover(null)}
          onWheel={(event) => {
            view.current.scale = Math.min(6, Math.max(0.2, view.current.scale * Math.exp(-event.deltaY * 0.0015)));
            draw();
          }} />
        {hover && <div className="pointer-events-none absolute left-4 top-4 rounded-lg border border-hairline/50 bg-menu px-3 py-2 text-[12px] text-ink shadow-sm">
          <div className="font-medium">{hover.node.label}</div>
          <div className="text-ink-secondary">{hover.node.path ?? t(`canvas.knowledge.kind.${hover.node.kind}`)}</div>
        </div>}
      </div>
    </div>
  );
}
