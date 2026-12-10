import fs from 'node:fs/promises';
import path from 'node:path';
import { encodeWnite } from 'webnite';
import { buildClusterDAG } from 'webnite/preprocess';
import { createDefaultCatalogRegistry } from '../src/registry.js';

/**
 * Offline CLI: bakes all built-in procedural `web-architect` catalog micro-meshes into
 * binary `.wnite` Cluster DAGs (`<outDir>/<assetId>.wnite`) so city simulators can stream
 * the entire architectural catalog at runtime with zero main-thread `buildClusterDAG` stalls.
 *
 * Usage:
 *   tsx packages/catalog/scripts/bake-catalog-wnite.ts [--out <dir>] [--only id1,id2,...]
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let outDir = path.resolve(process.cwd(), 'packages/catalog/assets/generated-wnite');
  let onlyIds: Set<string> | null = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) {
      outDir = path.resolve(process.cwd(), args[++i]);
    } else if (args[i] === '--only' && args[i + 1]) {
      onlyIds = new Set(
        args[++i]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
    }
  }

  await fs.mkdir(outDir, { recursive: true });
  const registry = createDefaultCatalogRegistry();
  const manifests = registry
    .listManifests()
    .filter((m) => !onlyIds || onlyIds.has(m.id));

  console.log(`Baking ${manifests.length} catalog micro-meshes to .wnite DAGs in ${outDir}...`);
  let totalBytes = 0;
  let totalTris = 0;

  for (let idx = 0; idx < manifests.length; idx++) {
    const manifest = manifests[idx];
    const raw = await registry.loadMesh(manifest.id);
    const tris = Math.floor(raw.indices.length / 3);
    const dag = await buildClusterDAG(raw, {
      normalWeight: 0.35,
      uvWeight: 0.02,
    });
    const bytes = new Uint8Array(encodeWnite(dag));
    const outPath = path.join(outDir, `${manifest.id}.wnite`);
    await fs.writeFile(outPath, bytes);
    totalBytes += bytes.byteLength;
    totalTris += tris;
    if ((idx + 1) % 25 === 0 || idx === manifests.length - 1) {
      console.log(
        `  [${idx + 1}/${manifests.length}] ${manifest.id.padEnd(32)} | ${tris.toString().padStart(5)} tris | ${(bytes.byteLength / 1024).toFixed(1)} KB`
      );
    }
  }

  console.log(
    `\nDone! Baked ${manifests.length} .wnite DAGs (${totalTris.toLocaleString()} LOD-0 tris, ${(totalBytes / (1024 * 1024)).toFixed(2)} MB total).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
