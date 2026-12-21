export const FOLLOW_THRESHOLD_PX = 120;

/** Whether the reader is at the end of the transcript (or near enough that new text should keep it there). */
export const isNearBottom = (
	scrollHeight: number,
	scrollTop: number,
	clientHeight: number,
	threshold: number = FOLLOW_THRESHOLD_PX
): boolean => scrollHeight - (scrollTop + clientHeight) <= threshold;
