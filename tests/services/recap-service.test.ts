import { beforeEach, describe, expect, test, vi } from 'vitest';
import { buildRecap } from '$lib/recap/build';
import { fullDiary } from '../helpers/recap-diary';

const GET = vi.fn();
const PATCH = vi.fn();

vi.mock('$lib/api/client', () => ({ api: { GET, PATCH } }));
vi.mock('@sentry/sveltekit', () => ({ captureException: vi.fn() }));

const { recapService } = await import('$lib/services/recap-service.svelte');
const recap = buildRecap(fullDiary())!;

beforeEach(() => vi.clearAllMocks());

describe('recapService', () => {
	test('lists the years, or none when the server gives no answer', async () => {
		GET.mockResolvedValueOnce({ data: { recaps: [{ year: 2026, preview: false }] } });
		expect(await recapService.list()).toEqual([{ year: 2026, preview: false }]);
		GET.mockResolvedValueOnce({ data: undefined });
		expect(await recapService.list()).toEqual([]);
		GET.mockRejectedValueOnce(new TypeError('offline'));
		expect(await recapService.list()).toEqual([]);
	});

	test('returns a review with its share choice', async () => {
		GET.mockResolvedValueOnce({
			data: { recap, shareItems: ['days'], preview: false },
			response: { status: 200 }
		});
		expect(await recapService.get(2026)).toEqual({
			kind: 'ready',
			recap,
			shareItems: ['days'],
			preview: false
		});
		expect(GET).toHaveBeenCalledWith('/api/recaps/{year}', { params: { path: { year: 2026 } } });
	});

	test('tells a missing review from a failure', async () => {
		for (const [status, kind] of [
			[404, 'missing'],
			[400, 'missing'],
			[500, 'failed']
		]) {
			GET.mockResolvedValueOnce({ data: undefined, response: { status } });
			expect(await recapService.get(2026)).toEqual({ kind });
		}
		GET.mockRejectedValueOnce(new TypeError('offline'));
		expect(await recapService.get(2026)).toEqual({ kind: 'failed' });
	});

	test('saves the share choice and never throws', async () => {
		PATCH.mockResolvedValueOnce({});
		await recapService.saveShareItems(2026, ['days', 'meals']);
		expect(PATCH).toHaveBeenCalledWith('/api/recaps/{year}', {
			params: { path: { year: 2026 } },
			body: { shareItems: ['days', 'meals'] }
		});
		PATCH.mockRejectedValueOnce(new TypeError('offline'));
		await expect(recapService.saveShareItems(2026, [])).resolves.toBeUndefined();
	});
});
