import { randomUUID } from 'crypto';
import { and, eq, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import { getDB } from '$lib/server/db';
import { widgetInstallations } from '$lib/server/schema';
import {
	createAccessToken,
	revokeTokenFamilyById,
	REFRESH_FAMILY_LIFETIME_MS,
	SCOPE_WIDGETS_READ
} from '$lib/server/oauth';
import { MOBILE_CLIENT_ID } from '$lib/server/mobile-auth';
import type { ApnsEnvironment } from './apns';

export type WidgetInstallationInput = {
	pushToken?: string | null;
	environment: ApnsEnvironment;
	bundleId?: string;
};

export type WidgetPushTarget = {
	id: string;
	pushToken: string;
	environment: ApnsEnvironment;
	originFamilyId: string | null;
	lastPushedAt: Date | null;
};

/** An installation the app has not refreshed for this long is gone (deleted app, lost phone). */
export const WIDGET_INSTALLATION_RETENTION_MS = 60 * 24 * 60 * 60 * 1000;

const byInstallation = (userId: string, installationId: string) =>
	and(
		eq(widgetInstallations.userId, userId),
		eq(widgetInstallations.installationId, installationId)
	);

/**
 * Registers or refreshes an installation. A device token names one app on one
 * device, so any other row holding it (an earlier sign-in, a reinstall) is
 * removed together with the widget access it was given.
 */
export async function saveWidgetInstallation(
	userId: string,
	installationId: string,
	input: WidgetInstallationInput,
	originFamilyId: string | null
) {
	const pushToken = input.pushToken?.toLowerCase() ?? null;
	const values = {
		pushToken,
		environment: input.environment,
		bundleId: input.bundleId ?? null,
		originFamilyId,
		updatedAt: new Date()
	};
	return getDB().transaction(async (tx) => {
		if (pushToken) {
			const replaced = await tx
				.delete(widgetInstallations)
				.where(
					and(
						eq(widgetInstallations.pushToken, pushToken),
						or(
							ne(widgetInstallations.userId, userId),
							ne(widgetInstallations.installationId, installationId)
						)
					)
				)
				.returning({ accessFamilyId: widgetInstallations.accessFamilyId });
			for (const row of replaced) {
				if (row.accessFamilyId) await revokeTokenFamilyById(row.accessFamilyId, tx);
			}
		}
		const [row] = await tx
			.insert(widgetInstallations)
			.values({ userId, installationId, ...values })
			.onConflictDoUpdate({
				target: [widgetInstallations.userId, widgetInstallations.installationId],
				set: values
			})
			.returning();
		return row;
	});
}

/** Removes an installation and revokes the widget extension's tokens. */
export async function deleteWidgetInstallation(
	userId: string,
	installationId: string
): Promise<boolean> {
	return getDB().transaction(async (tx) => {
		const rows = await tx
			.delete(widgetInstallations)
			.where(byInstallation(userId, installationId))
			.returning({ accessFamilyId: widgetInstallations.accessFamilyId });
		for (const row of rows) {
			if (row.accessFamilyId) await revokeTokenFamilyById(row.accessFamilyId, tx);
		}
		return rows.length > 0;
	});
}

/**
 * Mints the widget extension's own token pair: scope widgets:read only, in a
 * family of its own so its refreshes never touch the app's tokens. The
 * installation's previous widget family is revoked.
 */
export async function mintWidgetAccess(
	userId: string,
	installationId: string,
	originFamilyId: string | null
) {
	return getDB().transaction(async (tx) => {
		await tx
			.insert(widgetInstallations)
			.values({ userId, installationId, originFamilyId })
			.onConflictDoNothing();
		const [row] = await tx
			.select({
				id: widgetInstallations.id,
				accessFamilyId: widgetInstallations.accessFamilyId
			})
			.from(widgetInstallations)
			.where(byInstallation(userId, installationId))
			.for('update');
		if (row.accessFamilyId) await revokeTokenFamilyById(row.accessFamilyId, tx);

		const familyId = randomUUID();
		const tokens = await createAccessToken(userId, MOBILE_CLIENT_ID, tx, {
			scopes: [SCOPE_WIDGETS_READ],
			family: { familyId, familyExpiresAt: new Date(Date.now() + REFRESH_FAMILY_LIFETIME_MS) }
		});
		await tx
			.update(widgetInstallations)
			.set({ accessFamilyId: familyId, updatedAt: new Date() })
			.where(eq(widgetInstallations.id, row.id));
		return tokens;
	});
}

export async function listWidgetPushTargets(
	userId: string,
	bundleId: string
): Promise<WidgetPushTarget[]> {
	const rows = await getDB()
		.select({
			id: widgetInstallations.id,
			pushToken: widgetInstallations.pushToken,
			environment: widgetInstallations.environment,
			originFamilyId: widgetInstallations.originFamilyId,
			lastPushedAt: widgetInstallations.lastPushedAt
		})
		.from(widgetInstallations)
		.where(
			and(
				eq(widgetInstallations.userId, userId),
				isNotNull(widgetInstallations.pushToken),
				or(isNull(widgetInstallations.bundleId), eq(widgetInstallations.bundleId, bundleId))
			)
		);
	return rows.flatMap(({ pushToken, environment, ...row }) =>
		pushToken && (environment === 'sandbox' || environment === 'production')
			? [{ ...row, pushToken, environment }]
			: []
	);
}

export async function markWidgetPushed(id: string, at: Date): Promise<void> {
	await getDB()
		.update(widgetInstallations)
		.set({ lastPushedAt: at })
		.where(eq(widgetInstallations.id, id));
}

/** Forgets a device token APNs no longer accepts; the app registers a new one. */
export async function dropWidgetPushToken(id: string, pushToken: string): Promise<void> {
	await getDB()
		.update(widgetInstallations)
		.set({ pushToken: null })
		.where(and(eq(widgetInstallations.id, id), eq(widgetInstallations.pushToken, pushToken)));
}

export async function cleanupStaleWidgetInstallations(now = new Date()): Promise<void> {
	await getDB().transaction(async (tx) => {
		const rows = await tx
			.delete(widgetInstallations)
			.where(
				lt(
					widgetInstallations.updatedAt,
					new Date(now.getTime() - WIDGET_INSTALLATION_RETENTION_MS)
				)
			)
			.returning({ accessFamilyId: widgetInstallations.accessFamilyId });
		for (const row of rows) {
			if (row.accessFamilyId) await revokeTokenFamilyById(row.accessFamilyId, tx);
		}
	});
}
