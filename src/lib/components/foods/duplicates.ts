import * as m from '$lib/paraglide/messages';

/** Why a group of foods was flagged as duplicates, in words. */
export const duplicateReasonLabel = (reason: string): string =>
	reason === 'barcode'
		? m.foods_duplicates_reason_barcode()
		: reason === 'name_brand'
			? m.foods_duplicates_reason_name_brand()
			: m.foods_duplicates_reason_similar();
