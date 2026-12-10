import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import type {
  CatalogAssetManifest,
  CompiledBuilding,
  RGBTuple,
  RawMeshData,
  ShellRole,
} from '@web-architect/core';

/** Structural catalog interface compatible with `CatalogRegistry` across package boundaries. */
export interface CatalogRegistryLike {
  getManifest(id: string): CatalogAssetManifest | undefined;
  listManifests(): CatalogAssetManifest[];
  loadMesh(id: string): Promise<RawMeshData>;
}

export type BuildingRenderMode = 'realism' | 'stylized';

export type CatalogCategory = CatalogAssetManifest['category'];

/** High-frequency micro-ornament categories pruned in stylized / cartoon mode. */
export const DEFAULT_STYLIZED_EXCLUDED_CATEGORIES: readonly CatalogCategory[] = [
  'cornice_bracket',
  'quoin',
  'balcony_bracket',
  'sconce',
  'window_accessory',
  'interior_blinds',
  'interior_curtains',
  'interior_radiator',
  'interior_light',
  'interior_column',
  'gable_vent',
  'facade_ornament',
];

/** Exterior architectural shell roles kept in stylized / cartoon mode (skips interior rooms). */
export const DEFAULT_STYLIZED_SHELL_ROLES: readonly ShellRole[] = [
  'exterior_wall',
  'base_wall',
  'roof',
  'trim_sweep',
  'balcony_slab',
  'deck_surface',
  'metal_trim',
];

export interface StylizedBuildingOptions {
  /** Subtle saturation lift applied to palette RGB colors for vibrant diorama readability (default 1.08). */
  readonly paletteSaturationBoost?: number;
  /** Gentle brightness lift applied to palette RGB colors (default 1.04). */
  readonly paletteBrightnessBoost?: number;
  /** Catalog categories omitted from stylized proxy generation (defaults to micro-ornament & interiors). */
  readonly excludeCategories?: readonly CatalogCategory[];
  /** Shell roles included in the merged stylized solid mesh (defaults to exterior silhouette roles). */
  readonly includeShellRoles?: readonly ShellRole[];
}

export interface StylizedBuildingGeometry {
  /** Single merged flat-shaded vertex-colored solid mesh (position, normal, color). */
  readonly solidGeometry: THREE.BufferGeometry;
  /** Non-indexed stylized window pane quads (6 vertices = 2 tris per pane) ready for per-pane emissive twinkling. */
  readonly windowGeometry: THREE.BufferGeometry | null;
  readonly solidTriangles: number;
  readonly windowPaneCount: number;
}

function stylizeColor(
  rgb: RGBTuple,
  satBoost: number,
  brightBoost: number
): [number, number, number] {
  const luma = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  const r = Math.min(1, Math.max(0, (luma + (rgb[0] - luma) * satBoost) * brightBoost));
  const g = Math.min(1, Math.max(0, (luma + (rgb[1] - luma) * satBoost) * brightBoost));
  const b = Math.min(1, Math.max(0, (luma + (rgb[2] - luma) * satBoost) * brightBoost));
  return [r, g, b];
}

class FlatVertexColorBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];

  appendTriangle(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    r: number,
    g: number,
    b: number
  ): void {
    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return;
    nx /= len;
    ny /= len;
    nz /= len;

    this.positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.colors.push(r, g, b, r, g, b, r, g, b);
  }

  appendRawMesh(raw: RawMeshData, color: readonly [number, number, number]): void {
    const pos = raw.positions;
    const idx = raw.indices;
    const [r, g, b] = color;
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const i0 = idx[i] * 3;
      const i1 = idx[i + 1] * 3;
      const i2 = idx[i + 2] * 3;
      this.appendTriangle(
        pos[i0],
        pos[i0 + 1],
        pos[i0 + 2],
        pos[i1],
        pos[i1 + 1],
        pos[i1 + 2],
        pos[i2],
        pos[i2 + 1],
        pos[i2 + 2],
        r,
        g,
        b
      );
    }
  }

  /**
   * Append an axis-aligned local-space box transformed by a 4x4 column-major placement matrix.
   * Local bounds follow web-architect's bottom-center pivot convention.
   */
  appendTransformedBox(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    m: ArrayLike<number>,
    color: readonly [number, number, number]
  ): void {
    const [r, g, b] = color;
    const m0 = m[0],
      m1 = m[1],
      m2 = m[2];
    const m4 = m[4],
      m5 = m[5],
      m6 = m[6];
    const m8 = m[8],
      m9 = m[9],
      m10 = m[10];
    const m12 = m[12],
      m13 = m[13],
      m14 = m[14];

    const tx = (x: number, y: number, z: number) => m0 * x + m4 * y + m8 * z + m12;
    const ty = (x: number, y: number, z: number) => m1 * x + m5 * y + m9 * z + m13;
    const tz = (x: number, y: number, z: number) => m2 * x + m6 * y + m10 * z + m14;

    // 8 transformed corners
    const c000 = [tx(x0, y0, z0), ty(x0, y0, z0), tz(x0, y0, z0)] as const;
    const c100 = [tx(x1, y0, z0), ty(x1, y0, z0), tz(x1, y0, z0)] as const;
    const c110 = [tx(x1, y1, z0), ty(x1, y1, z0), tz(x1, y1, z0)] as const;
    const c010 = [tx(x0, y1, z0), ty(x0, y1, z0), tz(x0, y1, z0)] as const;
    const c001 = [tx(x0, y0, z1), ty(x0, y0, z1), tz(x0, y0, z1)] as const;
    const c101 = [tx(x1, y0, z1), ty(x1, y0, z1), tz(x1, y0, z1)] as const;
    const c111 = [tx(x1, y1, z1), ty(x1, y1, z1), tz(x1, y1, z1)] as const;
    const c011 = [tx(x0, y1, z1), ty(x0, y1, z1), tz(x0, y1, z1)] as const;

    const quad = (
      a: readonly [number, number, number],
      bPt: readonly [number, number, number],
      c: readonly [number, number, number],
      d: readonly [number, number, number]
    ) => {
      this.appendTriangle(a[0], a[1], a[2], bPt[0], bPt[1], bPt[2], c[0], c[1], c[2], r, g, b);
      this.appendTriangle(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], r, g, b);
    };

    // Outward-wound 6 faces
    quad(c001, c101, c111, c011); // +Z front
    quad(c100, c000, c010, c110); // -Z back
    quad(c101, c100, c110, c111); // +X right
    quad(c000, c001, c011, c010); // -X left
    quad(c011, c111, c110, c010); // +Y top
    quad(c000, c100, c101, c001); // -Y bottom
  }

  toBufferGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.computeBoundingSphere();
    return geo;
  }
}

function appendCatalogStylizedProxy(
  builder: FlatVertexColorBuilder,
  manifest: CatalogAssetManifest,
  matrix: ArrayLike<number>,
  color: readonly [number, number, number],
  darkAccent: readonly [number, number, number]
): void {
  const { width: w, height: h, depth: d } = manifest.bounds;
  const hw = w * 0.5;
  const zBack = -Math.max(0.04, manifest.embedDepth);
  const zFront = Math.max(0.05, manifest.protrusionDepth || d * 0.5);

  switch (manifest.category) {
    case 'window':
    case 'curtain_module': {
      // Crisp 4-bar stylized window frame + sill + center horizontal transom bar (~48 tris)
      const frameT = Math.min(0.11, Math.max(0.055, w * 0.075));
      const sillExt = Math.min(0.08, frameT * 0.85);
      // Bottom sill (slightly deeper)
      builder.appendTransformedBox(
        -hw - sillExt,
        0,
        zBack,
        hw + sillExt,
        frameT * 1.15,
        zFront + 0.045,
        matrix,
        color
      );
      // Top header lintel
      builder.appendTransformedBox(
        -hw - sillExt * 0.5,
        h - frameT * 1.25,
        zBack,
        hw + sillExt * 0.5,
        h + 0.02,
        zFront + 0.03,
        matrix,
        color
      );
      // Left & right jambs
      builder.appendTransformedBox(-hw, frameT, zBack, -hw + frameT, h - frameT, zFront, matrix, color);
      builder.appendTransformedBox(hw - frameT, frameT, zBack, hw, h - frameT, zFront, matrix, color);
      // Center meeting rail
      const midY = h * 0.52;
      builder.appendTransformedBox(
        -hw + frameT,
        midY - 0.025,
        zBack * 0.5,
        hw - frameT,
        midY + 0.025,
        zFront * 0.8,
        matrix,
        color
      );
      break;
    }

    case 'door': {
      const frameT = Math.min(0.12, w * 0.09);
      builder.appendTransformedBox(-hw, 0, zBack, -hw + frameT, h, zFront, matrix, color);
      builder.appendTransformedBox(hw - frameT, 0, zBack, hw, h, zFront, matrix, color);
      builder.appendTransformedBox(-hw, h - frameT, zBack, hw, h, zFront + 0.03, matrix, color);
      builder.appendTransformedBox(
        -hw + frameT,
        0.02,
        zBack,
        hw - frameT,
        h - frameT,
        zFront * 0.45,
        matrix,
        darkAccent
      );
      break;
    }

    case 'storefront': {
      const pierW = Math.min(0.22, w * 0.08);
      const bulkheadH = Math.min(0.62, h * 0.18);
      const headerH = Math.min(0.38, h * 0.12);
      builder.appendTransformedBox(-hw, 0, zBack, -hw + pierW, h, zFront, matrix, color);
      builder.appendTransformedBox(hw - pierW, 0, zBack, hw, h, zFront, matrix, color);
      builder.appendTransformedBox(-hw, 0, zBack, hw, bulkheadH, zFront * 0.9, matrix, color);
      builder.appendTransformedBox(-hw, h - headerH, zBack, hw, h, zFront + 0.05, matrix, color);
      break;
    }

    case 'awning': {
      // Crisp sloped diorama canopy slab
      const zOut = Math.max(0.65, d);
      builder.appendTransformedBox(-hw, h * 0.45, 0, hw, h, zOut * 0.55, matrix, color);
      builder.appendTransformedBox(-hw, 0, zOut * 0.35, hw, h * 0.55, zOut, matrix, color);
      break;
    }

    case 'garage_door': {
      const trimT = 0.12;
      builder.appendTransformedBox(-hw, 0, zBack, -hw + trimT, h, zFront + 0.02, matrix, darkAccent);
      builder.appendTransformedBox(hw - trimT, 0, zBack, hw, h, zFront + 0.02, matrix, darkAccent);
      builder.appendTransformedBox(-hw, h - trimT, zBack, hw, h, zFront + 0.03, matrix, darkAccent);
      builder.appendTransformedBox(
        -hw + trimT,
        0.01,
        zBack,
        hw - trimT,
        h - trimT,
        zFront * 0.4,
        matrix,
        color
      );
      break;
    }

    case 'porch_column':
    case 'pilaster': {
      const colW = Math.max(0.14, Math.min(w, d));
      const hcw = colW * 0.5;
      builder.appendTransformedBox(-hcw, 0, -hcw, hcw, h, hcw, matrix, color);
      builder.appendTransformedBox(
        -hcw * 1.25,
        h - 0.14,
        -hcw * 1.25,
        hcw * 1.25,
        h,
        hcw * 1.25,
        matrix,
        color
      );
      break;
    }

    case 'balcony_railing': {
      const railH = Math.max(0.85, h);
      const t = 0.06;
      builder.appendTransformedBox(-hw, railH - t, -t, hw, railH, t, matrix, color);
      builder.appendTransformedBox(-hw, 0.06, -t * 0.8, hw, 0.12, t * 0.8, matrix, color);
      const posts = Math.max(2, Math.min(5, Math.round(w / 0.85) + 1));
      for (let i = 0; i < posts; i++) {
        const px = -hw + (w * i) / (posts - 1);
        builder.appendTransformedBox(px - 0.03, 0, -0.03, px + 0.03, railH, 0.03, matrix, color);
      }
      break;
    }

    case 'dormer': {
      const zOut = Math.max(0.6, d);
      builder.appendTransformedBox(-hw, 0, -zOut * 0.5, hw, h * 0.72, zOut * 0.5, matrix, color);
      builder.appendTransformedBox(
        -hw - 0.08,
        h * 0.72,
        -zOut * 0.55,
        hw + 0.08,
        h,
        zOut * 0.58,
        matrix,
        darkAccent
      );
      break;
    }

    case 'rooftop_water_tower': {
      const legH = h * 0.36;
      const tankR = hw * 0.78;
      // Chunky base trestle + octagonal-style box tank + cap
      builder.appendTransformedBox(-tankR * 0.75, 0, -tankR * 0.75, tankR * 0.75, legH, tankR * 0.75, matrix, darkAccent);
      builder.appendTransformedBox(-tankR, legH, -tankR, tankR, h * 0.84, tankR, matrix, color);
      builder.appendTransformedBox(
        -tankR * 0.82,
        h * 0.84,
        -tankR * 0.82,
        tankR * 0.82,
        h,
        tankR * 0.82,
        matrix,
        darkAccent
      );
      break;
    }

    default: {
      // Rooftop HVAC, chimneys, bulkheads, skylights, cupolas, pergolas, planters, vents, signage, fire escapes
      const hd = Math.max(0.06, d * 0.5);
      builder.appendTransformedBox(-hw, 0, -hd, hw, h, hd, matrix, color);
      break;
    }
  }
}

/**
 * Converts a `CompiledBuilding`'s indexed glass panes into non-indexed quads (6 vertices per pane)
 * so Stylized / Cartoon renderers can drive lively per-pane night window illumination.
 */
export function buildStylizedWindowGeometry(
  building: CompiledBuilding
): { geometry: THREE.BufferGeometry; paneCount: number } | null {
  const gp = building.glassPanes;
  if (gp.indices.length < 3) return null;

  const triCount = Math.floor(gp.indices.length / 3);
  const vertCount = triCount * 3;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  for (let i = 0; i < vertCount; i++) {
    const src = gp.indices[i];
    positions[i * 3] = gp.positions[src * 3];
    positions[i * 3 + 1] = gp.positions[src * 3 + 1];
    positions[i * 3 + 2] = gp.positions[src * 3 + 2];
    normals[i * 3] = gp.normals[src * 3];
    normals[i * 3 + 1] = gp.normals[src * 3 + 1];
    normals[i * 3 + 2] = gp.normals[src * 3 + 2];
    uvs[i * 2] = gp.uvs[src * 2];
    uvs[i * 2 + 1] = gp.uvs[src * 2 + 1];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeBoundingSphere();

  return {
    geometry: geo,
    paneCount: Math.max(1, Math.floor(vertCount / 6)),
  };
}

/**
 * Compiles a `CompiledBuilding` into a zero-Webnite, low-poly flat-shaded Stylized / Cartoon
 * representation preserving the exact architectural silhouette, roof, porches, garage, and
 * color palette while pruning micro-ornament and substituting crisp low-poly proxies for
 * structural catalog openings.
 */
export function buildStylizedBuildingGeometry(
  building: CompiledBuilding,
  catalog: CatalogRegistryLike,
  options: StylizedBuildingOptions = {}
): StylizedBuildingGeometry {
  const satBoost = options.paletteSaturationBoost ?? 1.08;
  const brightBoost = options.paletteBrightnessBoost ?? 1.04;
  const excluded = new Set<CatalogCategory>(
    options.excludeCategories ?? DEFAULT_STYLIZED_EXCLUDED_CATEGORIES
  );
  const includedRoles = new Set<ShellRole>(
    options.includeShellRoles ?? DEFAULT_STYLIZED_SHELL_ROLES
  );

  const builder = new FlatVertexColorBuilder();

  // 1. Merge exterior architectural silhouette shells with stylized flat vertex colors
  for (const shell of building.shells) {
    if (!includedRoles.has(shell.role)) continue;
    if (shell.mesh.indices.length < 3) continue;
    const col = stylizeColor(shell.color, satBoost, brightBoost);
    builder.appendRawMesh(shell.mesh, col);
  }

  // 2. Replace structural catalog openings with crisp low-poly proxies (micro-ornament skipped!)
  const darkAccent = stylizeColor(building.grammar.palette.metal, satBoost, brightBoost * 0.9);
  for (const inst of building.instances) {
    const manifest = catalog.getManifest(inst.assetId);
    if (!manifest) continue;
    if (excluded.has(manifest.category)) continue;
    const rawCol = inst.color ?? manifest.defaultColor ?? building.grammar.palette.trim;
    const col = stylizeColor(rawCol, satBoost, brightBoost);
    appendCatalogStylizedProxy(builder, manifest, inst.matrix, col, darkAccent);
  }

  const solidGeometry = builder.toBufferGeometry();
  const win = buildStylizedWindowGeometry(building);

  return {
    solidGeometry,
    windowGeometry: win?.geometry ?? null,
    solidTriangles: Math.floor(builder.positions.length / 9),
    windowPaneCount: win?.paneCount ?? 0,
  };
}

/**
 * Creates a clean flat-shaded diorama material for stylized / cartoon buildings.
 */
export function createStylizedSolidMaterial(
  options: { roughness?: number; metalness?: number; flatShading?: boolean } = {}
): MeshStandardNodeMaterial {
  return new MeshStandardNodeMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: options.roughness ?? 0.86,
    metalness: options.metalness ?? 0.04,
    flatShading: options.flatShading ?? true,
  });
}
