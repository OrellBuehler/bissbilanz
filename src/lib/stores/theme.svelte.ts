import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';

/**
 * Appearance preference (System / Light / Dark), stored per device in
 * localStorage like the other device-local preferences. The inline script in
 * src/app.html applies the same rule before first paint, so the two must stay
 * in sync: the storage key, the values and the `dark` class on <html>.
 */
export const THEME_STORAGE_KEY = 'bissbilanz_theme';
export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/** Ground colours, used for the browser/PWA chrome (`theme-color`). */
const GROUND = { light: '#ffffff', dark: '#0c0e11' } as const;

const DARK_QUERY = '(prefers-color-scheme: dark)';

export function isThemePreference(value: unknown): value is ThemePreference {
	return typeof value === 'string' && (THEME_PREFERENCES as readonly string[]).includes(value);
}

function readPreference(): ThemePreference {
	if (!browser) return 'system';
	try {
		const raw = localStorage.getItem(THEME_STORAGE_KEY);
		return isThemePreference(raw) ? raw : 'system';
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'theme.read' } });
		return 'system';
	}
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): 'light' | 'dark' {
	if (preference === 'system') return systemDark ? 'dark' : 'light';
	return preference;
}

const state = $state<{ preference: ThemePreference; systemDark: boolean }>({
	preference: readPreference(),
	systemDark: browser ? window.matchMedia(DARK_QUERY).matches : false
});

function apply() {
	if (!browser) return;
	const resolved = resolveTheme(state.preference, state.systemDark);
	const root = document.documentElement;
	root.classList.toggle('dark', resolved === 'dark');
	root.style.colorScheme = resolved;
	for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
		if (state.preference === 'system') {
			const media = meta.getAttribute('media') ?? '';
			meta.content = media.includes('dark') ? GROUND.dark : GROUND.light;
		} else {
			meta.content = GROUND[resolved];
		}
	}
}

if (browser) {
	window.matchMedia(DARK_QUERY).addEventListener('change', (event) => {
		state.systemDark = event.matches;
		apply();
	});
}

export const theme = {
	get preference(): ThemePreference {
		return state.preference;
	},
	get resolved(): 'light' | 'dark' {
		return resolveTheme(state.preference, state.systemDark);
	}
};

export function setThemePreference(preference: ThemePreference): void {
	state.preference = preference;
	if (browser) {
		try {
			if (preference === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
			else localStorage.setItem(THEME_STORAGE_KEY, preference);
		} catch (err) {
			Sentry.captureException(err, { level: 'warning', extra: { context: 'theme.persist' } });
		}
	}
	apply();
}
