import { json } from '@sveltejs/kit';
import { config } from '$lib/server/env';
import { getLocalUsername } from '$lib/server/local-auth/accounts';
import { confirmationMethods, isFresh } from '$lib/server/local-auth/confirmation';
import { listPasskeys, passkeysAvailable } from '$lib/server/local-auth/passkeys';
import { securityRoute } from '$lib/server/local-auth/route';
import { isSecondFactorEnabled, recoveryCodesLeft } from '$lib/server/local-auth/second-factor';
import { passkeySummary } from '$lib/server/local-auth/summary';
import type { RequestHandler } from './$types';

/** How the signed-in account signs in, for the settings page. */
export const GET: RequestHandler = securityRoute(async (_event, user, session) => {
	const [username, methods, passkeys, secondFactor, codesLeft] = await Promise.all([
		getLocalUsername(user.id),
		confirmationMethods(user.id),
		listPasskeys(user.id),
		isSecondFactorEnabled(user.id),
		recoveryCodesLeft(user.id)
	]);
	return json({
		localAccounts: config.localAccounts.enabled,
		username,
		passkeysAvailable: passkeysAvailable(),
		passkeys: passkeys.map(passkeySummary),
		secondFactor: { enabled: secondFactor, recoveryCodesLeft: codesLeft },
		confirmation: { required: methods.length > 0 && !isFresh(session), methods }
	});
});
