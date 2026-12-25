import { getDB } from '$lib/server/db';
import { isEatenEntry } from '$lib/server/eaten-entries';
import { getUserTimeZone } from '$lib/server/preferences';
import {
	foodEntries,
	foods,
	recipes,
	recipeIngredients,
	weightEntries,
	sleepEntries
} from '$lib/server/schema';
import { and, eq, gte, lte, sql, asc } from 'drizzle-orm';
import {
	buildRecipeMacrosCte,
	convertedIngredientQuantitySql,
	type RecipeMacrosCte
} from '$lib/server/recipe-macros';

const buildRecipeExtendedCte = (db: ReturnType<typeof getDB>) =>
	db.$with('recipe_extended').as(
		db
			.select({
				recipeId: recipeIngredients.recipeId,
				reOmega3: sql<
					number | null
				>`SUM(${foods.omega3} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_omega3'
				),
				reOmega6: sql<
					number | null
				>`SUM(${foods.omega6} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_omega6'
				),
				reSodium: sql<
					number | null
				>`SUM(${foods.sodium} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_sodium'
				),
				reCaffeine: sql<
					number | null
				>`SUM(${foods.caffeine} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_caffeine'
				),
				reSaturatedFat: sql<
					number | null
				>`SUM(${foods.saturatedFat} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_saturated_fat'
				),
				reTransFat: sql<
					number | null
				>`SUM(${foods.transFat} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_trans_fat'
				),
				reVitaminC: sql<
					number | null
				>`SUM(${foods.vitaminC} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_vitamin_c'
				),
				reVitaminD: sql<
					number | null
				>`SUM(${foods.vitaminD} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_vitamin_d'
				),
				reVitaminE: sql<
					number | null
				>`SUM(${foods.vitaminE} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_vitamin_e'
				),
				reAlcohol: sql<
					number | null
				>`SUM(${foods.alcohol} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_alcohol'
				),
				reAddedSugars: sql<
					number | null
				>`SUM(${foods.addedSugars} * ${convertedIngredientQuantitySql} / NULLIF(${foods.servingSize}, 0)) / NULLIF(${recipes.totalServings}, 0)`.as(
					're_added_sugars'
				)
			})
			.from(recipeIngredients)
			.innerJoin(foods, eq(foods.id, recipeIngredients.foodId))
			.innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
			.groupBy(recipeIngredients.recipeId, recipes.totalServings)
	);

type RecipeExtendedCte = ReturnType<typeof buildRecipeExtendedCte>;

const caloriesExpr = (rm: RecipeMacrosCte) =>
	sql<number>`COALESCE(${foods.calories}, ${rm.rmCalories}, ${foodEntries.quickCalories}, 0) * ${foodEntries.servings}`;

const proteinExpr = (rm: RecipeMacrosCte) =>
	sql<number>`COALESCE(${foods.protein}, ${rm.rmProtein}, ${foodEntries.quickProtein}, 0) * ${foodEntries.servings}`;

const carbsExpr = (rm: RecipeMacrosCte) =>
	sql<number>`COALESCE(${foods.carbs}, ${rm.rmCarbs}, ${foodEntries.quickCarbs}, 0) * ${foodEntries.servings}`;

const fatExpr = (rm: RecipeMacrosCte) =>
	sql<number>`COALESCE(${foods.fat}, ${rm.rmFat}, ${foodEntries.quickFat}, 0) * ${foodEntries.servings}`;

const fiberExpr = (rm: RecipeMacrosCte) =>
	sql<number>`COALESCE(${foods.fiber}, ${rm.rmFiber}, ${foodEntries.quickFiber}, 0) * ${foodEntries.servings}`;

const quickNutrientExpr = (key: string) => sql`(${foodEntries.quickNutrients}->>${key})::real`;

/**
 * Calorie-weighted share of a day's food that carried a value for an extended
 * nutrient, with the entry-count share as the zero-calorie fallback. Mirrors
 * `coverageShare` in `$lib/analytics/aggregation`.
 */
const coverageExpr = (rm: RecipeMacrosCte, valueExpr: ReturnType<typeof sql>) =>
	sql<number>`COALESCE(
		SUM(CASE WHEN ${valueExpr} IS NOT NULL THEN ${caloriesExpr(rm)} ELSE 0 END) / NULLIF(SUM(${caloriesExpr(rm)}), 0),
		SUM(CASE WHEN ${valueExpr} IS NOT NULL THEN 1 ELSE 0 END)::float / COUNT(*)
	)`;

export const getWeightFoodSeries = async (userId: string, startDate: string, endDate: string) => {
	const db = getDB();
	const rm = buildRecipeMacrosCte(db, userId);

	const calorieRows = await db
		.with(rm)
		.select({
			date: foodEntries.date,
			calories: sql<number>`COALESCE(SUM(${caloriesExpr(rm)}), 0)`.as('calories')
		})
		.from(foodEntries)
		.leftJoin(foods, eq(foodEntries.foodId, foods.id))
		.leftJoin(rm, eq(rm.recipeId, foodEntries.recipeId))
		.where(
			and(
				eq(foodEntries.userId, userId),
				gte(foodEntries.date, startDate),
				lte(foodEntries.date, endDate)
			)
		)
		.groupBy(foodEntries.date)
		.orderBy(asc(foodEntries.date));

	const weightRows = await db
		.select({
			entryDate: weightEntries.entryDate,
			weightKg: weightEntries.weightKg
		})
		.from(weightEntries)
		.where(
			and(
				eq(weightEntries.userId, userId),
				gte(weightEntries.entryDate, startDate),
				lte(weightEntries.entryDate, endDate)
			)
		)
		.orderBy(asc(weightEntries.entryDate));

	const calorieMap = new Map(calorieRows.map((r) => [r.date, r.calories]));
	const weightMap = new Map(weightRows.map((r) => [r.entryDate, r.weightKg]));

	const allDates = new Set([...calorieMap.keys(), ...weightMap.keys()]);
	const sorted = [...allDates].sort();

	const series = sorted.map((date) => ({
		date,
		calories: calorieMap.get(date) ?? null,
		weightKg: weightMap.get(date) ?? null,
		movingAvg: null as number | null
	}));

	for (let i = 0; i < series.length; i++) {
		const currentDate = new Date(series[i].date + 'T00:00:00Z').getTime();
		const windowStart = currentDate - 6 * 86_400_000;
		const values: number[] = [];
		for (let j = i; j >= 0; j--) {
			const d = new Date(series[j].date + 'T00:00:00Z').getTime();
			if (d < windowStart) break;
			if (series[j].weightKg !== null) values.push(series[j].weightKg!);
		}
		if (values.length > 0) {
			series[i].movingAvg = values.reduce((a, b) => a + b, 0) / values.length;
		}
	}

	return series;
};

export const getDailyNutrientTotals = async (
	userId: string,
	startDate: string,
	endDate: string
) => {
	const db = getDB();
	const rm = buildRecipeMacrosCte(db, userId);
	const re = buildRecipeExtendedCte(db);

	const rows = await db
		.with(rm, re)
		.select({
			date: foodEntries.date,
			calories: sql<number>`COALESCE(SUM(${caloriesExpr(rm)}), 0)`.as('calories'),
			protein: sql<number>`COALESCE(SUM(${proteinExpr(rm)}), 0)`.as('protein'),
			carbs: sql<number>`COALESCE(SUM(${carbsExpr(rm)}), 0)`.as('carbs'),
			fat: sql<number>`COALESCE(SUM(${fatExpr(rm)}), 0)`.as('fat'),
			fiber: sql<number>`COALESCE(SUM(${fiberExpr(rm)}), 0)`.as('fiber'),
			omega3: sql<
				number | null
			>`SUM(COALESCE(${foods.omega3}, ${re.reOmega3}, ${quickNutrientExpr('omega3')}) * ${foodEntries.servings})`.as(
				'omega3'
			),
			omega6: sql<
				number | null
			>`SUM(COALESCE(${foods.omega6}, ${re.reOmega6}, ${quickNutrientExpr('omega6')}) * ${foodEntries.servings})`.as(
				'omega6'
			),
			sodium: sql<
				number | null
			>`SUM(COALESCE(${foods.sodium}, ${re.reSodium}, ${quickNutrientExpr('sodium')}) * ${foodEntries.servings})`.as(
				'sodium'
			),
			caffeine: sql<
				number | null
			>`SUM(COALESCE(${foods.caffeine}, ${re.reCaffeine}, ${quickNutrientExpr('caffeine')}) * ${foodEntries.servings})`.as(
				'caffeine'
			),
			saturatedFat: sql<
				number | null
			>`SUM(COALESCE(${foods.saturatedFat}, ${re.reSaturatedFat}, ${quickNutrientExpr('saturatedFat')}) * ${foodEntries.servings})`.as(
				'saturated_fat'
			),
			transFat: sql<
				number | null
			>`SUM(COALESCE(${foods.transFat}, ${re.reTransFat}, ${quickNutrientExpr('transFat')}) * ${foodEntries.servings})`.as(
				'trans_fat'
			),
			vitaminC: sql<
				number | null
			>`SUM(COALESCE(${foods.vitaminC}, ${re.reVitaminC}, ${quickNutrientExpr('vitaminC')}) * ${foodEntries.servings})`.as(
				'vitamin_c'
			),
			vitaminD: sql<
				number | null
			>`SUM(COALESCE(${foods.vitaminD}, ${re.reVitaminD}, ${quickNutrientExpr('vitaminD')}) * ${foodEntries.servings})`.as(
				'vitamin_d'
			),
			vitaminE: sql<
				number | null
			>`SUM(COALESCE(${foods.vitaminE}, ${re.reVitaminE}, ${quickNutrientExpr('vitaminE')}) * ${foodEntries.servings})`.as(
				'vitamin_e'
			),
			alcohol: sql<
				number | null
			>`SUM(COALESCE(${foods.alcohol}, ${re.reAlcohol}, ${quickNutrientExpr('alcohol')}) * ${foodEntries.servings})`.as(
				'alcohol'
			),
			addedSugars: sql<
				number | null
			>`SUM(COALESCE(${foods.addedSugars}, ${re.reAddedSugars}, ${quickNutrientExpr('addedSugars')}) * ${foodEntries.servings})`.as(
				'added_sugars'
			),
			omega3Coverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.omega3}, ${re.reOmega3}, ${quickNutrientExpr('omega3')})`
			).as('omega3_coverage'),
			omega6Coverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.omega6}, ${re.reOmega6}, ${quickNutrientExpr('omega6')})`
			).as('omega6_coverage'),
			sodiumCoverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.sodium}, ${re.reSodium}, ${quickNutrientExpr('sodium')})`
			).as('sodium_coverage'),
			caffeineCoverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.caffeine}, ${re.reCaffeine}, ${quickNutrientExpr('caffeine')})`
			).as('caffeine_coverage'),
			saturatedFatCoverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.saturatedFat}, ${re.reSaturatedFat}, ${quickNutrientExpr('saturatedFat')})`
			).as('saturated_fat_coverage'),
			transFatCoverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.transFat}, ${re.reTransFat}, ${quickNutrientExpr('transFat')})`
			).as('trans_fat_coverage'),
			vitaminCCoverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.vitaminC}, ${re.reVitaminC}, ${quickNutrientExpr('vitaminC')})`
			).as('vitamin_c_coverage'),
			vitaminDCoverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.vitaminD}, ${re.reVitaminD}, ${quickNutrientExpr('vitaminD')})`
			).as('vitamin_d_coverage'),
			vitaminECoverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.vitaminE}, ${re.reVitaminE}, ${quickNutrientExpr('vitaminE')})`
			).as('vitamin_e_coverage'),
			alcoholCoverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.alcohol}, ${re.reAlcohol}, ${quickNutrientExpr('alcohol')})`
			).as('alcohol_coverage'),
			addedSugarsCoverage: coverageExpr(
				rm,
				sql`COALESCE(${foods.addedSugars}, ${re.reAddedSugars}, ${quickNutrientExpr('addedSugars')})`
			).as('added_sugars_coverage')
		})
		.from(foodEntries)
		.leftJoin(foods, eq(foodEntries.foodId, foods.id))
		.leftJoin(rm, eq(rm.recipeId, foodEntries.recipeId))
		.leftJoin(re, eq(re.recipeId, foodEntries.recipeId))
		.where(
			and(
				eq(foodEntries.userId, userId),
				gte(foodEntries.date, startDate),
				lte(foodEntries.date, endDate)
			)
		)
		.groupBy(foodEntries.date)
		.orderBy(asc(foodEntries.date));

	return rows;
};

export const getMealTimingData = async (userId: string, startDate: string, endDate: string) => {
	const db = getDB();
	const rm = buildRecipeMacrosCte(db, userId);

	const rows = await db
		.with(rm)
		.select({
			date: foodEntries.date,
			mealType: foodEntries.mealType,
			eatenAt: foodEntries.eatenAt,
			foodId: foodEntries.foodId,
			recipeId: foodEntries.recipeId,
			calories: sql<number>`${caloriesExpr(rm)}`.as('calories'),
			foodName: sql<string>`COALESCE(${foods.name}, ${foodEntries.quickName}, 'Unknown')`.as(
				'foodName'
			),
			eaten: sql<boolean>`${isEatenEntry()}`.as('eaten')
		})
		.from(foodEntries)
		.leftJoin(foods, eq(foodEntries.foodId, foods.id))
		.leftJoin(rm, eq(rm.recipeId, foodEntries.recipeId))
		.where(
			and(
				eq(foodEntries.userId, userId),
				gte(foodEntries.date, startDate),
				lte(foodEntries.date, endDate)
			)
		)
		.orderBy(asc(foodEntries.date), asc(foodEntries.eatenAt));

	return rows.map((r) => ({
		date: r.date,
		mealType: r.mealType,
		eatenAt: r.eatenAt.toISOString(),
		foodId: r.foodId,
		recipeId: r.recipeId,
		calories: r.calories,
		foodName: r.foodName,
		supplement: !r.eaten
	}));
};

export const getSleepFoodCorrelationData = async (
	userId: string,
	startDate: string,
	endDate: string,
	timezone?: string
) => {
	// "Evening" is defined in the user's local time, so the AT TIME ZONE shift
	// uses their stored timezone rather than a hardcoded one.
	const tz = timezone ?? (await getUserTimeZone(userId));
	const db = getDB();

	const rm = buildRecipeMacrosCte(db, userId);

	const eveningEntries = await db
		.with(rm)
		.select({
			date: foodEntries.date,
			calories: sql<number>`${caloriesExpr(rm)}`.as('calories'),
			eatenAt: foodEntries.eatenAt
		})
		.from(foodEntries)
		.leftJoin(foods, eq(foodEntries.foodId, foods.id))
		.leftJoin(rm, eq(rm.recipeId, foodEntries.recipeId))
		.where(
			and(
				eq(foodEntries.userId, userId),
				gte(foodEntries.date, startDate),
				lte(foodEntries.date, endDate),
				sql`EXTRACT(HOUR FROM ${foodEntries.eatenAt} AT TIME ZONE ${tz}) >= 17`
			)
		)
		.orderBy(asc(foodEntries.date));

	const sleepRows = await db
		.select({
			entryDate: sleepEntries.entryDate,
			durationMinutes: sleepEntries.durationMinutes,
			quality: sleepEntries.quality
		})
		.from(sleepEntries)
		.where(
			and(
				eq(sleepEntries.userId, userId),
				gte(sleepEntries.entryDate, startDate),
				lte(sleepEntries.entryDate, endDate)
			)
		)
		.orderBy(asc(sleepEntries.entryDate));

	const eveningCaloriesByDate = new Map<string, number>();
	for (const row of eveningEntries) {
		const prev = eveningCaloriesByDate.get(row.date) ?? 0;
		eveningCaloriesByDate.set(row.date, prev + row.calories);
	}

	return sleepRows.map((row) => {
		const prevDate = new Date(row.entryDate + 'T00:00:00Z');
		prevDate.setUTCDate(prevDate.getUTCDate() - 1);
		const prevDateStr = prevDate.toISOString().slice(0, 10);
		return {
			date: row.entryDate,
			eveningCalories: eveningCaloriesByDate.get(prevDateStr) ?? null,
			sleepDurationMinutes: row.durationMinutes,
			sleepQuality: row.quality
		};
	});
};

export const getExtendedNutrientEntries = async (
	userId: string,
	startDate: string,
	endDate: string
) => {
	const db = getDB();
	const rm = buildRecipeMacrosCte(db, userId);
	const re = buildRecipeExtendedCte(db);

	const rows = await db
		.with(rm, re)
		.select({
			date: foodEntries.date,
			mealType: foodEntries.mealType,
			eatenAt: foodEntries.eatenAt,
			foodId: foodEntries.foodId,
			recipeId: foodEntries.recipeId,
			foodName: sql<string>`COALESCE(${foods.name}, ${foodEntries.quickName}, 'Unknown')`.as(
				'food_name'
			),
			calories: sql<number>`${caloriesExpr(rm)}`.as('calories'),
			protein: sql<number>`${proteinExpr(rm)}`.as('protein'),
			carbs: sql<number>`${carbsExpr(rm)}`.as('carbs'),
			fat: sql<number>`${fatExpr(rm)}`.as('fat'),
			fiber: sql<number>`${fiberExpr(rm)}`.as('fiber'),
			novaGroup: sql<number | null>`${foods.novaGroup}`.as('nova_group'),
			omega3: sql<
				number | null
			>`COALESCE(${foods.omega3}, ${re.reOmega3}, ${quickNutrientExpr('omega3')}) * ${foodEntries.servings}`.as(
				'omega3'
			),
			omega6: sql<
				number | null
			>`COALESCE(${foods.omega6}, ${re.reOmega6}, ${quickNutrientExpr('omega6')}) * ${foodEntries.servings}`.as(
				'omega6'
			),
			sodium: sql<
				number | null
			>`COALESCE(${foods.sodium}, ${re.reSodium}, ${quickNutrientExpr('sodium')}) * ${foodEntries.servings}`.as(
				'sodium'
			),
			caffeine: sql<
				number | null
			>`COALESCE(${foods.caffeine}, ${re.reCaffeine}, ${quickNutrientExpr('caffeine')}) * ${foodEntries.servings}`.as(
				'caffeine'
			),
			saturatedFat: sql<
				number | null
			>`COALESCE(${foods.saturatedFat}, ${re.reSaturatedFat}, ${quickNutrientExpr('saturatedFat')}) * ${foodEntries.servings}`.as(
				'saturated_fat'
			),
			transFat: sql<
				number | null
			>`COALESCE(${foods.transFat}, ${re.reTransFat}, ${quickNutrientExpr('transFat')}) * ${foodEntries.servings}`.as(
				'trans_fat'
			),
			vitaminC: sql<
				number | null
			>`COALESCE(${foods.vitaminC}, ${re.reVitaminC}, ${quickNutrientExpr('vitaminC')}) * ${foodEntries.servings}`.as(
				'vitamin_c'
			),
			vitaminD: sql<
				number | null
			>`COALESCE(${foods.vitaminD}, ${re.reVitaminD}, ${quickNutrientExpr('vitaminD')}) * ${foodEntries.servings}`.as(
				'vitamin_d'
			),
			vitaminE: sql<
				number | null
			>`COALESCE(${foods.vitaminE}, ${re.reVitaminE}, ${quickNutrientExpr('vitaminE')}) * ${foodEntries.servings}`.as(
				'vitamin_e'
			),
			alcohol: sql<
				number | null
			>`COALESCE(${foods.alcohol}, ${re.reAlcohol}, ${quickNutrientExpr('alcohol')}) * ${foodEntries.servings}`.as(
				'alcohol'
			),
			addedSugars: sql<
				number | null
			>`COALESCE(${foods.addedSugars}, ${re.reAddedSugars}, ${quickNutrientExpr('addedSugars')}) * ${foodEntries.servings}`.as(
				'added_sugars'
			)
		})
		.from(foodEntries)
		.leftJoin(foods, eq(foodEntries.foodId, foods.id))
		.leftJoin(rm, eq(rm.recipeId, foodEntries.recipeId))
		.leftJoin(re, eq(re.recipeId, foodEntries.recipeId))
		.where(
			and(
				eq(foodEntries.userId, userId),
				gte(foodEntries.date, startDate),
				lte(foodEntries.date, endDate)
			)
		)
		.orderBy(asc(foodEntries.date), asc(foodEntries.eatenAt));

	return rows.map((r) => ({
		date: r.date,
		mealType: r.mealType,
		eatenAt: r.eatenAt.toISOString(),
		foodId: r.foodId,
		recipeId: r.recipeId,
		foodName: r.foodName,
		calories: r.calories,
		protein: r.protein,
		carbs: r.carbs,
		fat: r.fat,
		fiber: r.fiber,
		novaGroup: r.novaGroup,
		omega3: r.omega3,
		omega6: r.omega6,
		sodium: r.sodium,
		caffeine: r.caffeine,
		saturatedFat: r.saturatedFat,
		transFat: r.transFat,
		vitaminC: r.vitaminC,
		vitaminD: r.vitaminD,
		vitaminE: r.vitaminE,
		alcohol: r.alcohol,
		addedSugars: r.addedSugars
	}));
};

export const getFoodDiversityData = async (userId: string, startDate: string, endDate: string) => {
	const db = getDB();

	const rows = await db
		.select({
			date: foodEntries.date,
			foodId: foodEntries.foodId,
			recipeId: foodEntries.recipeId,
			foodName: sql<string>`COALESCE(${foods.name}, ${foodEntries.quickName}, 'Unknown')`.as(
				'food_name'
			),
			novaGroup: sql<number | null>`${foods.novaGroup}`.as('nova_group')
		})
		.from(foodEntries)
		.leftJoin(foods, eq(foodEntries.foodId, foods.id))
		.where(
			and(
				eq(foodEntries.userId, userId),
				gte(foodEntries.date, startDate),
				lte(foodEntries.date, endDate),
				isEatenEntry()
			)
		)
		.orderBy(asc(foodEntries.date));

	return rows;
};
