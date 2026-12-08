export const TODAY_HERO_FIGURES = ['remaining', 'eaten', 'budget'] as const;

export type TodayHeroFigure = (typeof TODAY_HERO_FIGURES)[number];

export const DEFAULT_TODAY_HERO_FIGURE: TodayHeroFigure = 'remaining';

/** The stored choice; unset or a value this build does not know reads as calories left. */
export function todayHeroFigure(value: string | null | undefined): TodayHeroFigure {
	return TODAY_HERO_FIGURES.find((figure) => figure === value) ?? DEFAULT_TODAY_HERO_FIGURE;
}

export type TodayHeroCaption = { kind: 'eaten' | 'left' | 'over' | 'goal'; value: number };

export type TodayHero = {
	eaten: number;
	goal: number | null;
	figure: number;
	label: 'left' | 'over' | 'eaten' | 'budget' | 'kcal';
	tone: 'accent' | 'destructive';
	over: boolean;
	progress: number | null;
	leftCaption: TodayHeroCaption | null;
	rightCaption: TodayHeroCaption | null;
	activityNote: number | null;
};

/**
 * Today's headline for the todayHeroFigure preference (rule in CLAUDE.md,
 * "Today's big number"). Pinned by tests/fixtures/shared/today-hero.json.
 */
export function todayHero(input: {
	mode: string | null | undefined;
	eaten: number;
	goal: number | null | undefined;
	activityBonus: number;
}): TodayHero {
	const eaten = Math.round(input.eaten);
	const rounded = Math.round(input.goal ?? 0);
	const goal = rounded > 0 ? rounded : null;
	if (goal === null) {
		return {
			eaten,
			goal,
			figure: eaten,
			label: 'kcal',
			tone: 'accent',
			over: false,
			progress: null,
			leftCaption: null,
			rightCaption: null,
			activityNote: null
		};
	}

	const left = goal - eaten;
	const over = left < 0;
	const balance: TodayHeroCaption = { kind: over ? 'over' : 'left', value: Math.abs(left) };
	const day = {
		eaten,
		goal,
		over,
		progress: eaten / goal,
		activityNote: input.activityBonus > 0 ? input.activityBonus : null
	};
	const overTone = over ? 'destructive' : 'accent';

	switch (todayHeroFigure(input.mode)) {
		case 'eaten':
			return {
				...day,
				figure: eaten,
				label: 'eaten',
				tone: overTone,
				leftCaption: balance,
				rightCaption: { kind: 'goal', value: goal }
			};
		case 'budget':
			return {
				...day,
				figure: goal,
				label: 'budget',
				tone: 'accent',
				leftCaption: { kind: 'eaten', value: eaten },
				rightCaption: balance
			};
		case 'remaining':
			return {
				...day,
				figure: Math.abs(left),
				label: over ? 'over' : 'left',
				tone: overTone,
				leftCaption: { kind: 'eaten', value: eaten },
				rightCaption: { kind: 'goal', value: goal }
			};
	}
}
