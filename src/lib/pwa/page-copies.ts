import { browser, version } from '$app/env';
import { snapshots } from '$lib/db/snapshots';
import { today } from '$lib/utils/dates';
import { dataPaths } from './offline-pages';

const MARK = 'page-copies';
const AFTER_START_MS = 5_000;

/**
 * Once a day, asks for what the server calculates for Insights, History and the like. The
 * service worker keeps the answers, so those pages open without the server also for somebody
 * who has not looked at them lately.
 */
export async function refreshPageCopies(): Promise<void> {
	if (!browser || !navigator.onLine || !navigator.serviceWorker?.controller) return;
	const mark = `${version} ${today()}`;
	if ((await snapshots.read(MARK)) === mark) return;
	for (const path of dataPaths()) {
		const answered = await fetch(path).then(
			(response) => response.ok,
			() => false
		);
		if (!answered) return;
	}
	await snapshots.write(MARK, mark);
}

/** Well after the start, when the page in front of the user has what it needs. */
export const schedulePageCopies = () => setTimeout(() => void refreshPageCopies(), AFTER_START_MS);
