# comfyforge plugin

An agent plugin that brings up a ComfyUI on a cloud GPU with the models it needs, and
puts it away afterwards. You say what you want to generate; the agent picks the
models, builds and publishes the config with
[comfyforge](https://www.npmjs.com/package/comfyforge), shows you the GPU and its price,
and creates the pod with Runpod's own tools once you say yes.

It is optional. If you already have a ComfyUI, locally or anywhere else, you don't need
it.

## What it does

One skill, `deploy-comfyui`:

1. Lists the model packages of the [arthouse](https://github.com/tcpassos/arthouse)
   catalog (`models/index.json`) and writes the config of the ones you pick, with the
   VRAM and disk they need (`skills/deploy-comfyui/catalog.mjs`).
2. Adds your extras (LoRAs, other model versions) and publishes the config with
   `npx comfyforge@1 init` and `publish`. The link is what the pod installs from.
3. Reads GPU stock and prices on Runpod, and asks for your yes to a price before
   creating or starting anything.
4. Creates the pod with the [`tcpassos/comfyui-cloud`](https://github.com/tcpassos/comfyui-docker)
   image, waits until ComfyUI is up, and gives you its address.
5. Adds a model to a running pod, and stops or terminates the pod when you are done,
   telling you what each choice costs.

With [arthouse](https://github.com/tcpassos/arthouse) installed too, the agent hands the
pod's address to arthouse and renders a test image, so "ready" means an image came
back. Without arthouse, it tells you the pod is up.

Asked for arthouse on the pod (for a client with no local arthouse), it creates the pod
from the chat image with its chat off (`CHAT=off`), and arthouse answers at the pod's
`/mcp` with a token. [`arthouse-chat`](https://github.com/tcpassos/comfyui-docker/tree/master/chat/lite)
is a ready chat for your computer that talks to such a pod.

## What you need

- Node.js 18 or newer (for `npx comfyforge` and the catalog script).
- Runpod's tools, signed in. In Claude Code:
  ```
  /plugin marketplace add runpod/runpod-plugins-official
  /plugin install runpod@runpod
  ```
  then sign in with `/mcp`. In other agents, add Runpod's hosted MCP server
  (`https://mcp.runpod.io/`) or run it locally; see
  [runpod/runpod-mcp](https://github.com/runpod/runpod-mcp).
- A Runpod secret named `comfyui_token` (a random string of at least 20 characters of
  `A-Z a-z 0-9 _ -`). The pod's ComfyUI only answers requests that carry it. The agent
  tells you this when it is missing; it never asks for the value in chat. With
  arthouse, set `ARTHOUSE_COMFYUI_AUTH` to `Bearer <the same token>`.
- For gated or private models: `HF_TOKEN` or `CIVITAI_TOKEN` as Runpod secrets.

## Install

**Claude Code**

```
/plugin marketplace add tcpassos/comfyforge-plugin
/plugin install comfyforge@comfyforge
```

**Grok Build**

```
grok plugin install tcpassos/comfyforge-plugin --trust
grok plugin enable comfyforge
grok mcp add --transport http runpod https://mcp.runpod.io/
```

Start a new Grok session, open `/mcps`, select `runpod` and press `i` to sign in to Runpod.

**Codex, Cursor, Gemini CLI and other agents**: install the skill with
[skills](https://www.npmjs.com/package/skills), naming your agent with `-a` (or leave it
out to pick from a list):

```
npx skills add tcpassos/comfyforge-plugin --skill deploy-comfyui -g -y -a codex
```

Cursor can also add this repository as a plugin marketplace (`.cursor-plugin/`).

Step-by-step instructions for each agent, Runpod included, are at
[comfyforge.app/agent](https://comfyforge.app/agent).

## Versions

- The skill runs `npx --yes comfyforge@1`: any 1.x of the CLI. CI checks every week
  that the flags it uses still exist.
- The catalog is read from the arthouse tag pinned in `catalog.mjs` (`DEFAULT_REF`).
  Bump it, and this plugin's version, when arthouse adds or changes a package.

## Develop

```
node --test tests/*.test.mjs                        # catalog script
CHECK_LIVE_CATALOG=1 node --test tests/*.test.mjs   # also builds every package of the pinned catalog
./scripts/check-cli-flags.sh                        # the CLI still has the flags the skill uses
```

## License

MIT
