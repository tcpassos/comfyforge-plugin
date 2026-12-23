import { test } from "node:test";
import assert from "node:assert/strict";
import { pick, merge, listPackages, loadCatalog } from "../skills/deploy-comfyui/catalog.mjs";

const data = {
  schemaVersion: 1,
  packages: [
    {
      name: "a", title: "A", description: "", status: "tested",
      requirements: { min_vram_gb: 8, container_disk_gb: 20, volume_gb: 20 },
      config: {
        schemaVersion: 1,
        nodes: [{ url: "https://github.com/x/shared", ref: "1" }],
        models: [{ category: "vae", url: "https://h/vae.safetensors" }],
      },
    },
    {
      name: "b", title: "B", description: "", status: "tested",
      requirements: { min_vram_gb: 16, container_disk_gb: 20, volume_gb: 40 },
      config: { schemaVersion: 1, nodes: [], models: [] },
      variants: [
        {
          name: "small",
          requirements: { min_vram_gb: 12, container_disk_gb: 25, volume_gb: 30 },
          config: {
            schemaVersion: 1,
            nodes: [{ url: "https://github.com/x/shared", ref: "1" }],
            models: [
              { category: "vae", url: "https://h/vae.safetensors" },
              { category: "diffusion_models", url: "https://h/b.safetensors" },
            ],
          },
        },
      ],
    },
  ],
};

test("pick takes the package or one of its variants", () => {
  assert.equal(pick(data, "a").requirements.volume_gb, 20);
  assert.equal(pick(data, "b:small").requirements.min_vram_gb, 12);
  assert.throws(() => pick(data, "b:large"), /has no variant 'large'; it has: small/);
  assert.throws(() => pick(data, "c"), /unknown package 'c'/);
});

test("merge joins configs without repeats and sizes the machine", () => {
  const { config, requirements } = merge([pick(data, "a"), pick(data, "b:small")]);
  assert.equal(config.nodes.length, 1);
  assert.equal(config.models.length, 2);
  assert.deepEqual(requirements, { min_vram_gb: 12, container_disk_gb: 25, volume_gb: 50 });
});

test("merge gives the RAM for each card, and only when a package was measured", () => {
  const small = pick(data, "b"), plain = pick(data, "a"), other = pick(data, "b");
  small.requirements = { ...small.requirements, min_vram_gb: 8, ran_on: [{ vram_gb: 8, ram_gb: 32 }, { vram_gb: 24, ram_gb: 16 }] };
  other.requirements = { ...other.requirements, min_vram_gb: 12, ran_on: [{ vram_gb: 12, ram_gb: 24 }] };
  plain.requirements = { ...plain.requirements, min_vram_gb: 16 };
  assert.deepEqual(merge([small]).requirements.ran_on, small.requirements.ran_on);
  assert.deepEqual(merge([plain, small]).requirements.ran_on, [{ vram_gb: 16, ram_gb: 32 }, { vram_gb: 24, ram_gb: 16 }]);
  assert.deepEqual(merge([small, other]).requirements.ran_on, [{ vram_gb: 12, ram_gb: 32 }, { vram_gb: 24, ram_gb: 24 }]);
  assert.ok(!("ran_on" in merge([plain]).requirements));
});

test("merge refuses one node pinned at two refs", () => {
  const other = structuredClone(pick(data, "b:small"));
  other.config.nodes[0].ref = "2";
  assert.throws(() => merge([pick(data, "a"), other]), /cannot share one machine/);
});

test("listPackages names variants", () => {
  assert.deepEqual(listPackages(data)[1].variants.map((v) => v.name), ["small"]);
});

test("listPackages keeps works_on only on extras", () => {
  const listed = listPackages({ packages: [
    { name: "m", title: "M", requirements: {} },
    { name: "x", title: "X", works_on: "video", requirements: {} },
  ] });
  assert.equal("works_on" in listed[0], false);
  assert.equal(listed[1].works_on, "video");
});

test("the pinned arthouse catalog loads and every package builds", { skip: !process.env.CHECK_LIVE_CATALOG }, async () => {
  const live = await loadCatalog();
  for (const p of live.packages) {
    merge([pick(live, p.name)]);
    for (const v of p.variants || []) merge([pick(live, `${p.name}:${v.name}`)]);
  }
});

test("merge keeps string nodes, dedupes workflows and installs one file once", () => {
  const p = (config) => ({ name: "p", requirements: {}, config: { schemaVersion: 1, ...config } });
  const { config } = merge([
    p({ nodes: ["https://github.com/x/one", "https://github.com/x/two"], models: [],
        workflows: [{ url: "https://h/w.json" }] }),
    p({ nodes: ["https://github.com/x/one"], models: [], workflows: [{ url: "https://h/w.json" }] }),
  ]);
  assert.deepEqual(config.nodes, ["https://github.com/x/one", "https://github.com/x/two"]);
  assert.equal(config.workflows.length, 1);
  const shared = merge([
    p({ models: [{ category: "vae", url: "https://a/vae.safetensors" }] }),
    p({ models: [{ category: "vae", url: "https://b/vae.safetensors" }] }),
  ]);
  assert.deepEqual(shared.config.models.map((m) => m.url), ["https://a/vae.safetensors"]);
});

test("a package without a config is refused clearly", () => {
  const bare = { schemaVersion: 1, packages: [{ name: "x", requirements: {} }] };
  assert.throws(() => pick(bare, "x"), /no deploy config/);
});
