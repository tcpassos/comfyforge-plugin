# Troubleshooting the pod

Each entry is a failure that actually happened, with its cause. Match on the evidence
(a log line, an HTTP status), not on a guess. The image's own contract (environment
variables, token order, `/healthz`, log lines) is documented in
[comfyui-docker](https://github.com/tcpassos/comfyui-docker#readme).

## Image tags and CUDA

Use `tcpassos/comfyui-cloud:latest` and always request CUDA 13.0 as the floor. An
image on a host with an older driver aborts in its own pre-flight check; create the pod
again on another machine.

Never offer `tcpassos/comfyui-cloud:cu128`. It is retired: frozen on an old ComfyUI
where Anima models generate noise. When no GPU that fits has CUDA 13 stock in either
cloud, tell the user that and stop, rather than falling back to it.

## The container restarts in a loop

**Evidence:** the container log repeats
`exec /usr/local/bin/comfy-entrypoint failed: No such file or directory`.

**Cause:** an old image built with Windows line endings in its entrypoint. Current
`latest` images strip them. Make sure the pod uses `tcpassos/comfyui-cloud:latest`
and recreate it so the image is pulled again; tell the user if it persists.

## The pod stops at boot: "Runpod did not find that secret"

**Evidence:** that line in the container log.

**Cause:** `COMFYUI_TOKEN` points at `{{ RUNPOD_SECRET_comfyui_token }}` and the user
has no Runpod secret named `comfyui_token`. Tell them to create it (see "The pod's
token" in [SKILL.md](SKILL.md)), then restart the pod.

## The address answers 401

**Evidence:** a request to the pod's address, or arthouse's `connect` or
`check_environment`, gets HTTP 401.

**Cause:** the request carried no token, or a different one. `/healthz` never asks for
one. With arthouse, its `comfyui_auth` says which: `not set` means
`ARTHOUSE_COMFYUI_AUTH` is missing; `set` means its value differs from the Runpod
secret `comfyui_token` (the secret was probably changed). Tell the user which and that
the two must match. Never ask for either value in chat.

## The address answers 404 or 502

**Evidence:** HTTP 404 or 502 from the pod's address, `/healthz` included.

**Cause:** the proxy is up but the image has not finished: on a first boot it is still
installing custom nodes and downloading models, and the web server starts only after
that. Wait. If it lasts more than about ten minutes (more for video models), read the
container log: a failed download and a crash both look like this from outside.

## A model download fails on the pod

**Evidence:** the container log shows a 401 or 403 from huggingface.co or civitai.com,
or a file that is a few kilobytes of HTML.

**Cause:** the model is gated or private and the pod has no token. The user must set
`HF_TOKEN` or `CIVITAI_TOKEN` on the pod (a Runpod secret), and for a gated Hugging
Face model accept its terms with that account. Tell them which; do not ask for the
value.

## The config link fails

**Evidence:** the container log shows `Failed to download CONFIG_URL`.

**Cause:** the published link expired or was mistyped. A pod whose volume already
holds a config keeps booting with it ("Keeping existing ... from previous boot"); a
new volume stops. Publish the config again and set the new URL as `CONFIG_URL`.

## Disk full

**Evidence:** the container log shows `Disk quota exceeded`, or `curl: (23) Failure
writing output`.

**Cause:** the volume is smaller than the models. Size it as `volume_gb` plus the
extras, with headroom. A volume cannot be grown from here: the user resizes it in the
Runpod console, or a new pod is created with a larger one.
