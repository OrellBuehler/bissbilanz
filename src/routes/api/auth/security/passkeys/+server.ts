import { json } from '@sveltejs/kit';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { addPasskey } from '$lib/server/local-auth/passkeys';
import { readBody, securityRoute } from '$lib/server/local-auth/route';
import { deviceName, passkeySummary } from '$lib/server/local-auth/summary';
import { addPasskeySchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = securityRoute(async ({ request }, user, session) => {
	await requireConfirmation(session);
	const { passkey } = await readBody(request, addPasskeySchema);
	const added = await addPasskey(
		user.id,
		passkey,
		deviceName(request.headers.get('user-agent') ?? '')
	);
	return json({ passkey: passkeySummary(added) }, { status: 201 });
});
