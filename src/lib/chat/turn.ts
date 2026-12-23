import { noticeForMessage, type ChatNotice } from './notices';
import { ChatPartType, ChatStatus, type ChatMessage, type ChatMessagePart } from './types';

export type ChatStepState = 'running' | 'done' | 'failed';

/** One tool call of an answer; `summary` is the error message of a failed one, `tool` the tool's name. */
export type ChatStep = {
	label: string;
	state: ChatStepState;
	summary: string | null;
	tool: string | null;
};

/**
 * Consecutive steps that read the same (label, failed or not, error message), shown as one line
 * with how often they ran; a running one joins the finished ones before it and the line runs.
 */
export type ChatStepLine = { step: ChatStep; count: number };

export type ChatStepsItem = {
	kind: 'steps';
	key: string;
	steps: ChatStep[];
	/** The steps at the end of an answer the run is still working on: the row goes on running between two calls. */
	working: boolean;
	state: ChatStepState;
	/** Failed steps that no later successful call of the same tool made good. */
	failed: number;
	/** The step the collapsed row names. */
	headline: ChatStep;
	/** The error of the last step that failed for good and said why. */
	failure: string | null;
	lines: ChatStepLine[];
};

/** What an answer shows, top to bottom; a `key` stays the same while the answer streams in and after a reload. */
export type ChatTurnItem =
	| { kind: 'text'; key: string; text: string }
	| ChatStepsItem
	| { kind: 'action'; key: string; part: ChatMessagePart }
	| { kind: 'image'; key: string; url: string }
	| { kind: 'notice'; key: 'notice'; notice: ChatNotice };

function stepsItem(steps: ChatStep[], key: string, working: boolean): ChatStepsItem {
	const unrecovered = steps.filter(
		(step, index) =>
			step.state === 'failed' &&
			!steps.slice(index + 1).some((later) => later.state === 'done' && later.tool === step.tool)
	);
	const running = [...steps].reverse().find((step) => step.state === 'running');
	const state: ChatStepState =
		working || running ? 'running' : unrecovered.length > 0 ? 'failed' : 'done';
	const last = steps[steps.length - 1];
	const headline = running ?? (working ? last : (unrecovered[unrecovered.length - 1] ?? last));
	const failure = [...unrecovered].reverse().find((step) => step.summary !== null)?.summary ?? null;
	const lines: ChatStepLine[] = [];
	for (const step of steps) {
		const previous = lines[lines.length - 1];
		if (previous && reads(previous.step, step)) {
			lines[lines.length - 1] = {
				step: {
					...previous.step,
					state: step.state === 'running' ? step.state : previous.step.state
				},
				count: previous.count + 1
			};
		} else {
			lines.push({ step, count: 1 });
		}
	}
	return {
		kind: 'steps',
		key,
		steps,
		working,
		state,
		failed: unrecovered.length,
		headline,
		failure,
		lines
	};
}

const reads = (a: ChatStep, b: ChatStep): boolean =>
	a.label === b.label &&
	(a.state === 'failed') === (b.state === 'failed') &&
	a.summary === b.summary;

/** A call the run stopped during can still read "running" in a finished message: it did not finish. */
function stepOf(part: ChatMessagePart, inProgress: boolean): ChatStep {
	const state: ChatStepState =
		part.status === ChatStatus.toolRunning
			? inProgress
				? 'running'
				: 'failed'
			: part.status === ChatStatus.toolError
				? 'failed'
				: 'done';
	const summary =
		state === 'failed' && part.summary && part.summary.trim() !== '' ? part.summary : null;
	return {
		label: part.label ?? part.name ?? '',
		state,
		summary,
		tool: part.name ?? part.label ?? null
	};
}

/**
 * An assistant message as the chat lays it out: every run of consecutive tool parts becomes one
 * steps item, text, confirmation and image parts stay where they are, and parts that show
 * nothing (blank text, gaps, unknown types) neither show nor split a group. It reads only the
 * parts, so a streamed answer and the same answer reloaded group the same way; a group's key is
 * the first part after the item before it, so a part the stream missed (a gap where the stored
 * answer has a tool) keeps the key. `working` is whether the answer's run is working right now
 * (not waiting for a confirmation): the steps at the end of an answer still in progress then run
 * between two calls too (tests/fixtures/shared/chat-steps.json, shared with Kotlin and Swift).
 */
export function chatTurn(message: ChatMessage, working = false): ChatTurnItem[] {
	const inProgress = message.status === ChatStatus.inProgress;
	const items: ChatTurnItem[] = [];
	const open: { steps: ChatStep[] | null; start: number } = { steps: null, start: 0 };

	const add = (item: ChatTurnItem, index: number) => {
		if (open.steps) items.push(stepsItem(open.steps, `steps-${open.start}`, false));
		open.steps = null;
		items.push(item);
		open.start = index + 1;
	};

	message.parts.forEach((part, index) => {
		switch (part.type) {
			case ChatPartType.tool:
				(open.steps ??= []).push(stepOf(part, inProgress));
				break;
			case ChatPartType.text:
				if (part.text && part.text.trim() !== '') {
					add({ kind: 'text', key: `text-${index}`, text: part.text }, index);
				}
				break;
			case ChatPartType.action:
				add({ kind: 'action', key: `action-${index}`, part }, index);
				break;
			case ChatPartType.image:
				if (part.url) add({ kind: 'image', key: `image-${index}`, url: part.url }, index);
				break;
		}
	});
	if (open.steps) items.push(stepsItem(open.steps, `steps-${open.start}`, inProgress && working));
	const ended = noticeForMessage(message.status, message.reason);
	if (ended) items.push({ kind: 'notice', key: 'notice', notice: ended });
	return items;
}
