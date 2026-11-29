// An Obsidian vault the bots share, kept in step with the person's own Obsidian through a git repository (the
// Obsidian Git plugin pushes and pulls the same one). Set OMB_OBSIDIAN_REPO to its https address; a private repository
// also needs OMB_OBSIDIAN_TOKEN, a token that may read and write it.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import { DATA_DIR } from "./config.ts";

export interface ObsidianVaultStatus {
  configured: boolean;
  /** Where the bots find the vault; null until it is set up. */
  path: string | null;
  repo: string | null;
  branch: string;
  state: "off" | "cloning" | "ready" | "syncing" | "failed";
  lastSyncAt: number | null;
  lastError: string | null;
}

export interface ObsidianVaultOptions {
  env?: Record<string, string | undefined>;
  dataDir?: string;
  /** How often the vault is pulled and pushed. */
  intervalMs?: number;
  git?: (args: string[], cwd: string, env: NodeJS.ProcessEnv) => Promise<string>;
}

const SYNC_INTERVAL_MS = 5 * 60_000;
const GIT_TIMEOUT_MS = 120_000;
const AUTHOR = { GIT_AUTHOR_NAME: "MausBot", GIT_AUTHOR_EMAIL: "bots@openmausbot.local", GIT_COMMITTER_NAME: "MausBot", GIT_COMMITTER_EMAIL: "bots@openmausbot.local" };

/** Only an https remote: a token goes in a header for its host, never in the address, a file or a process's arguments. */
export function vaultRepo(value: string | undefined): URL | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** Security: the token reaches git through GIT_CONFIG_* variables, as an extra header for the repository's host only. */
export function gitAuthEnv(repo: URL, token: string | undefined): Record<string, string> {
  if (!token) return {};
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `http.${repo.origin}/.extraheader`, GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}` };
}

function defaultGit(args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, env, timeout: GIT_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (error) reject(new Error(String(stderr || error.message).trim().split("\n").slice(-3).join(" ")));
      else resolve(String(stdout));
    });
  });
}

export function createObsidianVault(options: ObsidianVaultOptions = {}) {
  const env = options.env ?? process.env;
  const repo = vaultRepo(env.OMB_OBSIDIAN_REPO);
  const token = env.OMB_OBSIDIAN_TOKEN?.trim() || undefined;
  const branch = env.OMB_OBSIDIAN_BRANCH?.trim() || "main";
  const path = join(options.dataDir ?? DATA_DIR, "obsidian-vault");
  const git = options.git ?? defaultGit;
  const status: ObsidianVaultStatus = {
    configured: repo !== null, path: repo ? path : null, repo: repo ? `${repo.host}${repo.pathname}` : null, branch,
    state: repo ? "cloning" : "off", lastSyncAt: null, lastError: repo || !env.OMB_OBSIDIAN_REPO ? null : "OMB_OBSIDIAN_REPO must be an https address",
  };
  const gitEnv = (): NodeJS.ProcessEnv => ({ ...process.env, ...AUTHOR, GIT_TERMINAL_PROMPT: "0", ...(repo ? gitAuthEnv(repo, token) : {}) });
  let running: Promise<ObsidianVaultStatus> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const once = async (): Promise<ObsidianVaultStatus> => {
    if (!repo) return { ...status };
    const cloned = existsSync(join(path, ".git"));
    status.state = cloned ? "syncing" : "cloning";
    try {
      if (!cloned) {
        mkdirSync(path, { recursive: true });
        await git(["clone", "--branch", branch, "--single-branch", repo.href, "."], path, gitEnv());
      } else {
        await git(["add", "-A"], path, gitEnv());
        const changed = (await git(["status", "--porcelain"], path, gitEnv())).trim().length > 0;
        if (changed) await git(["commit", "--no-verify", "-m", `Bots' notes, ${new Date().toISOString()}`], path, gitEnv());
        await git(["pull", "--rebase", "--autostash", "origin", branch], path, gitEnv());
        await git(["push", "origin", `HEAD:${branch}`], path, gitEnv());
      }
      status.state = "ready";
      status.lastSyncAt = Date.now();
      status.lastError = null;
    } catch (error) {
      status.state = "failed";
      status.lastError = (error instanceof Error ? error.message : String(error)).replaceAll(token ?? "\u0000", "***");
    }
    return { ...status };
  };

  return {
    status: (): ObsidianVaultStatus => ({ ...status }),
    /** The folder bots may read and write, once it holds a clone. */
    folder: (): string | null => (repo && existsSync(join(path, ".git")) ? path : null),
    sync: (): Promise<ObsidianVaultStatus> => (running ??= once().finally(() => { running = null; })),
    start(): void {
      if (!repo || timer) return;
      void this.sync();
      timer = setInterval(() => void this.sync(), options.intervalMs ?? SYNC_INTERVAL_MS);
      timer.unref?.();
    },
    stop(): void {
      if (timer) clearInterval(timer);
      timer = null;
    },
    /** What a bot's prompt says about the vault; empty when there is none. */
    prompt(): string {
      if (!repo || !existsSync(join(path, ".git"))) return "";
      return [
        "## Obsidian vault",
        `The person's Obsidian vault is the folder ${path}. It is a git clone that MausBot pulls and pushes every few minutes, so what you write there appears in their Obsidian, and their edits appear here.`,
        "Read and write notes there as plain Markdown files; link notes with [[Note name]] wikilinks, as Obsidian does. Never touch the .git or .obsidian folders, and never run git in it: MausBot syncs it for you.",
        "Use it when the person mentions their notes, vault, Obsidian, or asks you to save something for later.",
      ].join("\n");
    },
  };
}

export type ObsidianVault = ReturnType<typeof createObsidianVault>;

let shared: ObsidianVault | null = null;
/** The server's one vault. */
export function obsidianVault(): ObsidianVault {
  return (shared ??= createObsidianVault());
}
