---
name: deploy-comfyui
description: Bring up a ComfyUI on a cloud GPU pod (Runpod) with the models it needs, and put it away afterwards. Use when the user asks for a cloud GPU, a pod or a Runpod machine for image or video generation, asks to start, stop or terminate such a pod, or to add a model or LoRA to one.
---

# Deploy a ComfyUI to a cloud GPU

You get one ComfyUI running on a Runpod pod with the models it needs, and you put it
away when the user is done. You only sequence other tools:

- **The catalog script** next to this file (`catalog.mjs`, Node 18+) reads the public
  catalog of model packages (arthouse's `models/index.json`) and writes the package's
  base config with the size of machine it needs.
- **comfyforge** (`npx --yes comfyforge@1 ...`) adds extras to that config and
  publishes it as a URL the pod installs from. Always use the `comfyforge@1` form: it
  runs the version this skill was written for, whatever is installed on the machine.
- **Runpod's own tools** (its MCP server or plugin) read stock and prices, and create,
  start, stop and terminate pods. If Runpod's own skills are available
  (`runpod-mcp`, `runpod-pod-deploy`), load them before the first Runpod call and
  follow their rules too.
- **arthouse**, when its tools (`check_environment`, `connect`, `render`) are present,
  is told the pod's address at the end and proves it renders. It is optional.

If Node, comfyforge or the Runpod tools are missing, say which one and stop. For a
ComfyUI on the user's own computer this skill has nothing to do: with arthouse, its
`setup-environment` skill covers that; without it, `npx comfyforge@1 fetch <config>
--out <ComfyUI folder>` downloads a config's models.

## 1. Read the state before changing anything

1. If the Runpod tools are present, list the pods. Pods whose name starts with
   `comfyui-` or `arthouse-` are candidates (older pods carry the second prefix).
2. If arthouse's tools are present, call `check_environment`. When `ready` is true,
   a ComfyUI is already up at `comfyui_url`: say so, and go on only if the user asked
   for a cloud machine or for other models. That ComfyUI may be a local one, or one
   of the candidate pods (compare the address).

Then take exactly one path:

| What you found | Path |
|---|---|
| The user did not ask for a cloud machine | Ask whether they want one. For a ComfyUI on their own computer or at an address they have, this skill has nothing to do: with arthouse, its `setup-environment` skill covers that |
| A stopped candidate pod exists | **Ask the user** whether to start it, naming it and its price per hour. On a yes, step 5, **start** it. Its volume already holds the models |
| A running candidate pod exists | Ask whether it is the one to use. On a yes, step 6 |
| No usable pod | Steps 2 to 6, **create** one |

A pod you found by listing is not yours to touch until the user says so: the name
only makes it a candidate. Their yes to that pod is what makes it yours for this
conversation.

## 2. Find out what will be created

List the packages:

```
node <this skill's folder>/catalog.mjs --list
```

Settle with the user which package or packages the machine is for (by title and
description; `status: experimental` means it was not verified end to end), and the
variant when a package has more than one (the first is the default). A package with
`works_on` is a tool package, not a model: it works on the images or videos a model
makes, so offer it only beside a model of that kind, never as the machine's only package. Ask one more
question only if the request leaves it open: anything beyond the defaults, such as
LoRAs or another model version? For each extra you need its download URL and the
ComfyUI folder it belongs in (`loras`, `diffusion_models`, `vae`, ...).

Do not ask about GPUs, disks or data centers. Those come from the catalog and the
Runpod reads.

## 3. Build and publish the config

```
node <this skill's folder>/catalog.mjs <package>[:<variant>] [<package> ...] -o <work dir>/base.json
npx --yes comfyforge@1 init --no-interactive --from <work dir>/base.json -o <work dir>/config.json \
    --model "loras=<url>" --model "diffusion_models=<url>#<filename>"
npx --yes comfyforge@1 publish <work dir>/config.json --json
```

The first command prints `requirements`: `min_vram_gb`, `container_disk_gb`,
`volume_gb` and, for some packages, `ran_on`, already combined across packages.
With no extras, publish `base.json` as it is. Keep the `url` and `expiresAt` from the
publish output; the URL is what the pod installs from. The link expires (30 days by
default): a pod whose volume already holds the config keeps booting after that, but a
new pod or a wiped volume needs a new link, so tell the user the date.

- Never put a token in a model URL. `publish` refuses a config that embeds one; do not
  pass `--allow-secrets`. A gated or private model (Hugging Face terms to accept, a
  private Civitai file) needs `HF_TOKEN` or `CIVITAI_TOKEN` set on the pod by the user,
  as a Runpod secret; name the variable, never ask for the value.
- Add the size of the extras to `volume_gb`, with some headroom.
- The catalog comes from the arthouse version pinned in `catalog.mjs`. If the user
  runs another arthouse version and a package or variant is missing, pass that
  version with `--ref v<version>`.

## 4. Choose the machine and get a yes

Read GPU stock and price for pods now; never quote a price from memory. Stock and
price differ between Runpod's two clouds, and a read covers one cloud at a time, so
read **both** (`SECURE` and `COMMUNITY`), each with CUDA 13.0 as the floor (see
[troubleshooting.md](troubleshooting.md)). Quote each price from the read of the
cloud you would create in.

Pick the cheapest GPU in stock, across both clouds, with at least `min_vram_gb` of
VRAM. When `requirements` has `ran_on`, the system RAM counts too: those models keep in
RAM what the card has no room for, and can fail with less, so a larger card needs less
RAM. Take the last row of `ran_on` whose `vram_gb` the card has: its `ram_gb` is the RAM
the machine needs. Read it with the stock (`minMemory` in Runpod's API) and accept 31 for 32,
which is how some 32 GB machines are listed. The figure belongs to the machine on offer,
not to the GPU, so ask for the same floor when you create, if your tool has a field for
it. If you cannot read the RAM, say so to the user with the price. These are the
smallest machines the model ran on, not the fastest: with more VRAM it renders
faster, so offer one step up as the alternative. The rows for larger cards were measured
with short clips on a bigger machine with its memory limited: when two machines cost
about the same, take the one with more RAM. If no GPU that fits has CUDA 13 stock in
either cloud, tell the user and stop.

Then show the user, in one message: the GPU and its cloud, its price per hour, the two
disk sizes, the data center when the read gives one, and their account balance.
**Create or start nothing until they say yes.** Starting a stopped pod bills the same
hourly rate as a new one, so it needs the same yes. This holds even when they asked
for the machine in the first place: the request is not the approval of a price they
have not seen.

The one case where you need not ask again: the user's own message already approved a
specific pod at a specific price, and your read shows that same pod and price. Say the
price you read and go ahead.

## 5. Create or start

**Create** with:

- name `comfyui-<package>` (join several with `-`; add a short suffix if taken)
- image `tcpassos/comfyui-cloud:latest`, CUDA floor 13.0
- env `CONFIG_URL` = the published URL, and `INSTALL_SAGE=false` unless the user's
  workflow needs SageAttention
- env `COMFYUI_TOKEN` = the literal text `{{ RUNPOD_SECRET_comfyui_token }}`. Runpod
  puts the user's secret in its place when the pod starts, so the token never passes
  through you. See "The pod's token" below
- port `8188/http` only
- container disk and a persistent volume at `/workspace`, sized from step 3
- the RAM floor of step 4, when there is one and the tool takes it

**Start** a stopped pod with the start action instead. If the start is refused because
the GPU is gone, tell the user and offer to create a new pod; do not delete the old one.

### The pod's token

The image's port 8188 answers only requests that carry its token; without it, every
call gets HTTP 401 (a sign-in page in a browser). Before the first create, make sure
the user has a Runpod secret named `comfyui_token`:

- With arthouse's tools present, read `comfyui_auth` in `check_environment`. `set`
  means the user set this up before: arthouse holds the token in
  `ARTHOUSE_COMFYUI_AUTH`, and the Runpod secret must hold the same value. `not set`
  means arthouse has none: tell the user to set both halves below before you create.
- Without arthouse, ask the user whether the secret exists.

If it does not, tell the user what to do once, in their own tools, never in chat:
create a token (any random string of at least 20 characters of `A-Z a-z 0-9 _ -`)
and save it as a Runpod secret named `comfyui_token`. With arthouse, also set
`ARTHOUSE_COMFYUI_AUTH` to `Bearer <that token>` in arthouse's MCP configuration and
restart the MCP client. Do not generate, read or repeat the value yourself. A pod
whose secret is missing stops at boot with "Runpod did not find that secret" in its
container log.

If the user would rather not have a token, a pod with env `COMFYUI_AUTH_MODE=off`
needs none, but then anyone who has its address can run code on it. Create one only
when the user says so after you have said that.

### arthouse on the pod instead

The path above leaves arthouse on the user's computer, talking to the pod's ComfyUI.
When the user asks for arthouse to run on the pod itself (for example, their MCP
client has no local arthouse, or they want its install tools on the pod's disk), create
the pod from the chat image with its chat turned off. Everything else in steps 4 to 8
holds, with these differences (the address is on port 8080, not 8188):

- image `tcpassos/comfyui-cloud-chat:0.23.0` (0.19.0 is the oldest that works: earlier images have no
  `CHAT=off`, and their arthouse refuses outside clients). If you set `ARTHOUSE_REF`,
  it must be v0.19.0 or newer. CUDA floor 13.0; add 10 GB to the container disk for the larger image
- env `CONFIG_URL` as above, `CHAT=off`, and `ARTHOUSE_HTTP_TOKEN` = the literal text
  `{{ RUNPOD_SECRET_arthouse_token }}`. No `COMFYUI_TOKEN`: port 8188 is not exposed
- port `8080/http` only
- the secret: as for `comfyui_token`, the user creates a Runpod secret named
  `arthouse_token` (24 or more random characters) in their own tools, never in chat.
  A missing secret stops the pod at boot. The token gives full use of the pod,
  including installing custom nodes: say so once
- waiting: `https://<pod id>-8080.proxy.runpod.net/health` answers `200` without the
  token once ComfyUI is up
- hand over: the user adds a remote MCP server (streamable HTTP) to their client at
  `https://<pod id>-8080.proxy.runpod.net/mcp` with the header
  `Authorization: Bearer <their arthouse_token>`, and restarts the client. You do not
  edit their configuration with the token in it. Once it is connected, its
  `check_environment` and a test `render` prove the pod, as in step 6. Do not call
  `connect` on a local arthouse for this pod: the pod's arthouse already has its ComfyUI
- a chat of their own instead of an MCP client: `tcpassos/arthouse-chat` runs on their
  computer with Docker and talks to this pod with the same token and an LLM they choose.
  It needs arthouse v0.21.0 or newer on the pod. Point them to
  <https://github.com/tcpassos/comfyui-docker/tree/master/chat/lite>

## 6. Wait for it, then hand over

The pod's address is `https://<pod id>-8188.proxy.runpod.net`. A pod that reports
RUNNING is not a ComfyUI that is up: the first boot pulls the image and downloads the
models, typically 3 to 6 minutes, longer for video models.

- **With arthouse's tools:** call `connect` with the address straight away, then
  `check_environment` with `wait_seconds: 90`, again and again, until `ready` is true.
  Each call holds for up to 90 seconds. Then render one test image with `render` and
  look at it: a trivial subject (a single object on a table), the default size, no
  other params. Only then is the machine ready. arthouse's `setup-environment` skill
  has nothing left to do; hand over to its `generate-image` skill.
- **Without arthouse:** check `https://<pod id>-8188.proxy.runpod.net/healthz` about
  every 30 seconds. It answers `200` without a token once the image has finished
  installing the config and its web server is up. That does not prove ComfyUI is
  running or that every model loads: say "up, not verified with a render".

Wait with patience, not with a second pod. Never create another machine because the
first is slow. After about ten minutes without success, read the pod's **container**
logs, find the failing line, and use [troubleshooting.md](troubleshooting.md). Ask for
the container source only: the system source is image-pull noise. Container logs do
not exist until the image has been pulled, so an empty read in the first minutes is
normal. Report the cause you found; do not guess.

Then tell the user:

- the pod id and name, the GPU, and the price per hour that is now running
- the ComfyUI address. In a browser it shows a sign-in page where the user types
  their token (the `comfyui_token` secret) once; the browser remembers it. Opening the
  address with `?token=<their token>` also works. Say so; do not print the token
  yourself. With `COMFYUI_AUTH_MODE=off`, say that the address is public while the pod
  is on
- what to do next: with arthouse, ask for an image

## 7. Add a model to a running pod

The pod downloads its config's models at every boot. To add a file: build a new config
from the old one (`init --from <old config URL or file> --model ...`; if the old link
has expired, rebuild it with `catalog.mjs` and the extras), publish it, set
the pod's `CONFIG_URL` to the new URL, and restart the pod. Files already on the
volume are kept. This restarts ComfyUI, so say so first. (When arthouse runs on the
same disk as ComfyUI, its own install tools can add a file without a restart; that is
arthouse's job, not this skill's.)

## 8. Put it away

When the user says they are done, offer the three states and what each one means,
then do the one they choose and confirm it with a fresh read. If they already said
which state they want ("stop it when you finish"), do that one, confirm it with a
read, and state its consequence from the table; do not offer the menu.

| State | GPU charge | Models on the volume | Coming back |
|---|---|---|---|
| Keep running | continues | kept | immediate |
| Stop | ends | kept, disk still billed at the stopped rate | start it; may fail if the GPU was taken |
| Terminate | ends | **deleted** | create again, models download again |

After a stop or terminate, if arthouse's tools are present, call `connect` with no
address so arthouse returns to its default ComfyUI.

A stopped pod's disk keeps being billed. Quote that rate only if a read gave it to
you; otherwise say that it is billed and that you did not read the rate.

If you created or started a pod in this conversation and the conversation is ending
without the user choosing, say plainly that it is still running and what it costs per
hour. Never leave that unsaid.

## Rules that always hold

- Stop, start, change or terminate only a pod you created in this conversation, one
  the user named, or one the user agreed to when you asked about it. A pod you merely
  found by listing is a candidate to ask about, whatever its name.
- Every create and every start needs the user's yes to the quoted price.
- Never ask for a token, key or password in chat, and never print one. If a credential
  is missing, name the variable or secret the user must set.
- Give arthouse's `connect` only the address of a pod started for the user in this
  conversation, one the user gave you, or one the user agreed to when you asked.
- State what you verified and what you did not. "Ready" means a test image rendered;
  "up" means `/healthz` answered.
