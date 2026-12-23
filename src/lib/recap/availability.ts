export const FIRST_RECAP_YEAR = 2026;

export const recapUnlocksOn = (year: number): string => `${year}-12-31`;

export const recapSettlesOn = (year: number): string => `${year + 1}-01-07`;

export const isRecapUnlocked = (year: number, today: string): boolean =>
	year >= FIRST_RECAP_YEAR && today >= recapUnlocksOn(year);

export const isRecapSettled = (year: number, today: string): boolean =>
	today > recapSettlesOn(year);
