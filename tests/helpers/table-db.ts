type Write = {
	op: 'insert' | 'update' | 'delete' | 'execute';
	table: unknown;
	values?: any;
	where?: any;
};
type Query = Omit<Write, 'op' | 'table'> & { op: 'select' | Write['op']; table?: unknown };

/**
 * A Drizzle stand-in for code that asks several tables: a select finds the rows the test
 * put under its table (joined columns belong to the row of the first table), whatever the
 * conditions, and every write is recorded with its condition. An update matches one row unless its table is in
 * `unmatched`. What the conditions do is for the tests in `tests/integration-db`.
 */
export function createTableDB() {
	const rows = new Map<unknown, unknown[]>();
	const unmatched = new Set<unknown>();
	const failures = new Map<unknown, Error>();
	const writes: Write[] = [];

	const answer = async ({ op, table, values, where }: Query) => {
		if (op === 'select') return rows.get(table) ?? [];
		writes.push({ op, table, values, where });
		const failure = failures.get(table);
		if (failure) throw failure;
		if (op === 'insert') {
			return [values].flat().map((value) => ({ id: 'new-id', createdAt: new Date(), ...value }));
		}
		return unmatched.has(table) ? [] : (rows.get(table) ?? [values]);
	};

	const query = (state: Query): any =>
		new Proxy(
			{},
			{
				get(_, method) {
					if (method === 'then') {
						const result = answer(state);
						return result.then.bind(result);
					}
					return (argument: unknown) => {
						if (method === 'from') return query({ ...state, table: argument });
						if (method === 'values' || method === 'set') {
							return query({ ...state, values: argument });
						}
						if (method === 'where') return query({ ...state, where: argument });
						return query(state);
					};
				}
			}
		);

	const db: any = {
		select: () => query({ op: 'select' }),
		selectDistinct: () => query({ op: 'select' }),
		insert: (table: unknown) => query({ op: 'insert', table }),
		update: (table: unknown) => query({ op: 'update', table }),
		delete: (table: unknown) => query({ op: 'delete', table }),
		execute: (statement: unknown) => query({ op: 'execute', values: statement }),
		$with: () => ({ as: () => ({}) }),
		with: () => db,
		transaction: (run: (tx: unknown) => Promise<unknown>) => run(db)
	};

	return {
		db,
		rows,
		unmatched,
		failures,
		writes,
		reset() {
			rows.clear();
			unmatched.clear();
			failures.clear();
			writes.length = 0;
		}
	};
}
