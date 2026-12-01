#!/usr/bin/env node
import sharp from 'sharp';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const BRAND = join(ROOT, 'brand');

const INK = '#0E1116';
const DARK_INK = '#F2F4F6';
const ANDROID_BACKGROUND = '#FFFFFF';

const brandSvg = (name) => readFileSync(join(BRAND, name), 'utf8');
const lastPathData = (svg) => [...svg.matchAll(/ d="([^"]+)"/g)].at(-1)[1];
const MARK = lastPathData(brandSvg('mark.svg'));

const num = (v) => Number(v.toFixed(3));

function markSvg(size, { ink, x, width }) {
	const y = num((size - width * 0.76) / 2);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><title>Bissbilanz</title><path fill="${ink}" transform="translate(${x} ${y}) scale(${num(width / 100)})" d="${MARK}"/></svg>\n`;
}

function ensureDir(dir) {
	mkdirSync(dir, { recursive: true });
}

function relative(path) {
	return path.replace(ROOT + '/', '');
}

function write(path, contents) {
	ensureDir(dirname(path));
	writeFileSync(path, contents);
	console.log(`  ${relative(path)}`);
}

function writeJson(path, value) {
	write(path, JSON.stringify(value, null, '\t') + '\n');
}

function render(svg, size) {
	const viewBoxWidth = Number(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+)/.exec(svg)[1]);
	return sharp(Buffer.from(svg), { density: (72 * size) / viewBoxWidth }).resize(size, size);
}

async function writePng(svg, size, path, { opaque = false } = {}) {
	ensureDir(dirname(path));
	let pipeline = render(svg, size);
	// iOS icons must be fully opaque (no alpha channel).
	if (opaque) pipeline = pipeline.flatten({ background: '#FFFFFF' });
	await pipeline.png({ compressionLevel: 9 }).toFile(path);
	console.log(`  ${relative(path)}`);
}

async function writeIco(svg, sizes, path) {
	const pngBuffers = await Promise.all(sizes.map((size) => render(svg, size).png().toBuffer()));
	write(path, createIco(pngBuffers, sizes));
}

function createIco(pngBuffers, sizes) {
	const headerSize = 6;
	const dirEntrySize = 16;
	const numImages = pngBuffers.length;
	let dataOffset = headerSize + dirEntrySize * numImages;

	const header = Buffer.alloc(headerSize);
	header.writeUInt16LE(0, 0);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(numImages, 4);

	const dirEntries = [];
	const imageDataParts = [];

	for (let i = 0; i < numImages; i++) {
		const png = pngBuffers[i];
		const size = sizes[i] >= 256 ? 0 : sizes[i];
		const entry = Buffer.alloc(dirEntrySize);
		entry.writeUInt8(size, 0);
		entry.writeUInt8(size, 1);
		entry.writeUInt8(0, 2);
		entry.writeUInt8(0, 3);
		entry.writeUInt16LE(1, 4);
		entry.writeUInt16LE(32, 6);
		entry.writeUInt32LE(png.length, 8);
		entry.writeUInt32LE(dataOffset, 12);
		dirEntries.push(entry);
		imageDataParts.push(png);
		dataOffset += png.length;
	}

	return Buffer.concat([header, ...dirEntries, ...imageDataParts]);
}

async function generateWeb() {
	console.log('\nWeb / PWA icons:');
	const staticDir = join(ROOT, 'static');
	const favicon = brandSvg('favicon.svg');
	const iconLight = brandSvg('icon-light.svg');

	copyFileSync(join(BRAND, 'favicon.svg'), join(staticDir, 'favicon.svg'));
	console.log('  static/favicon.svg');
	write(join(staticDir, 'icon.svg'), markSvg(64, { ink: INK, x: 4, width: 56 }));
	await writeIco(favicon, [16, 32, 48], join(staticDir, 'favicon.ico'));
	await writePng(iconLight, 192, join(staticDir, 'icon-192.png'), { opaque: true });
	await writePng(iconLight, 512, join(staticDir, 'icon-512.png'), { opaque: true });
	await writePng(brandSvg('maskable.svg'), 512, join(staticDir, 'icon-maskable-512.png'), {
		opaque: true
	});
	await writePng(iconLight, 180, join(staticDir, 'apple-touch-icon.png'), { opaque: true });
	await writePng(iconLight, 180, join(staticDir, 'apple-touch-icon-precomposed.png'), {
		opaque: true
	});
	await writePng(markSvg(96, { ink: INK, x: 8, width: 80 }), 96, join(staticDir, 'badge-96.png'));
}

function vectorDrawable(pathData, color) {
	return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="${color}"
        android:pathData="${pathData}" />
</vector>
`;
}

function legacyLauncherSvg(foreground, shape) {
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="14 14 80 80"><defs><clipPath id="shape">${shape}</clipPath></defs><g clip-path="url(#shape)"><path fill="${ANDROID_BACKGROUND}" d="M0 0H108V108H0Z"/><path fill="${INK}" d="${foreground}"/></g></svg>`;
}

async function generateAndroidLauncher(label, resDir) {
	console.log(`\n${label} launcher icons:`);
	const foreground = lastPathData(brandSvg('adaptive-foreground.svg'));
	const monochrome = lastPathData(brandSvg('adaptive-monochrome.svg'));

	write(
		join(resDir, 'drawable/ic_launcher_foreground.xml'),
		vectorDrawable(foreground, '#FF' + INK.slice(1))
	);
	write(
		join(resDir, 'drawable/ic_launcher_monochrome.xml'),
		vectorDrawable(monochrome, '#FF000000')
	);

	const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`;
	write(join(resDir, 'mipmap-anydpi-v26/ic_launcher.xml'), adaptiveXml);
	write(join(resDir, 'mipmap-anydpi-v26/ic_launcher_round.xml'), adaptiveXml);
	write(
		join(resDir, 'values/ic_launcher_background.xml'),
		`<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${ANDROID_BACKGROUND}</color>
</resources>
`
	);

	const square = legacyLauncherSvg(
		foreground,
		'<rect x="18" y="18" width="72" height="72" rx="14"/>'
	);
	const round = legacyLauncherSvg(foreground, '<circle cx="54" cy="54" r="36"/>');
	const densities = [
		{ name: 'mipmap-mdpi', size: 48 },
		{ name: 'mipmap-hdpi', size: 72 },
		{ name: 'mipmap-xhdpi', size: 96 },
		{ name: 'mipmap-xxhdpi', size: 144 },
		{ name: 'mipmap-xxxhdpi', size: 192 }
	];
	for (const { name, size } of densities) {
		await writePng(square, size, join(resDir, name, 'ic_launcher.png'));
		await writePng(round, size, join(resDir, name, 'ic_launcher_round.png'));
		rmSync(join(resDir, name, 'ic_launcher_foreground.png'), { force: true });
	}
}

const catalogInfo = { info: { author: 'xcode', version: 1 } };

async function generateIos() {
	console.log('\niOS icons:');
	const catalog = join(ROOT, 'mobile/iosApp/Bissbilanz/Assets.xcassets');
	const assetDir = join(catalog, 'AppIcon.appiconset');
	const appearances = [
		{ suffix: '', svg: brandSvg('icon-light.svg') },
		{ suffix: '-dark', svg: brandSvg('icon-dark.svg'), value: 'dark' },
		{ suffix: '-tinted', svg: brandSvg('icon-tinted.svg'), value: 'tinted' }
	];

	const sizes = [
		{ size: 20, scales: [2, 3] },
		{ size: 29, scales: [2, 3] },
		{ size: 38, scales: [2, 3] },
		{ size: 40, scales: [2, 3] },
		{ size: 60, scales: [2, 3] },
		{ size: 64, scales: [2, 3] },
		{ size: 68, scales: [2] },
		{ size: 76, scales: [2] },
		{ size: 83.5, scales: [2] },
		{ size: 1024, scales: [1] }
	];

	const images = [];
	for (const { size, scales } of sizes) {
		for (const scale of scales) {
			for (const { suffix, svg, value } of appearances) {
				const filename = `icon-${size}x${size}@${scale}x${suffix}.png`;
				await writePng(svg, Math.round(size * scale), join(assetDir, filename), { opaque: true });
				const image = { filename, idiom: 'universal', platform: 'ios', size: `${size}x${size}` };
				if (size !== 1024) image.scale = `${scale}x`;
				if (value) image.appearances = [{ appearance: 'luminosity', value }];
				images.push(image);
			}
		}
	}

	writeJson(join(catalog, 'Contents.json'), catalogInfo);
	writeJson(join(assetDir, 'Contents.json'), { images, ...catalogInfo });

	const logoDir = join(catalog, 'AppLogo.imageset');
	const logo = (ink) => markSvg(1024, { ink, x: 192, width: 640 });
	await writePng(logo(INK), 1024, join(logoDir, 'app-logo.png'));
	await writePng(logo(DARK_INK), 1024, join(logoDir, 'app-logo-dark.png'));
	writeJson(join(logoDir, 'Contents.json'), {
		images: [
			{ filename: 'app-logo.png', idiom: 'universal' },
			{
				appearances: [{ appearance: 'luminosity', value: 'dark' }],
				filename: 'app-logo-dark.png',
				idiom: 'universal'
			}
		],
		...catalogInfo
	});
}

async function generateWatch() {
	console.log('\nwatchOS icons:');
	const catalog = join(ROOT, 'mobile/iosApp/BissbilanzWatch/Assets.xcassets');
	const assetDir = join(catalog, 'AppIcon.appiconset');

	// watchOS uses the single-size 1024×1024 app icon (Xcode 14+); actool
	// derives every on-device size from it. Full-bleed and opaque like iOS —
	// watchOS applies its own circular mask and rejects alpha.
	const filename = 'icon-1024.png';
	await writePng(brandSvg('icon-light.svg'), 1024, join(assetDir, filename), { opaque: true });

	writeJson(join(catalog, 'Contents.json'), catalogInfo);
	writeJson(join(assetDir, 'Contents.json'), {
		images: [{ filename, idiom: 'universal', platform: 'watchos', size: '1024x1024' }],
		...catalogInfo
	});
}

async function main() {
	console.log('Generating icons from brand/');

	await generateWeb();
	await generateAndroidLauncher('Android', join(ROOT, 'mobile/androidApp/src/androidMain/res'));
	await generateAndroidLauncher('Wear OS', join(ROOT, 'mobile/wearApp/src/main/res'));
	await generateIos();
	await generateWatch();

	console.log('\nDone! All icons generated.');
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
