/**
 * The app-wide Log food sheet. The shell mounts one LogFoodSheet; anything can
 * open it: the "+" in the tab bar / rail, a meal's "+" on Today, the command
 * palette, a scanned barcode or the PWA "add" shortcut.
 */
export type LogFoodRequest = {
	/** Meal to log to; defaults to the meal for the current time of day. */
	mealType?: string | null;
	/** ISO date; defaults to the day shown on Today, else today. */
	date?: string | null;
	/** Opens with this food expanded. */
	foodId?: string | null;
	/** Opens with this recipe expanded. */
	recipeId?: string | null;
	/** Starts on quick entry instead of the food list. */
	quick?: boolean;
	/** Opens the barcode scanner first; a found food opens expanded. */
	scan?: boolean;
};

export const logFood = $state<{ open: boolean; request: LogFoodRequest; seq: number }>({
	open: false,
	request: {},
	seq: 0
});

export function openLogFood(request: LogFoodRequest = {}): void {
	logFood.request = request;
	logFood.seq += 1;
	// A scan request opens the scanner first; the sheet follows with the food.
	logFood.open = !request.scan;
}

export function closeLogFood(): void {
	logFood.open = false;
}
