import { Monitor } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useShowThreads } from "@/lib/thread-preferences";
import { openBot, useStore, type Bot } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { SidebarWorkingStep } from "./SidebarWorkingStep";

export type LiveState = "working" | "waiting" | "idle";

export function liveState(bot: Pick<Bot, "activity" | "busy" | "tasks">): LiveState {
  if (bot.activity === "waiting-on-you") return "waiting";
  if (bot.activity === "working" || bot.busy || bot.tasks?.some((task) => task.busy)) return "working";
  return "idle";
}

const ORDER: Record<LiveState, number> = { working: 0, waiting: 1, idle: 2 };

/** Working bots first, then those waiting on the person, then the rest; each in the order the team map lists them. */
export function liveOrder<T extends Pick<Bot, "activity" | "busy" | "tasks">>(bots: readonly T[]): T[] {
  return bots.map((bot, index) => ({ bot, index })).sort((a, b) => ORDER[liveState(a.bot)] - ORDER[liveState(b.bot)] || a.index - b.index).map(({ bot }) => bot);
}

function LiveCard({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const showThreads = useShowThreads();
  const state = liveState(bot);
  const busyTasks = bot.tasks?.filter((task) => task.busy).length ?? 0;
  return (
    <article data-live-card={state} className={cn("flex flex-col gap-3 rounded-2xl border bg-card p-4 transition-colors", state === "working" ? "border-ink/25" : "border-hairline/50")}>
      <div className="flex items-center gap-3">
        <span className="relative shrink-0">
          <BotAvatar bot={bot} size={40} />
          {state !== "idle" && <span aria-hidden className={cn("absolute -bottom-0.5 -right-0.5 size-3 rounded-full ring-2 ring-card", state === "working" ? "bg-success motion-safe:animate-pulse" : "bg-warning")} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium text-ink">{bot.name}</div>
          <div className={cn("text-[12px]", state === "working" ? "text-success" : state === "waiting" ? "text-warning" : "text-ink-tertiary")}>
            {t(`canvas.live.${state}`)}{busyTasks > 1 ? ` · ${t("canvas.live.tasks", { count: busyTasks })}` : ""}
          </div>
        </div>
      </div>
      <div className="flex min-h-[36px] items-center rounded-xl bg-inset px-3 py-2 text-[13px] text-ink-secondary">
        {state === "working" ? <SidebarWorkingStep bot={bot} /> : <span className="truncate">{bot.title || bot.description || t("canvas.live.nothing")}</span>}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className="ui-button flex-1 justify-center" onClick={() => openBot(dispatch, bot, showThreads)}>{t("canvas.live.open")}</button>
        <button type="button" className="ui-icon-button" aria-label={t("canvas.live.watch", { name: bot.name })} title={t("canvas.live.watch", { name: bot.name })}
          onClick={() => dispatch({ type: "toggleComputer", open: true, botId: bot.id })}><Monitor size={15} /></button>
      </div>
    </article>
  );
}

/** Every bot at once: who is working and on what, who needs the person, and who is free. */
export function TeamLiveBoard({ bots }: { bots: Bot[] }) {
  const ordered = liveOrder(bots);
  const working = ordered.filter((bot) => liveState(bot) === "working").length;
  if (!bots.length) return <p className="m-auto text-[13px] text-ink-secondary">{t("canvas.live.empty")}</p>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
      <p role="status" className="mb-4 text-[13px] text-ink-secondary">{t("canvas.live.summary", { working, count: bots.length })}</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {ordered.map((bot) => <LiveCard key={bot.id} bot={bot} />)}
      </div>
    </div>
  );
}
