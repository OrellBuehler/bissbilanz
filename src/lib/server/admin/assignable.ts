import { eq } from 'drizzle-orm';
import { ApiError } from '../errors';
import { aiModels } from '../schema';
import { providerOf } from '../claude/providers';
import type { AdminTx } from './audit';

/**
 * Refuses an OpenRouter model that is not in the catalog or not enabled. The rows stay locked
 * until commit, so none can be disabled or deleted meanwhile.
 */
export async function assertAssignable(tx: AdminTx, ids: string[]): Promise<void> {
	for (const id of [...ids].sort()) {
		if (providerOf(id) !== 'openrouter') continue;
		const [row] = await tx
			.select({ enabled: aiModels.enabled })
			.from(aiModels)
			.where(eq(aiModels.id, id))
			.for('share');
		if (!row?.enabled) throw new ApiError(400, 'Unknown model');
	}
}
