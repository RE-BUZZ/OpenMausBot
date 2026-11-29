# Deploy on Railway

OpenMausBot needs a server that stays up: it starts the engine CLIs (Claude Code, Codex, Hermes Agent) as
processes and keeps its data on disk. Railway runs it as one container from `deploy/railway/Dockerfile`, with
Caddy in front of the server as in the Docker Compose setup.

Serverless hosts such as Vercel or Netlify cannot run it: their functions stop after each request and keep no disk.

## Set it up

1. **New project → Deploy from GitHub repo**, and pick this repository. `railway.json` points the build at
   `deploy/railway/Dockerfile`.
2. **Add a volume** to the service, mounted at **`/data`**. Everything the server keeps lives there: bots,
   chats, imported skills, and the engines' sign-ins. Without it, every deploy starts empty.
3. **Settings → Networking → Generate Domain**. The server takes its public address from
   `RAILWAY_PUBLIC_DOMAIN`, so this has to exist before the first start.
4. Optional variables:
   - `OMB_ENGINES`: the engine CLIs baked into the image, as npm packages. Default
     `@anthropic-ai/claude-code @openai/codex`.
   - `OMB_PUBLIC_URL`: set this only when a custom domain should be the address the server gives out.
   - `OMB_LICENSE_KEY`: a licence, if you have one.
5. Pick at least 2 GB of memory: bots start a browser.

## Pair a device

The server only lets in devices that pair. Each time it starts, it prints a sign-in link and code, good for one hour,
in the service's **Deploy Logs** (set `OMB_PAIR_ON_START=0` to stop that). For another code, restart the service, or
use the [Railway CLI](https://docs.railway.com/guides/cli):

```sh
railway link            # pick the project and service
railway ssh -- openmausbot pair
```

It prints a link like `https://<your-app>.up.railway.app/pair#code=…`. Open it in a browser, or paste it into the
desktop app under **＋ → Connect to another computer**.

Sign the engines in from the app (**Settings → Engines**), or once over `railway ssh` (for example `claude` then
`/login`). The sign-ins are kept on the volume.

## Your Obsidian vault

Bots can read and write your Obsidian notes, and the **Team map → Knowledge** tab draws them as a graph with the bots
and their memory.

1. In Obsidian, install the **Obsidian Git** community plugin and push your vault to a private GitHub repository.
2. Make a GitHub fine-grained token with **Contents: read and write** on that one repository.
3. In Railway, set `OMB_OBSIDIAN_REPO` to the repository's https address (for example
   `https://github.com/you/vault.git`) and `OMB_OBSIDIAN_TOKEN` to the token. `OMB_OBSIDIAN_BRANCH` defaults to `main`.

The server pulls and pushes every five minutes (or press **Sync now**), so the bots' notes show up in your Obsidian
when the plugin pulls.

## Watching the bots work

**Team map → Live** shows every bot at once: who is working and on which step, who needs you, and a button to watch
its computer. The Team map is under **Tools** in the sidebar, with Advanced mode on (Settings → General).

## Hermes Agent skills

The image ships Hermes Agent's own skills (`skills/hermes-agent`). Bring them in from
**Settings → Import & export → Hermes Agent skills**; Hermes Agent does not need to be installed.

## Updating

Push to the branch Railway watches. After changing the root `Dockerfile`, run
`pnpm check:railway` (or `node scripts/gen-railway-dockerfile.mjs` to regenerate) so the Railway copy keeps up.
