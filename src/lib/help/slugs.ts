/** Plain list for vite.config.ts, which renders each guide at build time. */
export const HELP_SLUGS = [
	'getting-started',
	'logging',
	'scanning',
	'food-database',
	'recipes',
	'meal-plan',
	'goals-maintenance',
	'body-tracking',
	'training',
	'insights',
	'ai-assistant',
	'import-export',
	'mobile-extras',
	'sync-offline'
] as const;

export type HelpSlug = (typeof HELP_SLUGS)[number];
