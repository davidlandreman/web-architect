import { NodeIO } from '@gltf-transform/core';
import {
  CatalogAssetManifestSchema,
  type CatalogAssetManifest,
  type RawMeshData,
} from '@web-architect/core';

export interface LoadedGlbAsset {
  manifest: CatalogAssetManifest;
  mesh: RawMeshData;
}

/**
 * Load a `.glb` / `.gltf` file (from Meshy, Blender, etc.) into Webnite-compatible `RawMeshData`,
 * flattening node transforms and optionally normalizing pivot & metric scale to match a
 * `CatalogAssetManifest`.
 */
export async function loadGlbRawMesh(
  uriOrBytes: string | Uint8Array,
  options: {
    /** Normalize bottom-center to (0, 0, 0) and scale to match target bounds if provided. */
    normalizeToBounds?: { width: number; height: number; depth: number };
    /** Center X/Z and place minY at 0 (default true). */
    groundPivot?: boolean;
  } = {}
): Promise<RawMeshData> {
  const io = new NodeIO();
  const doc =
    typeof uriOrBytes === 'string'
      ? await io.read(uriOrBytes)
      : await io.readBinary(uriOrBytes);

  const root = doc.getRoot();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let vertexOffset = 0;

  // Traverse nodes with world matrices when present, else fall back to raw mesh list
  const nodes = root.listNodes().filter((n) => n.getMesh() !== null);
  const items: Array<{ mesh: ReturnType<typeof root.listMeshes>[number]; matrix: number[] | null }> =
    nodes.length > 0
      ? nodes.map((n) => ({ mesh: n.getMesh()!, matrix: Array.from(n.getWorldMatrix()) }))
      : root.listMeshes().map((m) => ({ mesh: m, matrix: null }));

  for (const { mesh, matrix } of items) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION');
      if (!posAcc) continue;
      const normAcc = prim.getAttribute('NORMAL');
      const uvAcc = prim.getAttribute('TEXCOORD_0');
      const idxAcc = prim.getIndices();

      const count = posAcc.getCount();
      const pos = [0, 0, 0];
      const norm = [0, 1, 0];
      const uv = [0, 0];

      for (let i = 0; i < count; i++) {
        posAcc.getElement(i, pos);
        let px = pos[0];
        let py = pos[1];
        let pz = pos[2];
        if (matrix) {
          const m = matrix;
          const tx = m[0] * px + m[4] * py + m[8] * pz + m[12];
          const ty = m[1] * px + m[5] * py + m[9] * pz + m[13];
          const tz = m[2] * px + m[6] * py + m[10] * pz + m[14];
          px = tx;
          py = ty;
          pz = tz;
        }
        positions.push(px, py, pz);

        if (normAcc) {
          normAcc.getElement(i, norm);
          let nx = norm[0];
          let ny = norm[1];
          let nz = norm[2];
          if (matrix) {
            const m = matrix;
            const rnx = m[0] * nx + m[4] * ny + m[8] * nz;
            const rny = m[1] * nx + m[5] * ny + m[9] * nz;
            const rnz = m[2] * nx + m[6] * ny + m[10] * nz;
            const len = Math.hypot(rnx, rny, rnz) || 1;
            nx = rnx / len;
            ny = rny / len;
            nz = rnz / len;
          }
          normals.push(nx, ny, nz);
        } else {
          normals.push(0, 1, 0);
        }

        if (uvAcc) {
          uvAcc.getElement(i, uv);
          uvs.push(uv[0], uv[1]);
        } else {
          uvs.push(0, 0);
        }
      }

      if (idxAcc) {
        for (let i = 0; i < idxAcc.getCount(); i++) {
          indices.push(idxAcc.getScalar(i) + vertexOffset);
        }
      } else {
        for (let i = 0; i < count; i++) {
          indices.push(i + vertexOffset);
        }
      }

      vertexOffset += count;
    }
  }

  const raw: RawMeshData = {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
  };

  // Recompute flat face normals if source lacked normals
  if (raw.positions.length > 0) {
    ensureValidNormals(raw);
  }

  if (options.groundPivot !== false || options.normalizeToBounds) {
    normalizeRawMesh(raw, options.groundPivot !== false, options.normalizeToBounds);
  }

  return raw;
}

/** Export any `RawMeshData` to a standalone binary `.glb` buffer (useful for exporting procedural catalog assets!). */
export async function exportRawMeshToGlb(mesh: RawMeshData, name = 'asset'): Promise<Uint8Array> {
  const { Document } = await import('@gltf-transform/core');
  const doc = new Document();
  const buffer = doc.createBuffer();

  const posAcc = doc.createAccessor().setType('VEC3').setArray(mesh.positions).setBuffer(buffer);
  const normAcc = doc.createAccessor().setType('VEC3').setArray(mesh.normals).setBuffer(buffer);
  const uvAcc = doc.createAccessor().setType('VEC2').setArray(mesh.uvs).setBuffer(buffer);
  const idxAcc = doc.createAccessor().setType('SCALAR').setArray(mesh.indices).setBuffer(buffer);

  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', posAcc)
    .setAttribute('NORMAL', normAcc)
    .setAttribute('TEXCOORD_0', uvAcc)
    .setIndices(idxAcc);

  const gltfMesh = doc.createMesh(name).addPrimitive(prim);
  const node = doc.createNode(name).setMesh(gltfMesh);
  doc.createScene('Scene').addChild(node);

  const io = new NodeIO();
  return io.writeBinary(doc);
}

export function validateCatalogManifest(input: unknown): CatalogAssetManifest {
  return CatalogAssetManifestSchema.parse(input);
}

function normalizeRawMesh(
  mesh: RawMeshData,
  groundPivot: boolean,
  targetBounds?: { width: number; height: number; depth: number }
): void {
  const vCount = mesh.positions.length / 3;
  if (vCount === 0) return;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < vCount; i++) {
    const x = mesh.positions[i * 3];
    const y = mesh.positions[i * 3 + 1];
    const z = mesh.positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const cx = (minX + maxX) * 0.5;
  const cy = groundPivot ? minY : (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  let sx = 1;
  let sy = 1;
  let sz = 1;
  if (targetBounds) {
    const curMax = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-4);
    const tgtMax = Math.max(targetBounds.width, targetBounds.height, targetBounds.depth);
    const uniformScale = tgtMax / curMax;
    sx = uniformScale;
    sy = uniformScale;
    sz = uniformScale;
  }

  for (let i = 0; i < vCount; i++) {
    mesh.positions[i * 3] = (mesh.positions[i * 3] - cx) * sx;
    mesh.positions[i * 3 + 1] = (mesh.positions[i * 3 + 1] - cy) * sy;
    mesh.positions[i * 3 + 2] = (mesh.positions[i * 3 + 2] - cz) * sz;
  }
}

function ensureValidNormals(mesh: RawMeshData): void {
  let zeroCount = 0;
  const vCount = mesh.positions.length / 3;
  for (let i = 0; i < vCount; i++) {
    const len = Math.hypot(mesh.normals[i * 3], mesh.normals[i * 3 + 1], mesh.normals[i * 3 + 2]);
    if (len < 0.1) zeroCount++;
  }
  if (zeroCount === 0) return;

  mesh.normals.fill(0);
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = mesh.indices[i] * 3;
    const b = mesh.indices[i + 1] * 3;
    const c = mesh.indices[i + 2] * 3;
    const abx = mesh.positions[b] - mesh.positions[a];
    const aby = mesh.positions[b + 1] - mesh.positions[a + 1];
    const abz = mesh.positions[b + 2] - mesh.positions[a + 2];
    const acx = mesh.positions[c] - mesh.positions[a];
    const acy = mesh.positions[c + 1] - mesh.positions[a + 1];
    const acz = mesh.positions[c + 2] - mesh.positions[a + 2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    for (const idx of [a, b, c]) {
      mesh.normals[idx] += nx;
      mesh.normals[idx + 1] += ny;
      mesh.normals[idx + 2] += nz;
    }
  }
  for (let i = 0; i < vCount; i++) {
    const len = Math.hypot(mesh.normals[i * 3], mesh.normals[i * 3 + 1], mesh.normals[i * 3 + 2]) || 1;
    mesh.normals[i * 3] /= len;
    mesh.normals[i * 3 + 1] /= len;
    mesh.normals[i * 3 + 2] /= len;
  }
}
