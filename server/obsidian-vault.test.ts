import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { buildKnowledgeMap, wikilinks } from "./knowledge-map.ts";
import { createObsidianVault, gitAuthEnv, vaultRepo } from "./obsidian-vault.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => removeTempDir(dir)));
});
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), "omb-vault-"));
  dirs.push(dir);
  return dir;
};
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });

/** A vault the person's Obsidian pushes to, as a bare repository with one note on main. */
function personVault() {
  const root = temp();
  const bare = join(root, "vault.git");
  const person = join(root, "person");
  git(root, "init", "--bare", "--initial-branch=main", bare);
  git(root, "clone", bare, person);
  writeFileSync(join(person, "Ideas.md"), "# Ideas\n\nSee [[Plans]].\n");
  git(person, "add", "-A");
  git(person, "commit", "-m", "first");
  git(person, "push", "origin", "HEAD:main");
  return { root, bare, person };
}

describe("the Obsidian vault", () => {
  it("takes only an https address, and puts a token in a header for that host alone", () => {
    expect(vaultRepo("git@github.com:me/vault.git")).toBeNull();
    expect(vaultRepo("https://me:secret@github.com/me/vault.git")).toBeNull();
    expect(vaultRepo("https://github.com/me/vault.git")?.host).toBe("github.com");
    const env = gitAuthEnv(vaultRepo("https://github.com/me/vault.git")!, "tok");
    expect(env.GIT_CONFIG_KEY_0).toBe("http.https://github.com/.extraheader");
    expect(Buffer.from(env.GIT_CONFIG_VALUE_0!.split(" ").pop()!, "base64").toString()).toBe("x-access-token:tok");
    expect(gitAuthEnv(vaultRepo("https://github.com/me/vault.git")!, undefined)).toEqual({});
  });

  it("is off with no repository, and says so in no prompt", async () => {
    const vault = createObsidianVault({ env: {}, dataDir: temp() });
    expect(vault.status()).toMatchObject({ configured: false, state: "off", path: null });
    expect(vault.prompt()).toBe("");
    expect(vault.folder()).toBeNull();
    expect(await vault.sync()).toMatchObject({ state: "off" });
  });

  it("clones the vault, then sends the bots' notes back and brings the person's in", async () => {
    const { bare, person } = personVault();
    const dataDir = temp();
    // A file:// remote stands in for GitHub; the address check is the only https rule, tested above.
    const vault = createObsidianVault({ env: { OMB_OBSIDIAN_REPO: "https://example.test/vault.git" }, dataDir,
      git: (args, cwd, env) => Promise.resolve(execFileSync("git", args.map((arg) => (arg === "https://example.test/vault.git" ? bare : arg)), { cwd, env, encoding: "utf8" })) });
    expect(await vault.sync()).toMatchObject({ state: "ready", lastError: null });
    const folder = vault.folder()!;
    expect(readFileSync(join(folder, "Ideas.md"), "utf8")).toContain("[[Plans]]");
    expect(vault.prompt()).toContain(folder);

    writeFileSync(join(folder, "Plans.md"), "# Plans\n\nFrom a bot.\n");
    writeFileSync(join(person, "Journal.md"), "# Journal\n");
    git(person, "add", "-A");
    git(person, "commit", "-m", "person");
    git(person, "push", "origin", "HEAD:main");
    expect(await vault.sync()).toMatchObject({ state: "ready" });
    expect(existsSync(join(folder, "Journal.md"))).toBe(true);
    git(person, "pull", "origin", "main");
    expect(readFileSync(join(person, "Plans.md"), "utf8")).toContain("From a bot.");
  });

  it("reports a failed sync without the token", async () => {
    const vault = createObsidianVault({ env: { OMB_OBSIDIAN_REPO: "https://example.test/v.git", OMB_OBSIDIAN_TOKEN: "s3cret" }, dataDir: temp(),
      git: () => Promise.reject(new Error("fatal: auth failed for s3cret")) });
    const status = await vault.sync();
    expect(status.state).toBe("failed");
    expect(status.lastError).toBe("fatal: auth failed for ***");
  });
});

describe("the knowledge map", () => {
  it("reads [[wikilinks]] by note name, past headings, aliases and folders", () => {
    expect(wikilinks("[[Plans]] [[Plans#Q1]] [[work/Roadmap|the roadmap]] [[Plans.md]] [[ ]]")).toEqual(["plans", "roadmap"]);
  });

  it("joins bots to their memory, and memory and notes to the notes they link", () => {
    const vault = temp();
    mkdirSync(join(vault, "work"));
    mkdirSync(join(vault, ".obsidian"));
    writeFileSync(join(vault, "Ideas.md"), "[[Roadmap]] and [[Missing]]");
    writeFileSync(join(vault, "work", "Roadmap.md"), "[[Ideas]]");
    writeFileSync(join(vault, ".obsidian", "Hidden.md"), "x");
    const memory = join(temp(), "MEMORY.md");
    writeFileSync(memory, "Ada keeps [[Roadmap]] up to date.");
    const map = buildKnowledgeMap([{ id: "b1", name: "Ada", memory: [{ path: memory, label: "MEMORY.md" }] }], vault);
    expect(map.nodes.map((node) => [node.id, node.kind, node.label])).toEqual([
      ["bot:b1", "bot", "Ada"],
      ["memory:b1:MEMORY.md", "memory", "MEMORY"],
      ["note:Ideas.md", "note", "Ideas"],
      ["note:work/Roadmap.md", "note", "Roadmap"],
    ]);
    expect(map.edges).toEqual([
      { source: "bot:b1", target: "memory:b1:MEMORY.md", kind: "owns" },
      { source: "memory:b1:MEMORY.md", target: "note:work/Roadmap.md", kind: "link" },
      { source: "note:Ideas.md", target: "note:work/Roadmap.md", kind: "link" },
      { source: "note:work/Roadmap.md", target: "note:Ideas.md", kind: "link" },
    ]);
    expect(map).toMatchObject({ vault: true, truncated: false });
    expect(JSON.stringify(map)).not.toContain("keeps");
  });
});
