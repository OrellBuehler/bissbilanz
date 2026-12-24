import type { Component } from 'svelte';
import type { Recap } from '$lib/recap/types';
import Clock from './slides/Clock.svelte';
import Cover from './slides/Cover.svelte';
import Days from './slides/Days.svelte';
import Energy from './slides/Energy.svelte';
import Fasting from './slides/Fasting.svelte';
import Feast from './slides/Feast.svelte';
import Foods from './slides/Foods.svelte';
import Macros from './slides/Macros.svelte';
import NewFoods from './slides/NewFoods.svelte';
import Sleep from './slides/Sleep.svelte';
import Statement from './slides/Statement.svelte';
import Supplements from './slides/Supplements.svelte';
import Type from './slides/Type.svelte';
import Water from './slides/Water.svelte';
import Weight from './slides/Weight.svelte';
import type { SlideProps } from './story';

export type Slide = {
	id: string;
	component: Component<SlideProps>;
	seconds: number;
	surface: string;
	when?: (recap: Recap) => boolean;
};

const INK = 'bg-recap-ink text-recap-paper';

const SLIDES: Slide[] = [
	{ id: 'cover', component: Cover, seconds: 6.5, surface: INK },
	{ id: 'days', component: Days, seconds: 8, surface: 'bg-recap-blue text-recap-paper' },
	{ id: 'energy', component: Energy, seconds: 8.5, surface: 'bg-recap-orange text-recap-ink' },
	{
		id: 'foods',
		component: Foods,
		seconds: 11,
		surface: 'bg-recap-yellow text-recap-ink',
		when: (recap) => recap.foods !== null
	},
	{ id: 'macros', component: Macros, seconds: 8, surface: 'bg-recap-paper text-recap-ink' },
	{
		id: 'clock',
		component: Clock,
		seconds: 9.5,
		surface: INK,
		when: (recap) => recap.clock !== null
	},
	{
		id: 'new',
		component: NewFoods,
		seconds: 8,
		surface: 'bg-recap-green text-recap-ink',
		when: (recap) => recap.newFoods !== null
	},
	{
		id: 'feast',
		component: Feast,
		seconds: 8.5,
		surface: 'bg-recap-red text-recap-paper',
		when: (recap) => recap.feast !== null
	},
	{
		id: 'water',
		component: Water,
		seconds: 8.5,
		surface: 'bg-recap-cyan text-recap-ink',
		when: (recap) => recap.water !== null
	},
	{
		id: 'fasting',
		component: Fasting,
		seconds: 8,
		surface: 'bg-recap-lime text-recap-ink',
		when: (recap) => recap.fasting !== null
	},
	{
		id: 'supplements',
		component: Supplements,
		seconds: 8.5,
		surface: 'bg-recap-pink text-recap-ink',
		when: (recap) => recap.supplements !== null
	},
	{
		id: 'sleep',
		component: Sleep,
		seconds: 8.5,
		surface: 'bg-recap-night text-recap-paper',
		when: (recap) => recap.sleep !== null
	},
	{
		id: 'weight',
		component: Weight,
		seconds: 8,
		surface: 'bg-recap-paper text-recap-ink',
		when: (recap) => recap.weight !== null
	},
	{ id: 'type', component: Type, seconds: 8.5, surface: 'bg-recap-sky text-recap-ink' },
	{ id: 'statement', component: Statement, seconds: 6, surface: INK }
];

export const slidesFor = (recap: Recap): Slide[] =>
	SLIDES.filter((slide) => slide.when?.(recap) ?? true);
