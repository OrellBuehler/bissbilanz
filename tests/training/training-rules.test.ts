import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	cardioMinutes,
	sessionEnergy,
	type CardioData,
	type CardioInput
} from '$lib/training/cardio';
import { effortFromInput, effortLabel } from '$lib/training/effort';
import type { Activity, TrainingRules } from '$lib/training/catalog';
import type { TrainingItem } from '$lib/training/types';
import { casesFor, diff, loadFixture, type FixtureCase } from '../shared-fixtures/helpers';

const dist = <T>(file: string): T =>
	JSON.parse(readFileSync(resolve(__dirname, '../../training-data/dist', file), 'utf-8'));

const data: CardioData = {
	activityById: new Map(dist<Activity[]>('activities.json').map((a) => [a.id, a])),
	rules: dist<TrainingRules>('rules.json')
};

const START = Date.parse('2026-03-02T17:00:00.000Z');

function session(input: FixtureCase['input']): CardioInput {
	const { minutes, items, ...doc } = input;
	return {
		startedAt: new Date(START).toISOString(),
		endedAt: minutes === null ? null : new Date(START + minutes * 60_000).toISOString(),
		doc: {
			...(doc as Omit<CardioInput['doc'], 'items'>),
			items: items.map((item: { sets: Record<string, any>[] }) => ({
				...item,
				sets: item.sets.map(({ status, intensity, seconds, meters }) => ({
					status,
					target: { intensity },
					actual: { seconds, meters }
				}))
			})) as TrainingItem[]
		}
	};
}

function run({ fn, input }: FixtureCase): unknown {
	switch (fn) {
		case 'cardioMinutes':
			return cardioMinutes(session(input), data);
		case 'sessionEnergy':
			return sessionEnergy(session(input), data);
		case 'effortFromInput':
			return effortFromInput(input.value, input.scale);
		case 'effortLabel':
			return effortLabel(input.effort, input.scale);
		default:
			throw new Error(`no web harness for fn ${fn}`);
	}
}

for (const file of ['training-cardio.json', 'training-effort.json']) {
	describe(`shared fixtures: ${file}`, () => {
		it.each(casesFor(loadFixture(file), 'web').map((c) => [`${c.fn}/${c.name}`, c] as const))(
			'%s',
			(_label, c) => expect(diff(run(c), c.expected, 1e-9)).toEqual([])
		);
	});
}
