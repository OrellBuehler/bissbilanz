import type { FoodPackagePreview } from './plan';

const JSON_ROWS = 500;

function* jsonArray(rows: unknown[]): Generator<string> {
	yield '[';
	for (let offset = 0; offset < rows.length; offset += JSON_ROWS) {
		const part = JSON.stringify(rows.slice(offset, offset + JSON_ROWS)).slice(1, -1);
		yield offset === 0 ? part : `,${part}`;
	}
	yield ']';
}

function* previewJson({ conflicts, ...rest }: FoodPackagePreview): Generator<string> {
	yield `${JSON.stringify(rest).slice(0, -1)},"conflicts":{"foods":`;
	yield* jsonArray(conflicts.foods);
	yield ',"recipes":';
	yield* jsonArray(conflicts.recipes);
	yield '}}';
}

/** The preview as JSON, made piece by piece: thousands of conflicts are megabytes of text. */
export function previewStream(
	preview: FoodPackagePreview
): ReadableStream<Uint8Array<ArrayBuffer>> {
	const pieces = previewJson(preview);
	const encoder = new TextEncoder();
	return new ReadableStream<Uint8Array<ArrayBuffer>>(
		{
			pull(controller) {
				const { done, value } = pieces.next();
				if (done) controller.close();
				else controller.enqueue(encoder.encode(value));
			}
		},
		{ highWaterMark: 0 }
	);
}
