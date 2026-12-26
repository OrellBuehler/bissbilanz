import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTableDB } from '../../../tests/helpers/table-db';
import { aiTasks, chatMessages, foodEntries, foods, recipes, userGoals } from './schema';

const { uploads, captureException } = vi.hoisted(() => ({
	uploads: { dir: '' },
	captureException: vi.fn()
}));
const table = createTableDB();
vi.mock('./db', () => ({ getDB: () => table.db }));
vi.mock('./images', () => ({
	get UPLOAD_DIR() {
		return uploads.dir;
	}
}));
vi.mock('@sentry/sveltekit', () => ({ captureException }));

const { buildAccountExport, toCsv } = await import('./export');

uploads.dir = mkdtempSync(join(tmpdir(), 'export-test-'));
afterAll(() => rmSync(uploads.dir, { recursive: true }));

const exported = async () => {
	const zip = await buildAccountExport('user-1');
	const files = unzipSync(new Uint8Array(await new Response(zip).arrayBuffer()));
	const text = (name: string) => strFromU8(files[name]);
	return { files, text, json: JSON.parse(text('bissbilanz.json')) };
};

describe('toCsv', () => {
	it('joins headers and rows with CRLF and a UTF-8 BOM', () => {
		const csv = toCsv(['a', 'b'], [[1, 'x']]);
		expect(csv.charCodeAt(0)).toBe(0xfeff);
		expect(csv.slice(1)).toBe('a,b\r\n1,x\r\n');
	});

	it('escapes quotes, commas, and newlines', () => {
		const csv = toCsv(['name'], [['He said "hi", twice\nand left']]);
		expect(csv).toContain('"He said ""hi"", twice\nand left"');
	});

	it('renders null and undefined as empty, booleans as true/false', () => {
		const csv = toCsv(['a', 'b', 'c'], [[null, undefined, true]]);
		expect(csv.slice(1)).toBe('a,b,c\r\n,,true\r\n');
	});

	it('renders dates as ISO 8601', () => {
		const csv = toCsv(['at'], [[new Date('2026-08-28T12:00:00Z')]]);
		expect(csv).toContain('2026-08-28T12:00:00.000Z');
	});
});

describe('buildAccountExport', () => {
	beforeEach(() => {
		table.reset();
		captureException.mockClear();
	});

	const food = (index: number, more = {}) => ({
		id: `food-${index}`,
		userId: 'user-1',
		name: `Food ${index}`,
		calories: index,
		imageUrl: null,
		...more
	});

	it('writes every food and entry of a big account once, in order', async () => {
		const count = 1203;
		table.rows.set(
			foods,
			Array.from({ length: count }, (_, index) => food(index))
		);
		table.rows.set(
			foodEntries,
			Array.from({ length: count }, (_, index) => ({
				id: `entry-${index}`,
				date: '2026-08-01',
				mealType: 'Lunch',
				name: `Food ${index}`,
				foodId: `food-${index}`,
				servings: 2,
				perServingCalories: 10.04
			}))
		);

		const { json, text } = await exported();

		const ids = (prefix: string) => Array.from({ length: count }, (_, i) => `${prefix}-${i}`);
		expect(json.foods.map((row: { id: string }) => row.id)).toEqual(ids('food'));
		expect(json.entries.map((row: { id: string }) => row.id)).toEqual(ids('entry'));
		expect(json.foods[0]).not.toHaveProperty('userId');

		const foodLines = text('csv/foods.csv').trimEnd().split('\r\n');
		expect(foodLines).toHaveLength(count + 1);
		expect(foodLines[count]).toMatch(/^Food 1202,/);
		const entryLines = text('csv/food-entries.csv').trimEnd().split('\r\n');
		expect(entryLines).toHaveLength(count + 1);
		expect(entryLines[1]).toBe('2026-08-01,,Lunch,Food 0,,food,2,20.1,0,0,0,0,');
	});

	it('writes an empty account as empty lists', async () => {
		const { json, text, files } = await exported();

		expect(json).toMatchObject({ formatVersion: 1, profile: null, foods: [], entries: [] });
		expect(json).toMatchObject({ goals: null, preferences: null, chatMessages: [] });
		expect(text('csv/foods.csv').split('\r\n')).toHaveLength(2);
		expect(files).not.toHaveProperty('csv/goals.csv');
		expect(text('README.txt')).toContain('Bissbilanz data export');
	});

	it('lays the JSON out like JSON.stringify with tabs', async () => {
		table.rows.set(foods, [food(1), food(2)]);
		table.rows.set(userGoals, [{ userId: 'user-1', calorieGoal: 2000 }]);

		const { json, text } = await exported();

		expect(text('bissbilanz.json')).toBe(JSON.stringify(json, null, '\t'));
		expect(text('csv/goals.csv')).toContain('2000,');
	});

	it('adds the uploaded images once and skips a missing file', async () => {
		const photo = new Uint8Array([1, 2, 3]);
		writeFileSync(join(uploads.dir, 'a.webp'), photo);
		writeFileSync(join(uploads.dir, 'b.webp'), photo);
		table.rows.set(foods, [
			food(1, { imageUrl: '/uploads/a.webp' }),
			food(2, { imageUrl: 'https://images.example/remote.jpg' }),
			food(3, { imageUrl: '/uploads/gone.webp' })
		]);
		table.rows.set(recipes, [
			{ id: 'recipe-1', userId: 'user-1', name: 'Soup', imageUrl: '/uploads/a.webp' }
		]);
		table.rows.set(aiTasks, [{ id: 'task-1', userId: 'user-1', photoUrls: ['/uploads/b.webp'] }]);
		table.rows.set(chatMessages, [{ id: 'message-1', role: 'user', imageUrls: null }]);

		const { files, json } = await exported();

		expect(Object.keys(files).filter((name) => name.startsWith('images/'))).toEqual([
			'images/a.webp',
			'images/b.webp'
		]);
		expect(files['images/a.webp']).toEqual(photo);
		expect(captureException).toHaveBeenCalledTimes(1);
		expect(json.chatMessages).toHaveLength(1);
	});
});
