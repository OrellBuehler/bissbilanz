import * as m from '$lib/paraglide/messages';

/**
 * Display name of a meal type: the four default meals are stored in English
 * ("Breakfast") and shown in the app language; custom meals keep their name.
 */
export function mealLabel(mealType: string): string {
	switch (mealType) {
		case 'Breakfast':
			return m.meal_breakfast();
		case 'Lunch':
			return m.meal_lunch();
		case 'Dinner':
			return m.meal_dinner();
		case 'Snacks':
			return m.meal_snacks();
		default:
			return mealType;
	}
}
