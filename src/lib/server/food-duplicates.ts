import { getDB } from '$lib/server/db';
import { foods } from '$lib/server/schema';
import { and, asc, eq } from 'drizzle-orm';
import { unitDimension, unitConversionFactor, type ServingUnit } from '$lib/units';
import { productBarcode } from '$lib/utils/barcode';

/**
 * Narrow projection returned for duplicate detection. We only need the fields
 * used to compute group membership (name, brand, barcode) plus the id so the
 * client can resolve the full food locally from its cached list.
 */
export type DuplicateFood = {
	id: string;
	name: string;
	brand: string | null;
	barcode: string | null;
};

/** Internal row used for the macro-similarity strategy — never returned as-is. */
type MacroRow = DuplicateFood & {
	servingSize: number;
	servingUnit: ServingUnit;
	calories: number;
	protein: number;
	carbs: number;
	fat: number;
};

function toPublic(food: DuplicateFood): DuplicateFood {
	return { id: food.id, name: food.name, brand: food.brand, barcode: food.barcode };
}

export type DuplicateReason = 'barcode' | 'name_brand' | 'similar';

export type DuplicateGroup = {
	reason: DuplicateReason;
	/** Stable key per group: canonical barcode, normalized "name|brand", or sorted food ids */
	key: string;
	foods: DuplicateFood[];
};

/** Strip combining diacritical marks after Unicode NFD decomposition ("Müller" -> "Muller"). */
function stripDiacritics(value: string): string {
	return value.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Normalize a string for fuzzy matching: lowercase, trim, collapse whitespace,
 * strip diacritics. Punctuation is preserved — it still carries meaning for
 * distinguishing similar product names.
 */
export function normalize(value: string | null | undefined): string {
	if (!value) return '';
	return stripDiacritics(value.toLowerCase().trim().replace(/\s+/g, ' '));
}

/** Levenshtein distance, iterative two-row implementation. */
function levenshtein(a: string, b: string): number {
	if (a === b) return 0;
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;

	let prev = new Array(b.length + 1);
	let curr = new Array(b.length + 1);
	for (let j = 0; j <= b.length; j++) prev[j] = j;

	for (let i = 1; i <= a.length; i++) {
		curr[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
			curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
		}
		[prev, curr] = [curr, prev];
	}
	return prev[b.length];
}

/** Similarity in [0, 1]: 1 = identical, 0 = totally different. */
export function similarity(a: string, b: string): number {
	const na = normalize(a);
	const nb = normalize(b);
	if (na === '' && nb === '') return 1;
	const maxLen = Math.max(na.length, nb.length);
	if (maxLen === 0) return 1;
	return 1 - levenshtein(na, nb) / maxLen;
}

/**
 * Cheap pre-filter: the best possible similarity two strings of these lengths
 * could achieve (edit distance can never be less than the length difference)
 * is below the threshold, so a full Levenshtein pass would be wasted work.
 */
function couldMeetThreshold(na: string, nb: string, threshold: number): boolean {
	const maxLen = Math.max(na.length, nb.length);
	if (maxLen === 0) return true;
	const bestPossibleDistance = Math.abs(na.length - nb.length);
	return 1 - bestPossibleDistance / maxLen >= threshold;
}

const NAME_SIMILARITY_THRESHOLD = 0.4;

/**
 * Check whether all foods in a barcode-grouped set have similar enough names
 * to be considered the same product. We use the maximum pairwise similarity to
 * any other group member: if every food has at least one similar peer, the
 * group holds together.
 *
 * For pairs (n=2) this collapses to a single similarity check.
 */
function barcodeGroupNamesAreSimilar(groupFoods: DuplicateFood[]): boolean {
	if (groupFoods.length < 2) return false;
	for (const a of groupFoods) {
		const hasSimilarPeer = groupFoods.some(
			(b) => b.id !== a.id && similarity(a.name, b.name) >= NAME_SIMILARITY_THRESHOLD
		);
		if (!hasSimilarPeer) return false;
	}
	return true;
}

/**
 * Split a set of foods that already agree on name and brand into one set per
 * distinct product barcode, each also holding the foods without one. A food
 * with no barcode is a candidate for every barcode it could belong to.
 */
function splitByBarcode(
	items: DuplicateFood[]
): { barcode: string | null; foods: DuplicateFood[] }[] {
	const barcodes = items.map((food) => productBarcode(food.barcode));
	const distinct = [...new Set(barcodes.filter((barcode) => barcode !== null))];
	if (distinct.length <= 1) return [{ barcode: distinct[0] ?? null, foods: items }];
	return distinct.map((barcode) => ({
		barcode,
		foods: items.filter((_, i) => barcodes[i] === barcode || barcodes[i] === null)
	}));
}

// --- Strategy 3: near-identical name + near-identical macros per serving ---
//
// Catches duplicates that share neither a barcode nor an exact (name, brand)
// tuple — e.g. one entry typed by hand, another imported with slightly
// different capitalization/wording. Name similarity alone would be too loose
// (lots of foods have similar names), so this requires BOTH a high name
// similarity AND near-identical macros, normalized to a common base unit
// (per gram for mass servings, per ml for volume) so a 100 g entry and a
// 30 g single-serve entry of the same product still match.

export const SIMILAR_NAME_THRESHOLD = 0.82;
const MACRO_RELATIVE_TOLERANCE = 0.1;
// Absolute floor for the relative check, so near-zero values (e.g. fat = 0
// for both) don't flip on floating-point noise.
const MACRO_ABSOLUTE_TOLERANCE = 0.05;

function baseUnitFor(dimension: 'mass' | 'volume'): ServingUnit {
	return dimension === 'mass' ? 'g' : 'ml';
}

/** Macro profile per base unit (gram or ml), or null if it can't be computed. */
function perBaseUnitMacros(
	food: Pick<MacroRow, 'servingSize' | 'servingUnit' | 'calories' | 'protein' | 'carbs' | 'fat'>
): { calories: number; protein: number; carbs: number; fat: number } | null {
	const base = baseUnitFor(unitDimension(food.servingUnit));
	const factor = unitConversionFactor(food.servingUnit, base);
	if (factor === null) return null;
	const servingSizeInBase = food.servingSize * factor;
	if (servingSizeInBase <= 0) return null;
	return {
		calories: food.calories / servingSizeInBase,
		protein: food.protein / servingSizeInBase,
		carbs: food.carbs / servingSizeInBase,
		fat: food.fat / servingSizeInBase
	};
}

function nearlyEqual(a: number, b: number): boolean {
	const diff = Math.abs(a - b);
	const tolerance = Math.max(
		MACRO_ABSOLUTE_TOLERANCE,
		MACRO_RELATIVE_TOLERANCE * Math.max(Math.abs(a), Math.abs(b))
	);
	return diff <= tolerance;
}

type Profile = NonNullable<ReturnType<typeof perBaseUnitMacros>>;

function profilesSimilar(pa: Profile, pb: Profile): boolean {
	return (
		nearlyEqual(pa.calories, pb.calories) &&
		nearlyEqual(pa.protein, pb.protein) &&
		nearlyEqual(pa.carbs, pb.carbs) &&
		nearlyEqual(pa.fat, pb.fat)
	);
}

/**
 * Whether two foods have near-identical macros per serving, normalized to a
 * common base unit. Foods with servings in different dimensions (mass vs.
 * volume) are never considered macro-similar — there's no fair comparison.
 */
export function macrosSimilar(
	a: Pick<MacroRow, 'servingSize' | 'servingUnit' | 'calories' | 'protein' | 'carbs' | 'fat'>,
	b: Pick<MacroRow, 'servingSize' | 'servingUnit' | 'calories' | 'protein' | 'carbs' | 'fat'>
): boolean {
	if (unitDimension(a.servingUnit) !== unitDimension(b.servingUnit)) return false;
	const pa = perBaseUnitMacros(a);
	const pb = perBaseUnitMacros(b);
	if (!pa || !pb) return false;
	return profilesSimilar(pa, pb);
}

// Blocking for the pairwise scan. `nearlyEqual` is absolute (0.05) below 0.5
// per base unit and relative (10%) above it, so a value maps to a position on a
// line that is linear below 0.5 and logarithmic above, where "nearly equal"
// always means a distance of at most ~1. Cells 1.25 wide therefore hold every
// nearly-equal pair in the same or an adjacent cell: the grid skips pairs that
// could never match without changing which pairs do.
const GRID_CELL = 1.25;
const GRID_MAX = 250;
const LOG_STEP = Math.log(1 / (1 - MACRO_RELATIVE_TOLERANCE));
const LINEAR_LIMIT = 0.5;
const LINEAR_UNITS = LINEAR_LIMIT / MACRO_ABSOLUTE_TOLERANCE;

function gridCell(value: number): number {
	const position =
		value < LINEAR_LIMIT
			? value / MACRO_ABSOLUTE_TOLERANCE
			: LINEAR_UNITS + Math.log(value / LINEAR_LIMIT) / LOG_STEP;
	return Math.min(GRID_MAX, Math.max(0, Math.floor(position / GRID_CELL)));
}

const GRID_BASE = GRID_MAX + 3;
const cellKey = (dimension: number, c: number, p: number, h: number, f: number): number =>
	(((dimension * GRID_BASE + c) * GRID_BASE + p) * GRID_BASE + h) * GRID_BASE + f;

/** Wall-clock limit for the pairwise scan; groups found so far are returned when it runs out. */
export const SIMILAR_SCAN_BUDGET_MS = 5000;

/**
 * Brands are free text ("Migros", "Migros, M-Classic", "Müllermilch" for "Müller"), so two
 * brands only conflict when neither contains the other and they are not near-identical spellings.
 */
function brandsCompatible(a: string, b: string): boolean {
	if (a === b || a.includes(b) || b.includes(a)) return true;
	return 1 - levenshtein(a, b) / Math.max(a.length, b.length) >= SIMILAR_NAME_THRESHOLD;
}

type Component = { barcode: string | null; brands: string[] };

/**
 * Minimal union-find so mutually-similar foods cluster into one group. A union is refused when the
 * merged cluster would hold two different product barcodes or two incompatible brands, so a food
 * without a barcode or brand can never bridge foods that are known to differ.
 */
class DisjointSet {
	private parent = new Map<string, string>();
	private components = new Map<string, Component>();
	private compatible = new Map<string, boolean>();

	add(id: string, component: Component): void {
		this.parent.set(id, id);
		this.components.set(id, component);
	}

	find(id: string): string {
		const p = this.parent.get(id);
		if (p === undefined || p === id) return id;
		const root = this.find(p);
		this.parent.set(id, root);
		return root;
	}

	private brandsMatch(a: string, b: string): boolean {
		const key = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
		let result = this.compatible.get(key);
		if (result === undefined) {
			result = brandsCompatible(a, b);
			this.compatible.set(key, result);
		}
		return result;
	}

	union(a: string, b: string): void {
		const ra = this.find(a);
		const rb = this.find(b);
		if (ra === rb) return;
		const ca = this.components.get(ra)!;
		const cb = this.components.get(rb)!;
		if (ca.barcode !== null && cb.barcode !== null && ca.barcode !== cb.barcode) return;
		for (const x of ca.brands) {
			for (const y of cb.brands) {
				if (!this.brandsMatch(x, y)) return;
			}
		}
		this.parent.set(ra, rb);
		this.components.delete(ra);
		this.components.set(rb, {
			barcode: cb.barcode ?? ca.barcode,
			brands: [...new Set([...ca.brands, ...cb.brands])]
		});
	}
}

/**
 * Cluster foods whose (normalized) names and per-serving macros are both
 * near-identical. A cluster never holds two different product barcodes or
 * two incompatible brands (see `DisjointSet`). Deterministic: same input
 * always produces the same clusters, in insertion order. Exported standalone
 * (independent of the DB) so it's directly unit-testable.
 */
export function groupBySimilarNameAndMacros(
	rows: MacroRow[],
	options: { budgetMs?: number } = {}
): DuplicateGroup[] {
	const budgetMs = options.budgetMs ?? SIMILAR_SCAN_BUDGET_MS;
	const normalizedNames = rows.map((r) => normalize(r.name));
	const profiles = rows.map((r, index) =>
		normalizedNames[index] === '' ? null : perBaseUnitMacros(r)
	);
	const dsu = new DisjointSet();
	for (const row of rows) {
		const brand = normalize(row.brand);
		dsu.add(row.id, { barcode: productBarcode(row.barcode), brands: brand ? [brand] : [] });
	}

	const cells = new Map<number, number[]>();
	const coordsOf: (number[] | undefined)[] = new Array(rows.length);
	for (let i = 0; i < rows.length; i++) {
		const profile = profiles[i];
		if (!profile) continue;
		const coords = [
			unitDimension(rows[i].servingUnit) === 'mass' ? 0 : 1,
			gridCell(profile.calories),
			gridCell(profile.protein),
			gridCell(profile.carbs),
			gridCell(profile.fat)
		];
		coordsOf[i] = coords;
		const key = cellKey(coords[0], coords[1] + 1, coords[2] + 1, coords[3] + 1, coords[4] + 1);
		const list = cells.get(key);
		if (list) list.push(i);
		else cells.set(key, [i]);
	}

	const deadline = performance.now() + budgetMs;
	for (let i = 0; i < rows.length; i++) {
		const coords = coordsOf[i];
		const profileI = profiles[i];
		if (!coords || !profileI) continue;
		if (i % 64 === 0 && performance.now() > deadline) {
			console.warn(`[food-duplicates] similar-name scan stopped at row ${i} of ${rows.length}`);
			break;
		}
		const nameI = normalizedNames[i];
		for (let dc = 0; dc <= 2; dc++) {
			for (let dp = 0; dp <= 2; dp++) {
				for (let dh = 0; dh <= 2; dh++) {
					for (let df = 0; df <= 2; df++) {
						const list = cells.get(
							cellKey(coords[0], coords[1] + dc, coords[2] + dp, coords[3] + dh, coords[4] + df)
						);
						if (!list) continue;
						for (const j of list) {
							if (j <= i) continue;
							const nameJ = normalizedNames[j];
							if (!couldMeetThreshold(nameI, nameJ, SIMILAR_NAME_THRESHOLD)) continue;
							if (!profilesSimilar(profileI, profiles[j]!)) continue;
							const maxLen = Math.max(nameI.length, nameJ.length);
							if (1 - levenshtein(nameI, nameJ) / maxLen < SIMILAR_NAME_THRESHOLD) continue;
							dsu.union(rows[i].id, rows[j].id);
						}
					}
				}
			}
		}
	}

	const clusters = new Map<string, MacroRow[]>();
	for (const row of rows) {
		const root = dsu.find(row.id);
		const list = clusters.get(root) ?? [];
		list.push(row);
		clusters.set(root, list);
	}

	const groups: DuplicateGroup[] = [];
	for (const items of clusters.values()) {
		if (items.length < 2) continue;
		const key = items
			.map((f) => f.id)
			.sort()
			.join(',');
		groups.push({ reason: 'similar', key, foods: items.map(toPublic) });
	}
	return groups;
}

/**
 * Find duplicate groups in the user's food database.
 *
 * Three detection strategies, returned as separate groups so the UI can label
 * the reason:
 *   1. `barcode`     — foods sharing the same product barcode (equivalent
 *                      UPC-A/EAN-13/GTIN-14 encodings count as the same) AND
 *                      with mutually similar names (guards against scan typos)
 *   2. `name_brand`  — foods whose normalized (name, brand) tuple matches
 *                      exactly across rows (case/whitespace/diacritics-insensitive)
 *   3. `similar`     — foods with near-identical names AND near-identical
 *                      macros per serving, catching duplicates that share
 *                      neither a barcode nor an exact name/brand match
 *
 * Two foods that both carry a product barcode are never grouped unless the
 * barcodes are equal. Foods without a barcode, or with an in-store code (see
 * `productBarcode`), are compared on name, brand and macros only.
 *
 * A single food may appear in multiple groups; the UI handles that gracefully
 * by listing each group as its own actionable card.
 */
export async function findDuplicateGroups(userId: string): Promise<DuplicateGroup[]> {
	const db = getDB();
	const all = await db
		.select({
			id: foods.id,
			name: foods.name,
			brand: foods.brand,
			barcode: foods.barcode,
			servingSize: foods.servingSize,
			servingUnit: foods.servingUnit,
			calories: foods.calories,
			protein: foods.protein,
			carbs: foods.carbs,
			fat: foods.fat
		})
		.from(foods)
		.where(and(eq(foods.userId, userId), eq(foods.kind, 'food')))
		.orderBy(asc(foods.createdAt), asc(foods.id));

	const byBarcode = new Map<string, DuplicateFood[]>();
	const byNameBrand = new Map<string, DuplicateFood[]>();

	for (const food of all) {
		const key = productBarcode(food.barcode);
		if (key) {
			const list = byBarcode.get(key) ?? [];
			list.push(toPublic(food));
			byBarcode.set(key, list);
		}
		const nameBrandKey = `${normalize(food.name)}|${normalize(food.brand)}`;
		if (nameBrandKey !== '|') {
			const list = byNameBrand.get(nameBrandKey) ?? [];
			list.push(toPublic(food));
			byNameBrand.set(nameBrandKey, list);
		}
	}

	const groups: DuplicateGroup[] = [];

	for (const [key, items] of byBarcode) {
		if (items.length < 2) continue;
		if (!barcodeGroupNamesAreSimilar(items)) continue;
		groups.push({
			reason: 'barcode',
			key,
			foods: items
		});
	}

	for (const [key, items] of byNameBrand) {
		if (items.length < 2) continue;
		const parts = splitByBarcode(items);
		for (const part of parts) {
			if (part.foods.length < 2) continue;
			groups.push({
				reason: 'name_brand',
				key: parts.length > 1 ? `${key}|${part.barcode}` : key,
				foods: part.foods
			});
		}
	}

	groups.push(...groupBySimilarNameAndMacros(all));

	return groups;
}
