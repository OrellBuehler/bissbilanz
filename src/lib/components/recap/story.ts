import type { ShareItem } from '$lib/recap/share';
import type { Recap } from '$lib/recap/types';

export type Story = {
	open: boolean;
	motionOff: boolean;
	items: ShareItem[];
	weightShown: boolean;
	showWeight: () => void;
	next: () => void;
	restart: () => void;
	share: () => void;
};

export type SlideProps = { recap: Recap; t: number; story: Story };
