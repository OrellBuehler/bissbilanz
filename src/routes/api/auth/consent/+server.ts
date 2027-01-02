import { json } from '@sveltejs/kit';
import { answerConsent, ConsentError, describeConsent } from '$lib/server/consent';
import { parseJsonBody } from '$lib/server/errors';
import { securityRoute } from '$lib/server/local-auth/route';
import { consentAnswerSchema, consentQuerySchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

const refused = (code: string, detail?: string) =>
	json({ error: code, ...(detail === undefined ? {} : { detail }) }, { status: 400 });

async function answering(run: () => Promise<Response>): Promise<Response> {
	try {
		return await run();
	} catch (err) {
		if (err instanceof ConsentError) return refused(err.code, err.detail);
		throw err;
	}
}

/** What the consent page shows about an authorization request of an MCP client. */
export const GET: RequestHandler = securityRoute((event) =>
	answering(async () => {
		const query = consentQuerySchema.safeParse(Object.fromEntries(event.url.searchParams));
		if (!query.success) return refused('missing_params');
		return json(await describeConsent(query.data));
	})
);

export const POST: RequestHandler = securityRoute((event, user) =>
	answering(async () => {
		const answer = consentAnswerSchema.safeParse(await parseJsonBody(event.request));
		if (!answer.success) return refused('missing_params');
		return json({ location: await answerConsent(user, answer.data, event.url) });
	})
);
