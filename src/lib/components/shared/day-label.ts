import { shiftDate, today } from '$lib/utils/dates';
import { shortDayLabel } from '$lib/utils/ledger-dates';
import * as m from '$lib/paraglide/messages';

/**
 * A day in a ledger row, in the app language: "Today", "Yesterday", otherwise
 * "Mon 30 Nov" / "Mo., 30. Nov.".
 */
export function dayLabel(iso: string): string {
	const now = today();
	if (iso === now) return m.dashboard_today();
	if (iso === shiftDate(now, -1)) return m.dashboard_yesterday();
	return shortDayLabel(iso);
}
