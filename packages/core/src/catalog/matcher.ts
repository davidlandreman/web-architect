import type { SeededRandom } from '../math/prng.js';
import type {
  BudgetLineItem,
  BudgetSlotRole,
  BuildingBudgetLedger,
  BuildingOccupancy,
  CatalogAssetManifest,
  StyleGrammar,
  TagQuery,
  WealthTier,
} from '../schema/index.js';

export interface CatalogQueryContext {
  occupancy: BuildingOccupancy;
  eraRange: readonly [number, number];
  targetWidth?: number;
  targetHeight?: number;
  /** Optional building-wide sub-style tags (e.g. ['beaux_arts', 'pedimented']) for cohesive variety. */
  subStyleTags?: readonly string[];
}

export interface BudgetedResolveOptions {
  /** Centerpieces prefer higher-cost ornate kits; secondary/utility prefer economical or reused kits. */
  role?: BudgetSlotRole;
  /** If true, always resolves at least the cheapest matching asset even if remaining budget is tight. */
  mandatory?: boolean;
  /** Optional cap on how much of remaining budget this single kit unlock may spend (0..1). */
  maxRemainingShare?: number;
}

const LOW_COST_TAGS = new Set([
  'industrial_sash',
  'commercial_loft',
  'retrofitted',
  'service',
  'roller_shade',
  'vent',
  'modern',
  'aluminum',
]);

const MID_COST_TAGS = new Set([
  'brick',
  'edwardian',
  'chicago_school',
  'brownstone',
  'italianate',
  'cast_iron',
  'shuttered',
  'arched',
  'mansard',
]);

const HIGH_COST_TAGS = new Set([
  'beaux_arts',
  'second_empire',
  'ornate',
  'pedimented',
  'classical',
  'stone',
  'art_deco',
  'terracotta',
  'french',
  'clock',
  'parapet_finial',
  'gothic',
]);

const CATEGORY_BASE_COST: Record<CatalogAssetManifest['category'], number> = {
  window: 28,
  door: 42,
  storefront: 54,
  awning: 46,
  balcony_railing: 36,
  balcony_bracket: 20,
  cornice_bracket: 18,
  dormer: 44,
  curtain_module: 40,
  pilaster: 38,
  facade_ornament: 26,
  signage: 48,
  window_accessory: 18,
  rooftop_hvac: 24,
  rooftop_water_tower: 68,
  rooftop_chimney: 28,
  rooftop_skylight: 48,
  rooftop_bulkhead: 36,
  rooftop_cupola: 115,
  rooftop_pergola: 56,
  rooftop_planter: 22,
  rooftop_vent: 10,
  fire_escape: 26,
  sconce: 16,
  interior_blinds: 12,
  interior_curtains: 22,
  interior_light: 20,
  interior_column: 28,
  interior_radiator: 14,
  quoin: 18,
  garage_door: 46,
  porch_column: 20,
  gable_vent: 14,
};

/**
 * Deterministically estimate a catalog asset's one-time mold/kit cost & wealth tier from its
 * category, style tags, physical scale, and LOD-0 geometric complexity (triangle count).
 */
export function estimateAssetCostAndTier(
  manifest: CatalogAssetManifest,
  triangleCount?: number
): { cost: number; wealthTier: WealthTier } {
  if (manifest.cost !== undefined && manifest.wealthTier !== undefined) {
    return { cost: manifest.cost, wealthTier: manifest.wealthTier };
  }

  const base = CATEGORY_BASE_COST[manifest.category] ?? 25;
  const tagSet = new Set(manifest.tags);

  let craftMult = 1.0;
  let highHits = 0;
  let lowHits = 0;
  for (const t of tagSet) {
    if (HIGH_COST_TAGS.has(t)) highHits++;
    if (LOW_COST_TAGS.has(t)) lowHits++;
  }
  if (highHits > 0) craftMult += Math.min(0.95, highHits * 0.28);
  if (lowHits > 0) craftMult -= Math.min(0.35, lowHits * 0.14);
  if (highHits === 0 && lowHits === 0) {
    for (const t of tagSet) {
      if (MID_COST_TAGS.has(t)) {
        craftMult += 0.12;
        break;
      }
    }
  }

  // Specific luxury signature pieces get realistic architectural premiums
  const id = manifest.id;
  if (id.includes('palladian') || id.includes('chandelier') || id.includes('theater_marquee')) {
    craftMult *= 1.45;
  } else if (id.includes('pediment') || id.includes('stone_balustrade') || id.includes('street_clock') || id.includes('glass_marquee') || id.includes('cupola')) {
    craftMult *= 1.3;
  } else if (id.includes('window_ac') || id.includes('service_iron') || id.includes('loft_industrial') || id.includes('roller_shade')) {
    craftMult *= 0.6;
  }

  // Geometric complexity factor from LOD-0 triangle count (default ~1,000 tris = 1.0x)
  const tris = triangleCount ?? 1000;
  const complexityMult = Math.max(0.72, Math.min(1.45, 0.72 + (tris / 2200) * 0.65));

  const computedCost =
    manifest.cost !== undefined
      ? Math.round(manifest.cost)
      : Math.max(6, Math.round(base * craftMult * complexityMult));

  const ratio = computedCost / Math.max(10, base);
  const wealthTier: WealthTier =
    manifest.wealthTier ??
    (ratio >= 1.55
      ? 'luxury'
      : ratio >= 1.18
        ? 'upscale'
        : ratio >= 0.85
          ? 'standard'
          : 'modest');

  return { cost: computedCost, wealthTier };
}

/**
 * Compute a building's total one-time kit/design budget from its `wealth` in [0..1].
 * Exponential curve yields tight utilitarian budgets at low wealth (~180 pts), balanced
 * Main Street budgets at mid wealth (~560 pts), and landmark flagship budgets at high wealth (~1,450 pts).
 */
export function computeBuildingBudget(wealth: number): number {
  const w = Math.max(0, Math.min(1, wealth));
  return Math.round(180 + Math.pow(w, 1.55) * 1270);
}

/**
 * Building-scoped palette lock + One-Time Construction Budget Solver:
 * - Every unique catalog mesh pays its `cost` **ONCE** when unlocked for a building.
 * - Higher-cost ornate pieces are actively steered into **centerpiece** slots (main entrance,
 *   marquee, center-axis/chamfer hero windows, crown cartouche, rooftop cupola), while
 *   secondary/utility slots favor economical kits or reuse already-unlocked kits for free!
 */
export class BuildingPaletteMatcher {
  private readonly assets: readonly CatalogAssetManifest[];
  private readonly cache = new Map<string, CatalogAssetManifest | null>();
  private readonly unlockedAssets = new Set<string>();
  private readonly rng: SeededRandom;
  private readonly subStyleTags: readonly string[];

  private readonly wealth: number;
  private readonly totalBudget: number;
  private materialCost = 0;
  private spent = 0;
  private readonly lineItems: BudgetLineItem[] = [];

  constructor(
    assets: readonly CatalogAssetManifest[],
    rng: SeededRandom,
    subStyleTags: readonly string[] = [],
    wealth = 0.65,
    totalBudget?: number
  ) {
    this.assets = assets;
    this.rng = rng;
    this.subStyleTags = subStyleTags;
    this.wealth = Math.max(0, Math.min(1, wealth));
    this.totalBudget = totalBudget ?? computeBuildingBudget(this.wealth);
  }

  /** Record a one-time material/envelope upgrade cost against the building budget. */
  spendMaterial(name: string, cost: number): boolean {
    if (cost <= 0) return true;
    if (this.spent + cost > this.totalBudget) return false;
    this.spent += cost;
    this.materialCost += cost;
    this.lineItems.push({
      slot: 'material_palette',
      assetId: `material:${name}`,
      name,
      cost,
      role: 'primary',
    });
    return true;
  }

  /** Spend a one-time budget allowance for a procedural tectonic upgrade (e.g., quoins, cornice). */
  spendUpgrade(slot: string, name: string, cost: number, role: BudgetSlotRole = 'primary'): boolean {
    if (cost <= 0) return true;
    if (this.spent + cost > this.totalBudget) return false;
    this.spent += cost;
    this.lineItems.push({
      slot,
      assetId: `upgrade:${slot}`,
      name,
      cost,
      role,
    });
    return true;
  }

  get remainingBudget(): number {
    return Math.max(0, this.totalBudget - this.spent);
  }

  getAssetCost(asset: CatalogAssetManifest): number {
    return estimateAssetCostAndTier(asset).cost;
  }

  /** Export the finalized itemized construction budget ledger. */
  getBudgetLedger(): BuildingBudgetLedger {
    return {
      wealth: this.wealth,
      totalBudget: this.totalBudget,
      spent: this.spent,
      remaining: Math.max(0, this.totalBudget - this.spent),
      materialCost: this.materialCost,
      lineItems: [...this.lineItems],
    };
  }

  /**
   * Resolve a catalog asset within the remaining construction budget, paying its kit cost ONCE
   * on first unlock. Centerpiece slots actively prefer higher-cost ornate kits; secondary/utility
   * slots prefer economical kits or free reuse of already-unlocked kits.
   */
  resolve(
    slotKey: string,
    query: TagQuery,
    ctx: CatalogQueryContext,
    budgetOpts: BudgetedResolveOptions = {}
  ): CatalogAssetManifest | null {
    if (this.cache.has(slotKey)) {
      return this.cache.get(slotKey) ?? null;
    }

    const role: BudgetSlotRole = budgetOpts.role ?? 'primary';
    const mandatory = budgetOpts.mandatory ?? false;
    const maxSpend =
      budgetOpts.maxRemainingShare !== undefined
        ? Math.max(0, Math.floor(this.remainingBudget * budgetOpts.maxRemainingShare))
        : this.remainingBudget;

    const activeSubStyle = ctx.subStyleTags ?? this.subStyleTags;
    const candidates: Array<{
      asset: CatalogAssetManifest;
      baseScore: number;
      unitCost: number;
      incrementalCost: number;
    }> = [];

    for (const asset of this.assets) {
      if (asset.category !== query.category) continue;

      const tagSet = new Set(asset.tags);
      let missingRequired = false;
      for (const req of query.requiredTags) {
        if (!tagSet.has(req)) {
          missingRequired = true;
          break;
        }
      }
      if (missingRequired) continue;

      if (query.minWidth !== undefined && asset.bounds.width < query.minWidth) continue;
      if (query.maxWidth !== undefined && asset.bounds.width > query.maxWidth) continue;
      if (query.minHeight !== undefined && asset.bounds.height < query.minHeight) continue;
      if (query.maxHeight !== undefined && asset.bounds.height > query.maxHeight) continue;

      let baseScore = 10;
      for (const pref of query.preferredTags) {
        if (tagSet.has(pref)) baseScore += 4.5;
      }
      for (const sub of activeSubStyle) {
        if (tagSet.has(sub)) baseScore += 7.0;
      }
      if (
        asset.buildingTypes.includes(ctx.occupancy) ||
        (ctx.occupancy === 'single_family' && asset.buildingTypes.includes('residential'))
      ) {
        baseScore += 3.5;
      }

      if (asset.eraRange) {
        const overlap =
          Math.min(asset.eraRange[1], ctx.eraRange[1]) -
          Math.max(asset.eraRange[0], ctx.eraRange[0]);
        if (overlap >= 0) baseScore += 7.0;
        else baseScore -= Math.min(10, Math.abs(overlap) * 0.08);
      }

      if (ctx.targetWidth !== undefined) {
        baseScore -= Math.min(4.0, Math.abs(asset.bounds.width - ctx.targetWidth) * 1.3);
      }
      if (ctx.targetHeight !== undefined) {
        baseScore -= Math.min(3.5, Math.abs(asset.bounds.height - ctx.targetHeight) * 1.1);
      }

      const unitCost = this.getAssetCost(asset);
      const incrementalCost = this.unlockedAssets.has(asset.id) ? 0 : unitCost;

      candidates.push({ asset, baseScore, unitCost, incrementalCost });
    }

    if (candidates.length === 0) {
      this.cache.set(slotKey, null);
      return null;
    }

    // Filter to candidates that fit within remaining budget (respecting maxSpend cap)
    let affordable = candidates.filter((c) => c.incrementalCost <= maxSpend);

    if (affordable.length === 0) {
      if (!mandatory) {
        // Optional upgrade/ornament cannot be afforded -> gracefully skip!
        this.cache.set(slotKey, null);
        return null;
      }
      // Mandatory opening: try full remainingBudget, or reuse cheapest already-unlocked/cheapest kit
      affordable = candidates.filter((c) => c.incrementalCost <= this.remainingBudget);
      if (affordable.length === 0) {
        candidates.sort((a, b) => a.incrementalCost - b.incrementalCost);
        const cheapest = candidates[0];
        this.cache.set(slotKey, cheapest.asset);
        // Only charge if strictly within remainingBudget so spent <= totalBudget invariant always holds
        if (cheapest.incrementalCost > 0 && this.spent + cheapest.incrementalCost <= this.totalBudget) {
          this.unlockAsset(slotKey, cheapest.asset, cheapest.incrementalCost, role);
        } else {
          this.unlockedAssets.add(cheapest.asset.id);
        }
        return cheapest.asset;
      }
    }

    // Score affordable candidates according to slot role (centerpiece vs primary vs secondary/utility!)
    const maxUnitCost = Math.max(1, ...affordable.map((c) => c.unitCost));
    const scored = affordable.map((c) => {
      const normCost = c.unitCost / maxUnitCost; // 0..1 relative richness within category
      let roleScore = c.baseScore;

      if (role === 'centerpiece') {
        // Centerpieces strongly reward higher-cost ornate kits proportional to wealth!
        roleScore += normCost * (6.0 + this.wealth * 16.0);
      } else if (role === 'primary') {
        // Primary field matches the building's target wealth level smoothly
        const distFromTarget = Math.abs(normCost - (0.25 + this.wealth * 0.65));
        roleScore += (1.0 - distFromTarget) * 9.0;
        // Slight discount bonus for reusing an already-unlocked kit when wealth is low
        if (c.incrementalCost === 0 && this.wealth < 0.45) roleScore += 4.5;
      } else if (role === 'secondary') {
        // Secondary facades value-engineer: favor lower-cost kits and free reuse!
        roleScore += (1.0 - normCost) * (10.0 - this.wealth * 4.5);
        if (c.incrementalCost === 0) roleScore += 6.0;
      } else {
        // Utility slots strongly prefer low-cost & reused items
        roleScore += (1.0 - normCost) * 12.0;
        if (c.incrementalCost === 0) roleScore += 7.0;
      }

      return { ...c, finalScore: roleScore };
    });

    scored.sort((a, b) => b.finalScore - a.finalScore);
    const topScore = scored[0].finalScore;
    const finalists = scored.filter((s) => s.finalScore >= topScore - 4.5).slice(0, 5);
    const weights = finalists.map((f) => Math.exp((f.finalScore - topScore) * 0.5));
    const totalW = weights.reduce((a, b) => a + b, 0);
    let r = this.rng.next() * totalW;
    let chosen = finalists[0];
    for (let i = 0; i < finalists.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        chosen = finalists[i];
        break;
      }
    }

    if (chosen.incrementalCost > 0) {
      this.unlockAsset(slotKey, chosen.asset, chosen.incrementalCost, role);
    }
    this.cache.set(slotKey, chosen.asset);
    return chosen.asset;
  }

  private unlockAsset(
    slot: string,
    asset: CatalogAssetManifest,
    cost: number,
    role: BudgetSlotRole
  ): void {
    this.unlockedAssets.add(asset.id);
    this.spent += cost;
    this.lineItems.push({
      slot,
      assetId: asset.id,
      name: asset.name,
      cost,
      role,
    });
  }

  /** Convenience query by category + preferred tags using a grammar's era context. */
  resolveByTags(
    slotKey: string,
    category: CatalogAssetManifest['category'],
    preferredTags: string[],
    grammar: StyleGrammar,
    occupancy: BuildingOccupancy,
    targetWidth?: number,
    targetHeight?: number,
    budgetOpts?: BudgetedResolveOptions
  ): CatalogAssetManifest | null {
    return this.resolve(
      slotKey,
      { category, requiredTags: [], preferredTags },
      {
        occupancy,
        eraRange: grammar.eraRange,
        targetWidth,
        targetHeight,
        subStyleTags: this.subStyleTags,
      },
      budgetOpts
    );
  }
}
