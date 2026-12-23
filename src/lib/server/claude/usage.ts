import { and, eq, getTableName, gte, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { claudeUsage } from '../schema';
import type { AdminDbOrTx } from '../admin/audit';
import { claudeConfig } from './config';
import { OPENROUTER_MODEL_PREFIX, modelProviderValues, type ModelProvider } from './model-ids';

// Drizzle drops the table prefix of columns in single-table selects, which would
// silently break correlated subqueries; these fragments always qualify explicitly,
// so they need claude_usage unaliased in the FROM clause.
const usageCol = (name: string) => sql.raw(`"claude_usage"."${name}"`);
const qualified = (col: AnyPgColumn) => sql.raw(`"${getTableName(col.table)}"."${col.name}"`);

// UTC calendar month, computed by Postgres; a call belongs to the month of its created_at.
export const MONTH_START_SQL = sql`(date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')`;

// Open reservations count at their estimate, everything else at its settled cost.
export const SPENT_USD_SQL = sql`coalesce(sum(CASE WHEN ${usageCol('status')} = 'reserved' THEN ${usageCol('reserved_usd')} ELSE ${usageCol('cost_usd')} END), 0)`;

export function monthSpendUsdSql(userIdCol: AnyPgColumn) {
	return sql<number>`(SELECT ${SPENT_USD_SQL} FROM ${claudeUsage} WHERE ${usageCol('user_id')} = ${qualified(userIdCol)} AND ${usageCol('created_at')} >= ${MONTH_START_SQL})`.mapWith(
		Number
	);
}

export function monthCallsSql(userIdCol: AnyPgColumn) {
	return sql<number>`(SELECT count(*) FROM ${claudeUsage} WHERE ${usageCol('user_id')} = ${qualified(userIdCol)} AND ${usageCol('created_at')} >= ${MONTH_START_SQL})`.mapWith(
		Number
	);
}

export async function getMonthSpend(
	db: AdminDbOrTx,
	{ userId }: { userId?: string } = {}
): Promise<{ spendUsd: number; calls: number }> {
	const [row] = await db
		.select({
			spendUsd: sql<number>`${SPENT_USD_SQL}`.mapWith(Number),
			calls: sql<number>`count(*)`.mapWith(Number)
		})
		.from(claudeUsage)
		.where(
			and(
				gte(claudeUsage.createdAt, MONTH_START_SQL),
				userId ? eq(claudeUsage.userId, userId) : undefined
			)
		);
	return { spendUsd: row?.spendUsd ?? 0, calls: row?.calls ?? 0 };
}

const PROVIDER_SQL = sql<ModelProvider>`CASE WHEN starts_with(${usageCol('model')}, ${sql.raw(`'${OPENROUTER_MODEL_PREFIX}'`)}) THEN 'openrouter' ELSE 'anthropic' END`;

export type ProviderSpend = { provider: ModelProvider; spendUsd: number; calls: number };

/** The month's spend of every provider that was called, in the order of modelProviderValues. */
export async function getMonthSpendByProvider(db: AdminDbOrTx): Promise<ProviderSpend[]> {
	const rows = await db
		.select({
			provider: PROVIDER_SQL,
			spendUsd: sql<number>`${SPENT_USD_SQL}`.mapWith(Number),
			calls: sql<number>`count(*)`.mapWith(Number)
		})
		.from(claudeUsage)
		.where(gte(claudeUsage.createdAt, MONTH_START_SQL))
		.groupBy(PROVIDER_SQL);
	return modelProviderValues.flatMap((provider) => rows.filter((row) => row.provider === provider));
}

export function effectiveUserBudgetUsd(
	access: { monthlyBudgetUsd: number | null } | null | undefined
): number {
	return access?.monthlyBudgetUsd ?? claudeConfig().defaultUserBudgetUsd;
}
