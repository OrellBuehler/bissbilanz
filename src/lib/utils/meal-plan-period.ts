import { weekStart } from '$lib/meal-plan/plan';
import { getDayOfWeek, shiftDate } from '$lib/utils/dates';

/**
 * The period the create sheet opens with. From a week: from the later of today and
 * the week's Monday to its Sunday. From the list: today to Sunday, on a weekend to
 * the next Sunday.
 */
export function defaultShoppingPeriod(today: string, weekOf?: string) {
	if (weekOf) {
		const monday = weekStart(weekOf);
		const sunday = shiftDate(monday, 6);
		return { from: today > monday && today <= sunday ? today : monday, to: sunday };
	}
	const sunday = shiftDate(weekStart(today), 6);
	const weekend = [0, 6].includes(getDayOfWeek(today));
	return { from: today, to: weekend ? shiftDate(sunday, 7) : sunday };
}
