#!/usr/bin/env node
// Copies the skills Hermes Agent ships (https://github.com/NousResearch/hermes-agent, MIT License,
// Copyright (c) 2025 Nous Research) into skills/hermes-agent, where Settings → Import offers them.
//
//   node scripts/sync-hermes-skills.mjs <path to a hermes-agent checkout>

import { cpSync, existsSync, lstatSync, readdirSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

const checkout = process.argv[2] ? resolve(process.argv[2]) : null;
if (!checkout || !existsSync(join(checkout, "skills"))) {
  console.error("usage: node scripts/sync-hermes-skills.mjs <hermes-agent checkout>");
  process.exit(1);
}

const target = resolve(import.meta.dirname, "..", "skills", "hermes-agent");
const commit = execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const generated = new Set(["__pycache__", "node_modules", ".venv", "venv"]);
// The import copies text files only (server/setup-import.ts), and the repository checks every file out as text.
const binary = /\.(?:pdf|png|jpe?g|gif|webp|ico|zip|gz|tgz|bin|ttf|otf|woff2?|mp3|mp4|wav)$/i;

rmSync(target, { recursive: true, force: true });
let count = 0;
for (const part of ["skills", "optional-skills"]) {
  const from = join(checkout, part);
  if (!existsSync(from)) continue;
  cpSync(from, join(target, part), {
    recursive: true,
    filter: (path) => {
      const name = path.split(/[\\/]/).pop();
      if (path !== from && name.startsWith(".")) return false;
      if (generated.has(name) || binary.test(name)) return false;
      return !lstatSync(path).isSymbolicLink();
    },
  });
}
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (lstatSync(full).isDirectory()) walk(full);
    else if (name === "SKILL.md") count++;
  }
};
walk(target);
copyFileSync(join(checkout, "LICENSE"), join(target, "LICENSE"));
writeFileSync(join(target, "README.md"), `# Hermes Agent skills

The skills Hermes Agent ships, copied from https://github.com/NousResearch/hermes-agent at commit \`${commit}\`
by \`scripts/sync-hermes-skills.mjs\`. MIT License, Copyright (c) 2025 Nous Research; the full text is in
[LICENSE](LICENSE).

\`skills/\` holds the ones Hermes installs by default and \`optional-skills/\` the ones it offers from its hub.
OpenMausBot lists both under Settings → Import & export → From your AI apps, whether or not Hermes Agent is
installed. ${count} skills.
`);
console.log(`Copied ${count} Hermes Agent skills at ${commit.slice(0, 12)} into ${target}`);
