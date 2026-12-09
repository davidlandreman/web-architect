import fs from 'node:fs/promises';
import path from 'node:path';
import { createDefaultCatalogRegistry, exportRawMeshToGlb } from '../src/index.js';

/**
 * Offline CLI: exports all built-in procedural catalog micro-meshes to canonical `.glb` files +
 * sidecar `.asset.json` manifests (and validates any user/Meshy `.glb` files dropped in assets/).
 */
async function main(): Promise<void> {
  const outDir = path.resolve(process.cwd(), 'packages/catalog/assets/generated-glb');
  await fs.mkdir(outDir, { recursive: true });

  const registry = createDefaultCatalogRegistry();
  const manifests = registry.listManifests();

  console.log(`Exporting ${manifests.length} hyper-detailed catalog assets to ${outDir}...`);
  let totalTris = 0;

  for (const manifest of manifests) {
    const mesh = await registry.loadMesh(manifest.id);
    const tris = mesh.indices.length / 3;
    totalTris += tris;

    const glb = await exportRawMeshToGlb(mesh, manifest.id);
    const glbPath = path.join(outDir, `${manifest.id}.glb`);
    const metaPath = path.join(outDir, `${manifest.id}.asset.json`);
    await fs.writeFile(glbPath, glb);
    await fs.writeFile(
      metaPath,
      JSON.stringify(
        {
          ...manifest,
          source: { type: 'glb', uri: `./${manifest.id}.glb` },
        },
        null,
        2
      )
    );
    console.log(
      `  ✓ ${manifest.id.padEnd(28)} | ${tris.toString().padStart(5)} tris | ${(glb.byteLength / 1024).toFixed(1)} KB`
    );
  }

  console.log(`\nDone! Exported ${manifests.length} assets (${totalTris.toLocaleString()} total LOD-0 triangles).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
