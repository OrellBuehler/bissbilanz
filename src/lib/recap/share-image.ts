const asFile = (image: Blob, name: string) => new File([image], name, { type: 'image/png' });

export const canShareImages = (): boolean => {
	if (typeof navigator === 'undefined' || !navigator.canShare) return false;
	return navigator.canShare({ files: [asFile(new Blob(), 'card.png')] });
};

export async function shareImage(image: Blob, name: string): Promise<void> {
	const file = asFile(image, name);
	if (canShareImages()) {
		await navigator.share({ files: [file] });
		return;
	}
	const url = URL.createObjectURL(file);
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
