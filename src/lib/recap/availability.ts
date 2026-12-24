export const FIRST_RECAP_YEAR = 2026;

export const recapUnlocksOn = (year: number): string => `${year}-12-31`;

export const recapSettlesOn = (year: number): string => `${year + 1}-01-07`;

export const isRecapUnlocked = (year: number, today: string): boolean =>
	year >= FIRST_RECAP_YEAR && today >= recapUnlocksOn(year);

export const isRecapSettled = (year: number, today: string): boolean =>
	today > recapSettlesOn(year);

export const announcedRecapYear = (today: string): number | null => {
	const year = Number(today.slice(0, 4));
	if (isRecapUnlocked(year, today)) return year;
	return today.slice(5, 7) === '01' && year - 1 >= FIRST_RECAP_YEAR ? year - 1 : null;
};
