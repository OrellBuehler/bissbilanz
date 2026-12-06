import 'zod-openapi';
import { z } from 'zod';

export const widgetInstallationPathSchema = z.object({ installationId: z.string().uuid() });

export const widgetInstallationUpsertSchema = z
	.object({
		/** WidgetKit push token as hex; null or absent while the device has none. */
		pushToken: z
			.string()
			.regex(/^[0-9a-fA-F]+$/, 'Expected a hex token')
			.min(32)
			.max(400)
			.nullable()
			.optional(),
		/** APNs environment the token belongs to: sandbox for development builds. */
		environment: z.enum(['sandbox', 'production']),
		/** The app's bundle id; pushes go to tokens of the configured app only. */
		bundleId: z
			.string()
			.regex(/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/)
			.max(200)
			.optional()
	})
	.meta({ id: 'WidgetInstallationUpsert' });

export const widgetSummaryQuerySchema = z.object({
	date: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.optional()
});
