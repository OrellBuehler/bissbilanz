export type PlannedMeal = {
	id: string;
	date: string;
	mealType: string;
	foodId: string | null;
	recipeId: string | null;
	/** What the user eats; only cooking and shopping multiply it by `people`. */
	servings: number;
	people: number;
	cookedServings: number | null;
	leftoverOfId: string | null;
	quickName: string | null;
	quickCalories: number | null;
	quickProtein: number | null;
	quickCarbs: number | null;
	quickFat: number | null;
	quickFiber: number | null;
	name: string;
	/** Per serving, like the other nutrients; null when unknown. */
	calories: number | null;
	protein: number | null;
	carbs: number | null;
	fat: number | null;
	fiber: number | null;
	logged: boolean;
};

export type PlannedMealDraft = Pick<
	PlannedMeal,
	| 'id'
	| 'date'
	| 'mealType'
	| 'foodId'
	| 'recipeId'
	| 'servings'
	| 'people'
	| 'cookedServings'
	| 'leftoverOfId'
	| 'quickName'
	| 'quickCalories'
	| 'quickProtein'
	| 'quickCarbs'
	| 'quickFat'
	| 'quickFiber'
>;

export type PlanNutrition = {
	calories: number;
	protein: number;
	carbs: number;
	fat: number;
	fiber: number;
};

export type PlanDay = PlanNutrition & { date: string; meals: number };

export type PlanWeek = {
	start: string;
	end: string;
	isoWeek: number;
	days: PlanDay[];
	/** Days with at least one meal whose calories are known. */
	plannedDays: number;
	/** Per planned day; null while no day is planned. */
	average: PlanNutrition | null;
};

export type Leftover = { mealId: string; servings: number };

export type PlanFood = {
	id: string;
	name: string;
	brand: string | null;
	servingSize: number;
	servingUnit: string;
	labels: string[];
};

export type PlanRecipe = {
	id: string;
	name: string;
	totalServings: number;
	ingredients: { foodId: string; quantity: number; servingUnit: string }[];
};

export type ShoppingUse = {
	date: string;
	mealType: string;
	/** The recipe it is for; null for a food planned as such. */
	name: string | null;
	amount: number | null;
	count: number | null;
};

export type ShoppingItem = {
	id: string;
	name: string;
	key: string;
	amount: number | null;
	unit: 'g' | 'ml' | null;
	count: number | null;
	category: string;
	fromPlan: boolean;
	uses: ShoppingUse[];
	checked: boolean;
};

export type ShoppingPref = {
	key: string;
	name: string | null;
	category: string | null;
	pantry: boolean | null;
};

export type ShoppingNeed = Omit<ShoppingItem, 'id' | 'fromPlan' | 'checked'> & {
	/** Offered under "I still have that". */
	staple: boolean;
	/** Stays off the list. */
	pantry: boolean;
};

export type BalanceGroup = 'produce' | 'legumes' | 'meat' | 'fish' | 'nuts' | 'sweets';

export type BalanceVerdict = 'met' | 'below' | 'above';

export type BalanceRow = {
	group: BalanceGroup;
	/** Portions per day (`produce`, `sweets`), meals per week (`legumes`, `meat`, `fish`) or days (`nuts`). */
	value: number;
	verdict: BalanceVerdict;
};

export type PlanBalance = {
	/** Days with at least one meal whose foods are known. */
	days: number;
	/** Meals that could not be counted: estimates, notes and dishes with unknown foods. */
	uncounted: number;
	/** Empty while there is nothing to count. */
	groups: BalanceRow[];
	met: number;
};

export type FillCandidate = {
	/** `food:<id>` or `recipe:<id>` */
	key: string;
	name: string;
	calories: number;
	protein: number;
	rating: number | null;
	/** The amount the user usually eats. */
	servings: number;
	/** How often it was the dish of a meal in the last 90 days, by meal type. */
	meals: Record<string, number>;
};

export type FillRules = {
	/** The meal types to fill, in the user's order. */
	mealTypes: string[];
	/** Only dishes with four or five stars. */
	onlyRated: boolean;
	/** How often a dish may be eaten in the week, leftovers included. */
	maxPerWeek: number;
	useLeftovers: boolean;
};

export type FillReason =
	'leftover' | 'produce' | 'legumes' | 'fish' | 'rated' | 'usual' | 'untried';

export type FillPick = {
	date: string;
	mealType: string;
	foodId: string | null;
	recipeId: string | null;
	name: string;
	servings: number;
	cookedServings: number | null;
	/** The planned meal, or an earlier pick by its `id`, this eats the rest of. */
	leftoverOfId: string | null;
	calories: number | null;
	rating: number | null;
	reasons: FillReason[];
	id: string;
};
