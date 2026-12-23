#!/usr/bin/env node
// Reads arthouse's public model catalog (models/index.json) and turns the chosen
// packages into one comfyforge config plus the machine size they need.
//
//   node catalog.mjs --list
//   node catalog.mjs anima krea2:turbo_nvfp4 -o base.json
//
// Options:
//   --ref <tag>     arthouse tag to read the catalog from (default below)
//   --catalog <p>   read a local index.json or another URL instead
//   -o <path>       where to write the merged config (default: base.json)
//   --list          print the packages and their variants, write nothing
//
// Prints JSON on stdout. No dependencies: Node 18+ only.

import { readFile, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The arthouse version this plugin was last checked against. Bump it with the plugin.
export const DEFAULT_REF = "v0.23.0";
const SUPPORTED_SCHEMA = 1;

export function catalogUrl(ref) {
  return `https://raw.githubusercontent.com/tcpassos/arthouse/${encodeURIComponent(ref)}/models/index.json`;
}

export async function loadCatalog({ ref = DEFAULT_REF, catalog } = {}) {
  let text;
  if (catalog && !/^https?:\/\//.test(catalog)) {
    text = await readFile(catalog, "utf8");
  } else {
    const url = catalog || catalogUrl(ref);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`could not read the catalog at ${url}: HTTP ${res.status}`);
    text = await res.text();
  }
  const data = JSON.parse(text);
  if (data.schemaVersion !== SUPPORTED_SCHEMA) {
    throw new Error(`catalog schemaVersion ${data.schemaVersion} is not supported ` +
      `(this plugin reads ${SUPPORTED_SCHEMA}); update the plugin or pass an older --ref`);
  }
  return data;
}

export function listPackages(data) {
  return data.packages.map((p) => ({
    name: p.name,
    title: p.title,
    description: p.description,
    status: p.status,
    // Set on an extra ("image" or "video"): a tool for what models make, never a model.
    ...(p.works_on ? { works_on: p.works_on } : {}),
    requirements: p.requirements,
    variants: (p.variants || []).map((v) => ({ name: v.name, requirements: v.requirements })),
  }));
}

/** Pick "pkg" or "pkg:variant" from the catalog: {name, variant, requirements, config}. */
export function pick(data, spec) {
  const [name, variant] = spec.split(":");
  const pkg = data.packages.find((p) => p.name === name);
  if (!pkg) {
    throw new Error(`unknown package '${name}'. The catalog has: ${data.packages.map((p) => p.name).join(", ")}`);
  }
  if (!variant) {
    if (!pkg.config) throw new Error(`package '${name}' has no deploy config in the catalog`);
    return { name, variant: null, requirements: pkg.requirements || {}, config: pkg.config };
  }
  const v = (pkg.variants || []).find((x) => x.name === variant);
  if (!v) {
    const known = (pkg.variants || []).map((x) => x.name);
    throw new Error(`package '${name}' has no variant '${variant}'` +
      (known.length ? `; it has: ${known.join(", ")}` : "; it has no variants"));
  }
  const config = v.config || pkg.config;
  if (!config) throw new Error(`package '${name}' has no deploy config in the catalog`);
  return { name, variant, requirements: v.requirements || pkg.requirements || {}, config };
}

const baseName = (url) => String(url).split("?")[0].split("#")[0].split("/").pop();
// Where a model lands on the pod: its folder and file name.
const modelKey = (m) => `${m.category || m.path || ""}|${m.filename || baseName(m.url)}`;
const workflowKey = (w) => (typeof w === "string" ? w : `${w.url}|${w.filename || ""}`);
const asNode = (n) => (typeof n === "string" ? { url: n } : n);
const nodeKey = (n) => `${n.url}|${n.subdir || ""}`;

/** The machines all of these run on, smallest card first: a larger card needs less RAM,
 *  since ComfyUI keeps there what the card has no room for. On each card the package that
 *  needs the most RAM decides. Empty when no package was measured. */
function ranOn(requirements, minVram) {
  const measured = requirements.map((r) => r.ran_on || []).filter((m) => m.length > 0);
  const cards = [...new Set([minVram, ...measured.flat().map((m) => m.vram_gb)])].filter((gb) => gb >= minVram).sort((a, b) => a - b);
  const ramOn = (gb) => Math.max(...measured.map((ms) => Math.min(...ms.filter((m) => m.vram_gb <= gb).map((m) => m.ram_gb))));
  return measured.length === 0 ? [] : cards.map((gb) => ({ vram_gb: gb, ram_gb: ramOn(gb) }))
    .filter((m, i, all) => i === 0 || m.ram_gb < all[i - 1].ram_gb);
}

/** One config and one machine size for several picks. */
export function merge(picks) {
  const config = { schemaVersion: 1, nodes: [], models: [] };
  const models = new Map();
  const nodes = new Map();
  const workflows = new Set();
  for (const p of picks) {
    for (const raw of p.config.nodes || []) {
      const n = asNode(raw);
      const key = nodeKey(n);
      const prev = nodes.get(key);
      if (prev && (prev.ref || "") !== (n.ref || "")) {
        throw new Error(`${p.name} pins ${n.url} at ${n.ref || "its default branch"}, ` +
          `another package at ${prev.ref || "its default branch"}; they cannot share one machine`);
      }
      if (!prev) {
        nodes.set(key, n);
        config.nodes.push(raw);
      }
    }
    for (const m of p.config.models || []) {
      const key = modelKey(m);
      const prev = models.get(key);
      if (prev && prev.url !== m.url) {
        // Same folder and file name: the same weights from another mirror. The pod
        // downloads one file to that path, so keep the first link.
        console.error(`catalog: ${key.replace("|", "/")} is listed by two packages with ` +
          `different links; keeping ${prev.url}`);
      }
      if (!prev) {
        models.set(key, m);
        config.models.push(m);
      }
    }
    for (const [field, value] of Object.entries(p.config)) {
      if (["schemaVersion", "nodes", "models"].includes(field)) continue;
      if (!Array.isArray(value)) {
        if (!(field in config)) config[field] = value;
        continue;
      }
      config[field] = config[field] || [];
      for (const item of value) {
        if (field === "workflows") {
          const key = workflowKey(item);
          if (workflows.has(key)) continue;
          workflows.add(key);
        }
        config[field].push(item);
      }
    }
  }
  const req = picks.map((p) => p.requirements || {});
  const vram = Math.max(0, ...req.map((r) => r.min_vram_gb || 0));
  const ran = ranOn(req, vram);
  // Files two packages share are counted twice: the volume comes out a little large.
  const requirements = {
    min_vram_gb: vram,
    ...(ran.length > 0 ? { ran_on: ran } : {}),
    container_disk_gb: Math.max(0, ...req.map((r) => r.container_disk_gb || 0)),
    volume_gb: req.reduce((sum, r) => sum + (r.volume_gb || 0), 0),
  };
  return { config, requirements };
}

const USAGE = `usage: node catalog.mjs --list [--ref <tag> | --catalog <path or url>]
       node catalog.mjs <package>[:<variant>] ... [-o <path>] [--ref <tag> | --catalog <path or url>]`;

function parseArgs(argv) {
  const opts = { ref: DEFAULT_REF, catalog: undefined, output: "base.json", list: false, specs: [] };
  const value = (i, flag) => {
    const v = argv[i];
    if (v === undefined || v.startsWith("-")) throw new Error(`${flag} needs a value\n${USAGE}`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--ref") opts.ref = value(++i, a);
    else if (a === "--catalog") opts.catalog = value(++i, a);
    else if (a === "-o" || a === "--output") opts.output = value(++i, a);
    else if (a === "--list") opts.list = true;
    else if (a.startsWith("-")) throw new Error(`unknown option ${a}\n${USAGE}`);
    else opts.specs.push(a);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  const data = await loadCatalog(opts);
  if (opts.list) {
    console.log(JSON.stringify({ ref: opts.catalog || opts.ref, packages: listPackages(data) }, null, 2));
    return;
  }
  if (opts.specs.length === 0) throw new Error(`name at least one package, or pass --list\n${USAGE}`);
  const picks = opts.specs.map((s) => pick(data, s));
  const { config, requirements } = merge(picks);
  await writeFile(opts.output, JSON.stringify(config, null, 2) + "\n", "utf8");
  console.log(JSON.stringify({
    ref: opts.catalog || opts.ref,
    output: opts.output,
    packages: picks.map((p) => (p.variant ? `${p.name}:${p.variant}` : p.name)),
    requirements,
  }, null, 2));
}

const invoked = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invoked) {
  main().catch((err) => {
    console.error(`catalog: ${err.message}`);
    process.exit(1);
  });
}
