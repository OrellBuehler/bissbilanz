import { afterEach, describe, expect, it, vi } from 'vitest';

type Listener = (event: { matches: boolean }) => void;

function setupDom(options: { stored?: string | null; systemDark?: boolean; throws?: boolean }) {
	const storage = new Map<string, string>();
	if (options.stored) storage.set('bissbilanz_theme', options.stored);
	const listeners: Listener[] = [];
	const classes = new Set<string>();
	const metas = [
		{ content: '', getAttribute: () => '(prefers-color-scheme: light)' },
		{ content: '', getAttribute: () => '(prefers-color-scheme: dark)' }
	];
	const root = {
		classList: {
			toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
			contains: (name: string) => classes.has(name)
		},
		style: { colorScheme: '' }
	};
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => {
			if (options.throws) throw new Error('blocked');
			return storage.get(key) ?? null;
		},
		setItem: (key: string, value: string) => {
			if (options.throws) throw new Error('blocked');
			storage.set(key, value);
		},
		removeItem: (key: string) => {
			if (options.throws) throw new Error('blocked');
			storage.delete(key);
		}
	});
	vi.stubGlobal('window', {
		matchMedia: () => ({
			matches: options.systemDark ?? false,
			addEventListener: (_: string, listener: Listener) => listeners.push(listener)
		})
	});
	vi.stubGlobal('document', {
		documentElement: root,
		querySelectorAll: () => metas
	});
	return { storage, listeners, classes, metas, root };
}

describe('theme store', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.resetModules();
	});

	it('resolves System from the colour scheme and keeps explicit choices', async () => {
		setupDom({});
		const { resolveTheme } = await import('../theme.svelte');
		expect(resolveTheme('system', true)).toBe('dark');
		expect(resolveTheme('system', false)).toBe('light');
		expect(resolveTheme('light', true)).toBe('light');
		expect(resolveTheme('dark', false)).toBe('dark');
	});

	it('accepts only the three preferences', async () => {
		setupDom({});
		const { isThemePreference } = await import('../theme.svelte');
		expect(isThemePreference('system')).toBe(true);
		expect(isThemePreference('dark')).toBe(true);
		expect(isThemePreference('sepia')).toBe(false);
		expect(isThemePreference(null)).toBe(false);
	});

	it('starts from the stored preference, System when nothing valid is stored', async () => {
		setupDom({ stored: 'dark' });
		let store = await import('../theme.svelte');
		expect(store.theme.preference).toBe('dark');
		expect(store.theme.resolved).toBe('dark');

		vi.resetModules();
		setupDom({ stored: 'nonsense', systemDark: true });
		store = await import('../theme.svelte');
		expect(store.theme.preference).toBe('system');
		expect(store.theme.resolved).toBe('dark');
	});

	it('applies and stores a choice, and forgets it again for System', async () => {
		const dom = setupDom({ systemDark: false });
		const { setThemePreference, theme } = await import('../theme.svelte');

		setThemePreference('dark');
		expect(theme.preference).toBe('dark');
		expect(dom.storage.get('bissbilanz_theme')).toBe('dark');
		expect(dom.classes.has('dark')).toBe(true);
		expect(dom.root.style.colorScheme).toBe('dark');
		expect(dom.metas.map((meta) => meta.content)).toEqual(['#0c0e11', '#0c0e11']);

		setThemePreference('system');
		expect(dom.storage.has('bissbilanz_theme')).toBe(false);
		expect(dom.classes.has('dark')).toBe(false);
		expect(dom.metas.map((meta) => meta.content)).toEqual(['#ffffff', '#0c0e11']);
	});

	it('follows the system colour scheme while on System', async () => {
		const dom = setupDom({ systemDark: false });
		const { theme } = await import('../theme.svelte');
		expect(theme.resolved).toBe('light');

		dom.listeners.forEach((listener) => listener({ matches: true }));
		expect(theme.resolved).toBe('dark');
		expect(dom.classes.has('dark')).toBe(true);
	});

	it('never crashes when storage is blocked', async () => {
		setupDom({ throws: true });
		const { setThemePreference, theme } = await import('../theme.svelte');
		expect(theme.preference).toBe('system');
		expect(() => setThemePreference('light')).not.toThrow();
		expect(theme.resolved).toBe('light');
	});
});
