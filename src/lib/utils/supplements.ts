import type { ScheduleType } from '$lib/supplement-units';
import {
	isScheduleDue,
	isSupplementScheduledOn,
	scheduleRuleFromLegacy
} from '$lib/utils/supplement-schedule';

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * Determine if a supplement is due on a given date, from the legacy schedule fields alone (the
 * date is read as that local calendar day). Prefer `isSupplementScheduledOn`, which reads the
 * recurrence rule first.
 */
export function isSupplementDue(
	scheduleType: ScheduleType,
	scheduleDays: number[] | null,
	scheduleStartDate: string | null,
	date: Date
): boolean {
	const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
	return isScheduleDue(scheduleRuleFromLegacy(scheduleType, scheduleDays), scheduleStartDate, day);
}

/**
 * Whether a supplement is due on a calendar day ("YYYY-MM-DD"): its recurrence rule when it has
 * one, else the legacy schedule fields. The checklists on the device list only these, as the
 * server's checklist does.
 */
export function isSupplementDueOnDay(
	supplement: {
		scheduleRule?: string | null;
		scheduleType: string;
		scheduleDays: number[] | null;
		scheduleStartDate: string | null;
	},
	day: string
): boolean {
	return isSupplementScheduledOn(supplement, day);
}

/**
 * Parse "<number> <unit>" (e.g. "42 mg") out of an ingredient's `ingredientsText`.
 * Returns `parsed: true` only when the entire text matches that pattern so the
 * caller can preserve richer free-form labels (e.g. "5000 IU, sunflower oil")
 * verbatim for round-trip safety.
 */
export function parseDosage(text: string | null | undefined): {
	dosage: number;
	unit: string;
	parsed: boolean;
} {
	if (!text) return { dosage: 0, unit: 'mg', parsed: false };
	const match = text.match(/^\s*([\d.]+)\s*(\S+)\s*$/);
	if (!match) return { dosage: 0, unit: 'mg', parsed: false };
	const n = parseFloat(match[1]);
	if (isNaN(n)) return { dosage: 0, unit: 'mg', parsed: false };
	return { dosage: n, unit: match[2], parsed: true };
}

/**
 * Format a schedule into a human-readable summary.
 */
export function formatSchedule(scheduleType: ScheduleType, scheduleDays: number[] | null): string {
	const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

	switch (scheduleType) {
		case 'daily':
			return 'Daily';
		case 'every_other_day':
			return 'Every other day';
		case 'weekly':
		case 'specific_days':
			if (!scheduleDays || scheduleDays.length === 0) return 'No days set';
			return scheduleDays.map((d) => dayNames[d]).join(', ');
		default:
			return 'Unknown';
	}
}
