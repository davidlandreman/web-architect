import {
  edgeInwardNormalXZ,
  edgeLength2D,
  edgeOutwardNormalXZ,
  ensureHoleWinding,
  ensureOuterWinding,
  intersectLines2D,
  triangulatePolygonXZ,
} from '../math/polygon.js';
import type { BuildingBounds, RawMeshData, Vec2, Vec3 } from '../schema/index.js';

/**
 * High-performance indexed 3D triangle mesh builder for crisp, hard-edged architectural geometry.
 * Outputs `RawMeshData` directly compatible with Webnite's `buildClusterDAG`.
 */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  get triangleCount(): number {
    return this.indices.length / 3;
  }

  addVertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0): number {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    return idx;
  }

  /** Add a flat-shaded triangle (auto-computes unit outward normal from CCW winding). */
  addFlatTri(a: Vec3, b: Vec3, c: Vec3, uvA: Vec2 = [0, 0], uvB: Vec2 = [1, 0], uvC: Vec2 = [1, 1]): void {
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acy = c[1] - a[1];
    const acz = c[2] - a[2];

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    const inv = 1 / len;
    const unx = nx * inv;
    const uny = ny * inv;
    const unz = nz * inv;

    const i0 = this.addVertex(a[0], a[1], a[2], unx, uny, unz, uvA[0], uvA[1]);
    const i1 = this.addVertex(b[0], b[1], b[2], unx, uny, unz, uvB[0], uvB[1]);
    const i2 = this.addVertex(c[0], c[1], c[2], unx, uny, unz, uvC[0], uvC[1]);
    this.indices.push(i0, i1, i2);
  }

  /**
   * Add a flat-shaded quad `(a, b, c, d)` wound CCW when looking at its outward face.
   * Emits triangles `(a, b, c)` and `(a, c, d)`.
   */
  addQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, uvScale = 1): void {
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const adx = d[0] - a[0];
    const ady = d[1] - a[1];
    const adz = d[2] - a[2];

    const nx = aby * adz - abz * ady;
    const ny = abz * adx - abx * adz;
    const nz = abx * ady - aby * adx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    const inv = 1 / len;
    const unx = nx * inv;
    const uny = ny * inv;
    const unz = nz * inv;

    const w = Math.hypot(abx, aby, abz) * uvScale;
    const h = Math.hypot(adx, ady, adz) * uvScale;

    const i0 = this.addVertex(a[0], a[1], a[2], unx, uny, unz, 0, 0);
    const i1 = this.addVertex(b[0], b[1], b[2], unx, uny, unz, w, 0);
    const i2 = this.addVertex(c[0], c[1], c[2], unx, uny, unz, w, h);
    const i3 = this.addVertex(d[0], d[1], d[2], unx, uny, unz, 0, h);
    this.indices.push(i0, i1, i2, i0, i2, i3);
  }

  /** Add an axis-aligned solid box `[minX..maxX] x [minY..maxY] x [minZ..maxZ]`. */
  addBox(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number
  ): void {
    if (maxX <= minX + 1e-6 || maxY <= minY + 1e-6 || maxZ <= minZ + 1e-6) return;
    // +Z front
    this.addQuad([minX, minY, maxZ], [maxX, minY, maxZ], [maxX, maxY, maxZ], [minX, maxY, maxZ]);
    // -Z back
    this.addQuad([maxX, minY, minZ], [minX, minY, minZ], [minX, maxY, minZ], [maxX, maxY, minZ]);
    // +X right
    this.addQuad([maxX, minY, maxZ], [maxX, minY, minZ], [maxX, maxY, minZ], [maxX, maxY, maxZ]);
    // -X left
    this.addQuad([minX, minY, minZ], [minX, minY, maxZ], [minX, maxY, maxZ], [minX, maxY, minZ]);
    // +Y top
    this.addQuad([minX, maxY, maxZ], [maxX, maxY, maxZ], [maxX, maxY, minZ], [minX, maxY, minZ]);
    // -Y bottom
    this.addQuad([minX, minY, minZ], [maxX, minY, minZ], [maxX, minY, maxZ], [minX, minY, maxZ]);
  }

  /** Add a centered box with chamfered/beveled edges for crisp architectural highlights. */
  addBeveledBox(
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    bevel = 0.015
  ): void {
    const b = Math.min(bevel, w * 0.2, h * 0.2, d * 0.2);
    if (b < 1e-4) {
      this.addBox(cx - w * 0.5, cy - h * 0.5, cz - d * 0.5, cx + w * 0.5, cy + h * 0.5, cz + d * 0.5);
      return;
    }
    const hw = w * 0.5;
    const hh = h * 0.5;
    const hd = d * 0.5;
    const iw = hw - b;
    const ih = hh - b;
    const id = hd - b;

    // 6 main faces (inset by bevel)
    // +Z
    this.addQuad([cx - iw, cy - ih, cz + hd], [cx + iw, cy - ih, cz + hd], [cx + iw, cy + ih, cz + hd], [cx - iw, cy + ih, cz + hd]);
    // -Z
    this.addQuad([cx + iw, cy - ih, cz - hd], [cx - iw, cy - ih, cz - hd], [cx - iw, cy + ih, cz - hd], [cx + iw, cy + ih, cz - hd]);
    // +X
    this.addQuad([cx + hw, cy - ih, cz + id], [cx + hw, cy - ih, cz - id], [cx + hw, cy + ih, cz - id], [cx + hw, cy + ih, cz + id]);
    // -X
    this.addQuad([cx - hw, cy - ih, cz - id], [cx - hw, cy - ih, cz + id], [cx - hw, cy + ih, cz + id], [cx - hw, cy + ih, cz - id]);
    // +Y
    this.addQuad([cx - iw, cy + hh, cz + id], [cx + iw, cy + hh, cz + id], [cx + iw, cy + hh, cz - id], [cx - iw, cy + hh, cz - id]);
    // -Y
    this.addQuad([cx - iw, cy - hh, cz - id], [cx + iw, cy - hh, cz - id], [cx + iw, cy - hh, cz + id], [cx - iw, cy - hh, cz + id]);

    // 12 beveled edge strips
    // Top 4 edges
    this.addQuad([cx - iw, cy + ih, cz + hd], [cx + iw, cy + ih, cz + hd], [cx + iw, cy + hh, cz + id], [cx - iw, cy + hh, cz + id]);
    this.addQuad([cx + iw, cy + ih, cz - hd], [cx - iw, cy + ih, cz - hd], [cx - iw, cy + hh, cz - id], [cx + iw, cy + hh, cz - id]);
    this.addQuad([cx + hw, cy + ih, cz + id], [cx + hw, cy + ih, cz - id], [cx + iw, cy + hh, cz - id], [cx + iw, cy + hh, cz + id]);
    this.addQuad([cx - hw, cy + ih, cz - id], [cx - hw, cy + ih, cz + id], [cx - iw, cy + hh, cz + id], [cx - iw, cy + hh, cz - id]);
    // Bottom 4 edges
    this.addQuad([cx - iw, cy - hh, cz + id], [cx + iw, cy - hh, cz + id], [cx + iw, cy - ih, cz + hd], [cx - iw, cy - ih, cz + hd]);
    this.addQuad([cx + iw, cy - hh, cz - id], [cx - iw, cy - hh, cz - id], [cx - iw, cy - ih, cz - hd], [cx + iw, cy - ih, cz - hd]);
    this.addQuad([cx + iw, cy - hh, cz + id], [cx + iw, cy - hh, cz - id], [cx + hw, cy - ih, cz - id], [cx + hw, cy - ih, cz + id]);
    this.addQuad([cx - iw, cy - hh, cz - id], [cx - iw, cy - hh, cz + id], [cx - hw, cy - ih, cz + id], [cx - hw, cy - ih, cz - id]);
    // Vertical 4 edges
    this.addQuad([cx + iw, cy - ih, cz + hd], [cx + hw, cy - ih, cz + id], [cx + hw, cy + ih, cz + id], [cx + iw, cy + ih, cz + hd]);
    this.addQuad([cx - hw, cy - ih, cz + id], [cx - iw, cy - ih, cz + hd], [cx - iw, cy + ih, cz + hd], [cx - hw, cy + ih, cz + id]);
    this.addQuad([cx + hw, cy - ih, cz - id], [cx + iw, cy - ih, cz - hd], [cx + iw, cy + ih, cz - hd], [cx + hw, cy + ih, cz - id]);
    this.addQuad([cx - iw, cy - ih, cz - hd], [cx - hw, cy - ih, cz - id], [cx - hw, cy + ih, cz - id], [cx - iw, cy + ih, cz - hd]);

    // 8 corner triangles
    this.addFlatTri([cx + iw, cy + ih, cz + hd], [cx + hw, cy + ih, cz + id], [cx + iw, cy + hh, cz + id]);
    this.addFlatTri([cx - hw, cy + ih, cz + id], [cx - iw, cy + ih, cz + hd], [cx - iw, cy + hh, cz + id]);
    this.addFlatTri([cx + hw, cy + ih, cz - id], [cx + iw, cy + ih, cz - hd], [cx + iw, cy + hh, cz - id]);
    this.addFlatTri([cx - iw, cy + ih, cz - hd], [cx - hw, cy + ih, cz - id], [cx - iw, cy + hh, cz - id]);

    this.addFlatTri([cx + hw, cy - ih, cz + id], [cx + iw, cy - ih, cz + hd], [cx + iw, cy - hh, cz + id]);
    this.addFlatTri([cx - iw, cy - ih, cz + hd], [cx - hw, cy - ih, cz + id], [cx - iw, cy - hh, cz + id]);
    this.addFlatTri([cx + iw, cy - ih, cz - hd], [cx + hw, cy - ih, cz - id], [cx + iw, cy - hh, cz - id]);
    this.addFlatTri([cx - hw, cy - ih, cz - id], [cx - iw, cy - ih, cz - hd], [cx - iw, cy - hh, cz - id]);
  }

  /** Add a vertical cylinder/frustum centered at `(cx, cz)` from `y0` to `y1`. */
  addCylinder(
    cx: number,
    cz: number,
    y0: number,
    y1: number,
    radiusBottom: number,
    radiusTop = radiusBottom,
    segments = 16,
    capBottom = true,
    capTop = true
  ): void {
    const n = Math.max(3, segments);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      // CCW around +Y when viewed from outside: angle goes a1 -> a0 so outward normal points radially out
      const b0: Vec3 = [cx + c1 * radiusBottom, y0, cz + s1 * radiusBottom];
      const b1: Vec3 = [cx + c0 * radiusBottom, y0, cz + s0 * radiusBottom];
      const t1: Vec3 = [cx + c0 * radiusTop, y1, cz + s0 * radiusTop];
      const t0: Vec3 = [cx + c1 * radiusTop, y1, cz + s1 * radiusTop];
      this.addQuad(b0, b1, t1, t0);

      if (capTop && radiusTop > 1e-6) {
        this.addFlatTri([cx, y1, cz], t0, t1);
      }
      if (capBottom && radiusBottom > 1e-6) {
        this.addFlatTri([cx, y0, cz], b1, b0);
      }
    }
  }

  /**
   * Add a surface of revolution (lathe) around the vertical axis at `(cx, cz)` from a 2D profile
   * of `[radius, y]` points (ordered bottom-to-top).
   */
  addLathe(
    cx: number,
    cz: number,
    profile: readonly Vec2[],
    segments = 16,
    capEnds = true
  ): void {
    if (profile.length < 2) return;
    const n = Math.max(3, segments);
    for (let p = 0; p < profile.length - 1; p++) {
      const [r0, y0] = profile[p];
      const [r1, y1] = profile[p + 1];
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        const c0 = Math.cos(a0);
        const s0 = Math.sin(a0);
        const c1 = Math.cos(a1);
        const s1 = Math.sin(a1);
        const v00: Vec3 = [cx + c1 * r0, y0, cz + s1 * r0];
        const v10: Vec3 = [cx + c0 * r0, y0, cz + s0 * r0];
        const v11: Vec3 = [cx + c0 * r1, y1, cz + s0 * r1];
        const v01: Vec3 = [cx + c1 * r1, y1, cz + s1 * r1];
        if (r0 > 1e-6 && r1 > 1e-6) {
          this.addQuad(v00, v10, v11, v01);
        } else if (r0 <= 1e-6 && r1 > 1e-6) {
          this.addFlatTri([cx, y0, cz], v11, v01);
        } else if (r0 > 1e-6 && r1 <= 1e-6) {
          this.addFlatTri(v00, v10, [cx, y1, cz]);
        }
      }
    }
    if (capEnds) {
      const first = profile[0];
      const last = profile[profile.length - 1];
      if (first[0] > 1e-6) {
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2;
          const a1 = ((i + 1) / n) * Math.PI * 2;
          this.addFlatTri(
            [cx, first[1], cz],
            [cx + Math.cos(a0) * first[0], first[1], cz + Math.sin(a0) * first[0]],
            [cx + Math.cos(a1) * first[0], first[1], cz + Math.sin(a1) * first[0]]
          );
        }
      }
      if (last[0] > 1e-6) {
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2;
          const a1 = ((i + 1) / n) * Math.PI * 2;
          this.addFlatTri(
            [cx, last[1], cz],
            [cx + Math.cos(a1) * last[0], last[1], cz + Math.sin(a1) * last[0]],
            [cx + Math.cos(a0) * last[0], last[1], cz + Math.sin(a0) * last[0]]
          );
        }
      }
    }
  }

  /**
   * Add a solid horizontal extruded polygon slab (with optional courtyard holes) from `y0` to `y1`.
   */
  addPolygonSlab(
    outerInput: readonly Vec2[],
    y0: number,
    y1: number,
    holesInput: readonly (readonly Vec2[])[] = [],
    includeBottom = true,
    includeSides = true
  ): void {
    const outer = ensureOuterWinding(outerInput).outer;
    const holes = holesInput.map((h) => ensureHoleWinding(h));
    const { vertices, indices } = triangulatePolygonXZ(outer, holes);

    // Top face (+Y)
    for (let i = 0; i < indices.length; i += 3) {
      const a = vertices[indices[i]];
      const b = vertices[indices[i + 1]];
      const c = vertices[indices[i + 2]];
      this.addFlatTri([a[0], y1, a[1]], [b[0], y1, b[1]], [c[0], y1, c[1]]);
    }

    // Bottom face (-Y)
    if (includeBottom) {
      for (let i = 0; i < indices.length; i += 3) {
        const a = vertices[indices[i]];
        const b = vertices[indices[i + 1]];
        const c = vertices[indices[i + 2]];
        this.addFlatTri([a[0], y0, a[1]], [c[0], y0, c[1]], [b[0], y0, b[1]]);
      }
    }

    // Perimeter side walls
    if (includeSides && y1 > y0 + 1e-6) {
      for (let i = 0; i < outer.length; i++) {
        const a = outer[i];
        const b = outer[(i + 1) % outer.length];
        this.addQuad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]);
      }
      for (const hole of holes) {
        for (let i = 0; i < hole.length; i++) {
          const a = hole[i];
          const b = hole[(i + 1) % hole.length];
          this.addQuad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]);
        }
      }
    }
  }

  /**
   * Sweep a 2D molding/trim cross-section `[outwardOffset, verticalOffset]` cleanly around a closed
   * outer polygon ring at elevation `baseY` with exact mitered corners (handles both convex and
   * reflex corners!).
   *
   * `profile` is ordered bottom-to-top along the exterior silhouette (outward normal faces right
   * of profile tangent, i.e. away from building).
   */
  sweepProfileAlongRing(
    ringInput: readonly Vec2[],
    baseY: number,
    profile: readonly Vec2[],
    edgeMask?: readonly boolean[],
    miterLimit = 3.0
  ): void {
    if (profile.length < 2) return;
    const ring = ensureOuterWinding(ringInput).outer;
    const n = ring.length;

    // Precompute miter offset vectors at each vertex of the ring
    // For each profile offset `d`, vertex i shifts by `d * miterVec[i]`
    const miterVecs: Vec2[] = [];
    for (let i = 0; i < n; i++) {
      const prev = ring[(i - 1 + n) % n];
      const curr = ring[i];
      const next = ring[(i + 1) % n];

      const n0 = edgeOutwardNormalXZ(prev, curr);
      const n1 = edgeOutwardNormalXZ(curr, next);

      const d0x = curr[0] - prev[0];
      const d0z = curr[1] - prev[1];
      const l0 = Math.hypot(d0x, d0z) || 1;
      const d1x = next[0] - curr[0];
      const d1z = next[1] - curr[1];
      const l1 = Math.hypot(d1x, d1z) || 1;

      const inter = intersectLines2D(
        [curr[0] + n0[0], curr[1] + n0[1]],
        [d0x / l0, d0z / l0],
        [curr[0] + n1[0], curr[1] + n1[1]],
        [d1x / l1, d1z / l1]
      );

      if (!inter) {
        miterVecs.push(n1);
      } else {
        let mx = inter[0] - curr[0];
        let mz = inter[1] - curr[1];
        const mLen = Math.hypot(mx, mz);
        if (mLen > miterLimit) {
          mx = (mx / mLen) * miterLimit;
          mz = (mz / mLen) * miterLimit;
        }
        miterVecs.push([mx, mz]);
      }
    }

    for (let i = 0; i < n; i++) {
      if (edgeMask && !edgeMask[i]) continue;
      const a = ring[i];
      const b = ring[(i + 1) % n];
      const ma = miterVecs[i];
      const mb = miterVecs[(i + 1) % n];

      for (let p = 0; p < profile.length - 1; p++) {
        const [d0, y0] = profile[p];
        const [d1, y1] = profile[p + 1];

        const p00: Vec3 = [a[0] + ma[0] * d0, baseY + y0, a[1] + ma[1] * d0];
        const p10: Vec3 = [b[0] + mb[0] * d0, baseY + y0, b[1] + mb[1] * d0];
        const p11: Vec3 = [b[0] + mb[0] * d1, baseY + y1, b[1] + mb[1] * d1];
        const p01: Vec3 = [a[0] + ma[0] * d1, baseY + y1, a[1] + ma[1] * d1];
        this.addQuad(p00, p10, p11, p01);
      }

      // Close top & bottom back to wall plane (offset = 0) so the molding is watertight
      const first = profile[0];
      const last = profile[profile.length - 1];
      if (Math.abs(first[0]) > 1e-4) {
        const p00: Vec3 = [a[0], baseY + first[1], a[1]];
        const p10: Vec3 = [b[0], baseY + first[1], b[1]];
        const p11: Vec3 = [b[0] + mb[0] * first[0], baseY + first[1], b[1] + mb[1] * first[0]];
        const p01: Vec3 = [a[0] + ma[0] * first[0], baseY + first[1], a[1] + ma[1] * first[0]];
        this.addQuad(p00, p10, p11, p01);
      }
      if (Math.abs(last[0]) > 1e-4) {
        const p00: Vec3 = [a[0] + ma[0] * last[0], baseY + last[1], a[1] + ma[1] * last[0]];
        const p10: Vec3 = [b[0] + mb[0] * last[0], baseY + last[1], b[1] + mb[1] * last[0]];
        const p11: Vec3 = [b[0], baseY + last[1], b[1]];
        const p01: Vec3 = [a[0], baseY + last[1], a[1]];
        this.addQuad(p00, p10, p11, p01);
      }
    }
  }

  /**
   * Sweep a 2D cross-section along an open 2D polyline `(pts[0] -> pts[1] -> ...)`.
   * Great for eaves, gutters, balcony railings, and ridge caps.
   */
  sweepProfileAlongSegment(
    a: Vec2,
    b: Vec2,
    baseY: number,
    profile: readonly Vec2[],
    capEnds = true
  ): void {
    const nOut = edgeOutwardNormalXZ(a, b);
    for (let p = 0; p < profile.length - 1; p++) {
      const [d0, y0] = profile[p];
      const [d1, y1] = profile[p + 1];
      const p00: Vec3 = [a[0] + nOut[0] * d0, baseY + y0, a[1] + nOut[1] * d0];
      const p10: Vec3 = [b[0] + nOut[0] * d0, baseY + y0, b[1] + nOut[1] * d0];
      const p11: Vec3 = [b[0] + nOut[0] * d1, baseY + y1, b[1] + nOut[1] * d1];
      const p01: Vec3 = [a[0] + nOut[0] * d1, baseY + y1, a[1] + nOut[1] * d1];
      this.addQuad(p00, p10, p11, p01);
    }
    if (capEnds && profile.length >= 3) {
      // Fan-cap closed convex/simple profile ends
      const cD = profile.reduce((s, p) => s + p[0], 0) / profile.length;
      const cY = profile.reduce((s, p) => s + p[1], 0) / profile.length;
      const capA: Vec3 = [a[0] + nOut[0] * cD, baseY + cY, a[1] + nOut[1] * cD];
      const capB: Vec3 = [b[0] + nOut[0] * cD, baseY + cY, b[1] + nOut[1] * cD];
      for (let p = 0; p < profile.length; p++) {
        const p0 = profile[p];
        const p1 = profile[(p + 1) % profile.length];
        const a0: Vec3 = [a[0] + nOut[0] * p0[0], baseY + p0[1], a[1] + nOut[1] * p0[0]];
        const a1: Vec3 = [a[0] + nOut[0] * p1[0], baseY + p1[1], a[1] + nOut[1] * p1[0]];
        const b0: Vec3 = [b[0] + nOut[0] * p0[0], baseY + p0[1], b[1] + nOut[1] * p0[0]];
        const b1: Vec3 = [b[0] + nOut[0] * p1[0], baseY + p1[1], b[1] + nOut[1] * p1[0]];
        this.addFlatTri(capA, a1, a0);
        this.addFlatTri(capB, b0, b1);
      }
    }
  }

  /**
   * Build a watertight thick architectural wall segment between outer edge `(outerA -> outerB)` and
   * mitered inner edge `(innerA -> innerB)` from `y0` to `y1`, punching clean rectangular openings
   * with true recessed jambs, sill, and head reveals!
   *
   * Each opening `{ u0, u1, v0, v1 }` is expressed in meters along the outer edge (`u in [0, len]`)
   * and height above `y0` (`v in [0, y1 - y0]`).
   */
  addThickWallWithOpenings(
    outerA: Vec2,
    outerB: Vec2,
    innerA: Vec2,
    innerB: Vec2,
    y0: number,
    y1: number,
    openings: ReadonlyArray<{ u0: number; u1: number; v0: number; v1: number }>,
    options: { includeTop?: boolean; includeBottom?: boolean } = {}
  ): void {
    const outerLen = edgeLength2D(outerA, outerB);
    const height = y1 - y0;
    if (outerLen < 1e-4 || height < 1e-4) return;

    const dirX = (outerB[0] - outerA[0]) / outerLen;
    const dirZ = (outerB[1] - outerA[1]) / outerLen;
    const nIn = edgeInwardNormalXZ(outerA, outerB);

    // Map distance u along outer edge to a point on outer edge and its matching point on inner edge
    const outerPt = (u: number): Vec2 => [outerA[0] + dirX * u, outerA[1] + dirZ * u];

    // Inner point for an interior opening reveal projects perpendicular inward onto inner line
    const innerDirX = innerB[0] - innerA[0];
    const innerDirZ = innerB[1] - innerA[1];
    const innerLen = Math.hypot(innerDirX, innerDirZ) || 1;
    const innerUnit: Vec2 = [innerDirX / innerLen, innerDirZ / innerLen];

    const innerPtAt = (u: number): Vec2 => {
      if (u <= 1e-5) return innerA;
      if (u >= outerLen - 1e-5) return innerB;
      const op = outerPt(u);
      const hit = intersectLines2D(op, nIn, innerA, innerUnit);
      if (hit) return hit;
      const t = u / outerLen;
      return [innerA[0] + innerDirX * t, innerA[1] + innerDirZ * t];
    };

    // Sort & clamp openings to stay safely inside wall segment
    const margin = Math.min(0.08, outerLen * 0.05);
    const valid = openings
      .map((o) => ({
        u0: Math.max(margin, Math.min(outerLen - margin, o.u0)),
        u1: Math.max(margin, Math.min(outerLen - margin, o.u1)),
        v0: Math.max(0, Math.min(height - 0.05, o.v0)),
        v1: Math.max(0.05, Math.min(height, o.v1)),
      }))
      .filter((o) => o.u1 - o.u0 > 0.1 && o.v1 - o.v0 > 0.1)
      .sort((a, b) => a.u0 - b.u0);

    // Emit a solid vertical pier strip from [uStart..uEnd] x [yLow..yHigh]
    const emitSolidStrip = (
      uStart: number,
      uEnd: number,
      yLow: number,
      yHigh: number,
      capLeft = false,
      capRight = false,
      capTop = false,
      capBottom = false
    ) => {
      if (uEnd - uStart < 1e-4 || yHigh - yLow < 1e-4) return;
      const o0 = outerPt(uStart);
      const o1 = outerPt(uEnd);
      const i0 = innerPtAt(uStart);
      const i1 = innerPtAt(uEnd);

      // Exterior face (outward normal)
      this.addQuad([o0[0], yLow, o0[1]], [o1[0], yLow, o1[1]], [o1[0], yHigh, o1[1]], [o0[0], yHigh, o0[1]]);
      // Interior face (inward normal)
      this.addQuad([i1[0], yLow, i1[1]], [i0[0], yLow, i0[1]], [i0[0], yHigh, i0[1]], [i1[0], yHigh, i1[1]]);

      if (capLeft) {
        // Left jamb facing +u along the opening (or -u at left end)
        this.addQuad([i0[0], yLow, i0[1]], [o0[0], yLow, o0[1]], [o0[0], yHigh, o0[1]], [i0[0], yHigh, i0[1]]);
      }
      if (capRight) {
        // Right jamb facing +u
        this.addQuad([o1[0], yLow, o1[1]], [i1[0], yLow, i1[1]], [i1[0], yHigh, i1[1]], [o1[0], yHigh, o1[1]]);
      }
      if (capTop) {
        this.addQuad([o0[0], yHigh, o0[1]], [o1[0], yHigh, o1[1]], [i1[0], yHigh, i1[1]], [i0[0], yHigh, i0[1]]);
      }
      if (capBottom) {
        this.addQuad([i0[0], yLow, i0[1]], [i1[0], yLow, i1[1]], [o1[0], yLow, o1[1]], [o0[0], yLow, o0[1]]);
      }
    };

    let cursor = 0;
    for (const op of valid) {
      // Solid pier before opening
      if (op.u0 > cursor + 1e-4) {
        emitSolidStrip(
          cursor,
          op.u0,
          y0,
          y1,
          false,
          false,
          Boolean(options.includeTop),
          Boolean(options.includeBottom)
        );
      }

      // Sill wall below opening
      if (op.v0 > 1e-4) {
        emitSolidStrip(op.u0, op.u1, y0, y0 + op.v0, false, false, true, Boolean(options.includeBottom));
      }

      // Lintel/header wall above opening
      if (op.v1 < height - 1e-4) {
        emitSolidStrip(op.u0, op.u1, y0 + op.v1, y1, false, false, Boolean(options.includeTop), true);
      }

      // Left & right opening reveal jambs (facing inward into the opening cavity!)
      const oL = outerPt(op.u0);
      const iL = innerPtAt(op.u0);
      const oR = outerPt(op.u1);
      const iR = innerPtAt(op.u1);
      const wy0 = y0 + op.v0;
      const wy1 = y0 + op.v1;

      // Left jamb (normal points +u into opening)
      this.addQuad([oL[0], wy0, oL[1]], [iL[0], wy0, iL[1]], [iL[0], wy1, iL[1]], [oL[0], wy1, oL[1]]);
      // Right jamb (normal points -u into opening)
      this.addQuad([iR[0], wy0, iR[1]], [oR[0], wy0, oR[1]], [oR[0], wy1, oR[1]], [iR[0], wy1, iR[1]]);

      cursor = Math.max(cursor, op.u1);
    }

    // Trailing solid pier after last opening
    if (cursor < outerLen - 1e-4) {
      emitSolidStrip(
        cursor,
        outerLen,
        y0,
        y1,
        false,
        false,
        Boolean(options.includeTop),
        Boolean(options.includeBottom)
      );
    }
  }

  /** Add a thin rectangular partition wall segment between `a` and `b` with thickness `t`. */
  addPartitionWall(a: Vec2, b: Vec2, y0: number, y1: number, thickness = 0.14): void {
    const len = edgeLength2D(a, b);
    if (len < 0.05 || y1 <= y0 + 0.05) return;
    const n = edgeOutwardNormalXZ(a, b);
    const ht = thickness * 0.5;
    const p0: Vec2 = [a[0] + n[0] * ht, a[1] + n[1] * ht];
    const p1: Vec2 = [b[0] + n[0] * ht, b[1] + n[1] * ht];
    const p2: Vec2 = [b[0] - n[0] * ht, b[1] - n[1] * ht];
    const p3: Vec2 = [a[0] - n[0] * ht, a[1] - n[1] * ht];
    this.addQuad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]]);
    this.addQuad([p2[0], y0, p2[1]], [p3[0], y0, p3[1]], [p3[0], y1, p3[1]], [p2[0], y1, p2[1]]);
    this.addQuad([p1[0], y0, p1[1]], [p2[0], y0, p2[1]], [p2[0], y1, p2[1]], [p1[0], y1, p1[1]]);
    this.addQuad([p3[0], y0, p3[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p3[0], y1, p3[1]]);
    this.addQuad([p0[0], y1, p0[1]], [p1[0], y1, p1[1]], [p2[0], y1, p2[1]], [p3[0], y1, p3[1]]);
    this.addQuad([p3[0], y0, p3[1]], [p2[0], y0, p2[1]], [p1[0], y0, p1[1]], [p0[0], y0, p0[1]]);
  }

  /** Append another RawMeshData transformed by a column-major 4x4 matrix. */
  appendMesh(mesh: RawMeshData, matrix?: Float32Array): void {
    const vOffset = this.vertexCount;
    const vCount = mesh.positions.length / 3;
    if (!matrix) {
      for (let i = 0; i < vCount; i++) {
        this.positions.push(mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]);
        this.normals.push(mesh.normals[i * 3], mesh.normals[i * 3 + 1], mesh.normals[i * 3 + 2]);
        this.uvs.push(mesh.uvs[i * 2], mesh.uvs[i * 2 + 1]);
      }
    } else {
      const m = matrix;
      for (let i = 0; i < vCount; i++) {
        const px = mesh.positions[i * 3];
        const py = mesh.positions[i * 3 + 1];
        const pz = mesh.positions[i * 3 + 2];
        const tx = m[0] * px + m[4] * py + m[8] * pz + m[12];
        const ty = m[1] * px + m[5] * py + m[9] * pz + m[13];
        const tz = m[2] * px + m[6] * py + m[10] * pz + m[14];
        this.positions.push(tx, ty, tz);

        const nx = mesh.normals[i * 3];
        const ny = mesh.normals[i * 3 + 1];
        const nz = mesh.normals[i * 3 + 2];
        const rnx = m[0] * nx + m[4] * ny + m[8] * nz;
        const rny = m[1] * nx + m[5] * ny + m[9] * nz;
        const rnz = m[2] * nx + m[6] * ny + m[10] * nz;
        const nLen = Math.hypot(rnx, rny, rnz) || 1;
        this.normals.push(rnx / nLen, rny / nLen, rnz / nLen);
        this.uvs.push(mesh.uvs[i * 2], mesh.uvs[i * 2 + 1]);
      }
    }
    for (let i = 0; i < mesh.indices.length; i++) {
      this.indices.push(mesh.indices[i] + vOffset);
    }
  }

  build(): RawMeshData {
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      indices: new Uint32Array(this.indices),
    };
  }
}

/**
 * Create a column-major 4x4 transform matrix (Three.js Matrix4.elements layout)
 * for translation `(x, y, z)`, Y-axis rotation `rotY` (radians), and uniform/per-axis scale.
 */
export function makeTransformMatrix(
  x: number,
  y: number,
  z: number,
  rotY = 0,
  sx = 1,
  sy = sx,
  sz = sx
): Float32Array {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  // Column-major: col0 = (c*sx, 0, -s*sx, 0), col1 = (0, sy, 0, 0), col2 = (s*sz, 0, c*sz, 0), col3 = (x, y, z, 1)
  return new Float32Array([
    c * sx, 0, -s * sx, 0,
    0, sy, 0, 0,
    s * sz, 0, c * sz, 0,
    x, y, z, 1,
  ]);
}

/**
 * Compute Y rotation so a canonical catalog asset (facing +Z, width along +X) aligns with
 * a facade edge outward normal `(nx, nz)`.
 */
export function rotationYFromOutwardNormal(nx: number, nz: number): number {
  return Math.atan2(nx, nz);
}

export function computeMeshesBounds(meshes: readonly RawMeshData[]): BuildingBounds {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const m of meshes) {
    const p = m.positions;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i];
      const y = p[i + 1];
      const z = p[i + 2];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
  }

  if (!Number.isFinite(minX)) {
    return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], radius: 1 };
  }

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const radius = Math.hypot(maxX - cx, maxY - cy, maxZ - cz);
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    center: [cx, cy, cz],
    radius: Math.max(radius, 0.5),
  };
}
