import { feature, macro, type Locale, type Slide } from './config';

type Ctx = {
	slide: Slide;
	locale: Locale;
	width: number;
	height: number;
	screenUrl: string;
	screenSize: { width: number; height: number };
	device: 'iphone' | 'android';
	fontsDir: string;
};

// The Ledger tokens (src/app.css): a plain ground, ink type, the accent blue.
// No gradients and no shadows, as in the apps.
const themes = {
	light: {
		bg: '#FFFFFF',
		ink: '#0E1116',
		muted: '#5B6470',
		accent: '#1D4ED8',
		chip: '#FFFFFF',
		chipInk: '#0E1116'
	},
	dark: {
		bg: '#0C0E11',
		ink: '#F2F4F6',
		muted: '#9BA4AF',
		accent: '#7CA8FF',
		chip: '#0C0E11',
		chipInk: '#F2F4F6'
	}
};

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const accentMarkup = (s: string) => escape(s).replace(/\*(.+?)\*/g, '<em>$1</em>');

function statusBar(fill: string) {
	return `<svg class="status" viewBox="0 0 402 54" preserveAspectRatio="xMidYMin meet">
	<rect width="402" height="54" fill="${fill}"/>
	<text x="72" y="36" text-anchor="middle" font-family="Geist Variable" font-weight="600" font-size="17" fill="#fff">9:41</text>
	<g fill="#fff">
		<rect x="296" y="29" width="3" height="5" rx="1"/>
		<rect x="301" y="26.5" width="3" height="7.5" rx="1"/>
		<rect x="306" y="24" width="3" height="10" rx="1"/>
		<rect x="311" y="21.5" width="3" height="12.5" rx="1"/>
	</g>
	<g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round">
		<path d="M321 26.5a11 11 0 0 1 15 0"/>
		<path d="M324.2 29.6a6.5 6.5 0 0 1 8.6 0"/>
	</g>
	<circle cx="328.5" cy="32.8" r="1.6" fill="#fff"/>
	<rect x="343" y="21.5" width="25" height="12.5" rx="4" fill="none" stroke="#fff" stroke-opacity="0.45" stroke-width="1"/>
	<rect x="345" y="23.5" width="21" height="8.5" rx="2.5" fill="#fff"/>
	<rect x="369.5" y="25.5" width="1.6" height="4.5" rx="0.8" fill="#fff" fill-opacity="0.45"/>
</svg>`;
}

function fontFaces(fontsDir: string) {
	return `@font-face { font-family: 'Geist Variable'; font-weight: 100 900; src: url('${fontsDir}/geist/files/geist-latin-wght-normal.woff2') format('woff2'); }
@font-face { font-family: 'Geist Variable'; font-weight: 100 900; src: url('${fontsDir}/geist/files/geist-latin-ext-wght-normal.woff2') format('woff2'); unicode-range: U+0100-024F; }
@font-face { font-family: 'Geist Mono Variable'; font-weight: 100 900; src: url('${fontsDir}/geist-mono/files/geist-mono-latin-wght-normal.woff2') format('woff2'); }`;
}

type PhoneBox = {
	left: number;
	top: number;
	width: number;
	screenUrl: string;
	screenSize: { width: number; height: number };
	android: boolean;
	rotate?: number;
	z?: number;
};

// A framed phone as one absolutely positioned element with inline styles, so
// several can share a canvas. Returns the markup and the frame's height.
function phoneBox(p: PhoneBox) {
	const w = p.width;
	const bezel = w * (p.android ? 0.024 : 0.03);
	const screenW = w - bezel * 2;
	const screenH = (screenW * p.screenSize.height) / p.screenSize.width;
	const h = screenH + bezel * 2;
	const outerR = w * (p.android ? 0.095 : 0.155);
	const pt = screenW / 402;
	const k = w / 1056;
	const button = (side: string, top: number, height: number) =>
		`<i style="position:absolute;${side}:${-6 * k}px;top:${top}px;width:${7 * k}px;height:${height}px;background:#2b2d31;border-radius:${4 * k}px"></i>`;
	const html = `<div class="pb" style="position:absolute;left:${p.left}px;top:${p.top}px;width:${w}px;height:${h}px;border-radius:${outerR}px;background:#1a1b1d;padding:${bezel}px;z-index:${p.z ?? 1};transform:rotate(${p.rotate ?? 0}deg);box-shadow:inset 0 0 0 ${2 * k}px #4a4d52, inset 0 0 0 ${7 * k}px #111214">
	${button('left', w * 0.42, w * 0.14)}${button('left', w * 0.61, w * 0.14)}${button('right', w * 0.5, w * 0.22)}
	<div style="position:relative;width:${screenW}px;height:${screenH}px;border-radius:${outerR - bezel}px;overflow:hidden;background:#000 url('${p.screenUrl}') top left / 100% auto no-repeat">${p.android ? '' : `<div style="position:absolute;left:50%;top:${11 * pt}px;width:${126 * pt}px;height:${37 * pt}px;margin-left:${-63 * pt}px;border-radius:${19 * pt}px;background:#000"></div>`}</div>
</div>`;
	return { html, height: h };
}

export type Screen = { url: string; size: { width: number; height: number } };

// The app's macro split bar: protein, carbs and fat by share of calories, 3
// apart, radius 2. The one place the macro colours appear.
function splitBar(width: number, height: number) {
	const shares = [
		[macro.protein, 0.3],
		[macro.carbs, 0.45],
		[macro.fat, 0.25]
	] as const;
	const gap = 3 * (height / 10);
	const usable = width - gap * (shares.length - 1);
	return `<div style="display:flex;gap:${gap}px;width:${width}px;height:${height}px">${shares
		.map(
			([c, share]) =>
				`<span style="width:${usable * share}px;background:${c};border-radius:${height / 5}px"></span>`
		)
		.join('')}</div>`;
}

type Banner = {
	width: number;
	height: number;
	title: string;
	tagline: string;
	note?: string;
	iconUrl: string;
	fontsDir: string;
	device: 'iphone' | 'android';
	screens: [Screen, Screen, Screen];
};

// Wide brand banner: wordmark on the left, three phones rising from the
// bottom edge on the right. Used for the Play feature graphic and the
// website's link preview.
export function renderBanner(b: Banner) {
	const { width: W, height: H } = b;
	const u = H / 500;
	const android = b.device === 'android';
	const pw = 172 * u;
	const cx = W - 262 * u;
	const side = 146 * u;
	const phones = [
		phoneBox({
			left: cx - side - pw / 2,
			top: 128 * u,
			width: pw,
			screenUrl: b.screens[1].url,
			screenSize: b.screens[1].size,
			android,
			rotate: -7,
			z: 1
		}),
		phoneBox({
			left: cx + side - pw / 2,
			top: 128 * u,
			width: pw,
			screenUrl: b.screens[2].url,
			screenSize: b.screens[2].size,
			android,
			rotate: 7,
			z: 1
		}),
		phoneBox({
			left: cx - (pw * 1.16) / 2,
			top: 56 * u,
			width: pw * 1.16,
			screenUrl: b.screens[0].url,
			screenSize: b.screens[0].size,
			android,
			z: 2
		})
	]
		.map((p) => p.html)
		.join('');
	return `<!doctype html>
<html><head><meta charset="utf-8"><style>
${fontFaces(b.fontsDir)}
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
body { background: ${themes.light.bg}; position: relative; -webkit-font-smoothing: antialiased; }
svg { position: absolute; inset: 0; }
.copy { position: absolute; left: ${64 * u}px; top: 0; bottom: 0; width: ${W - 560 * u}px; display: flex; flex-direction: column; justify-content: center; z-index: 3; }
.brand { display: flex; align-items: center; gap: ${22 * u}px; }
.brand img { width: ${64 * u}px; height: ${64 * u}px; }
h1 { font-family: 'Geist Variable'; font-weight: 600; font-size: ${52 * u}px; line-height: 1; letter-spacing: -0.03em; color: ${themes.light.ink}; }
h2 { margin-top: ${30 * u}px; font-family: 'Geist Variable'; font-weight: 600; font-size: ${35 * u}px; line-height: 1.16; letter-spacing: -0.02em; color: ${themes.light.ink}; text-wrap: balance; }
h2 em { font-style: normal; color: ${themes.light.accent}; }
p { margin-top: ${16 * u}px; font-family: 'Geist Variable'; font-weight: 400; font-size: ${17.5 * u}px; color: ${themes.light.muted}; white-space: nowrap; }
.split { margin-top: ${28 * u}px; }
</style></head>
<body>
<div class="copy"><div class="brand"><img src="${b.iconUrl}"><h1>${escape(b.title)}</h1></div><h2>${accentMarkup(b.tagline)}</h2>${b.note ? `<p>${escape(b.note)}</p>` : ''}<div class="split">${splitBar(240 * u, 10 * u)}</div></div>
${phones}
</body></html>`;
}

type Panorama = {
	width: number;
	height: number;
	locale: Locale;
	device: 'iphone' | 'android';
	fontsDir: string;
	slides: Slide[];
	front: Screen[];
	back: Screen[];
};

// The first three slides as one continuous canvas: stores show them side by
// side in search results, so phones peek across the seams and read as one
// strip. Cut into equal thirds after rendering.
export function renderPanorama(p: Panorama) {
	const { width: W, height: H, locale } = p;
	const android = p.device === 'android';
	const u = W / 1320;
	const t = themes.light;
	const frontW = 0.76 * W;
	const backW = 0.66 * W;
	const front = p.front
		.map(
			(s, i) =>
				phoneBox({
					left: i * W + (W - frontW) / 2,
					top: 0.262 * H,
					width: frontW,
					screenUrl: s.url,
					screenSize: s.size,
					android,
					z: 2
				}).html
		)
		.join('');
	const back = p.back
		.map(
			(s, i) =>
				phoneBox({
					left: (i + 1) * W - backW / 2,
					top: 0.345 * H,
					width: backW,
					screenUrl: s.url,
					screenSize: s.size,
					android,
					z: 1
				}).html
		)
		.join('');
	const text = p.slides
		.map(
			(s, i) =>
				`<div class="text" style="left:${i * W + 96 * u}px"><h1>${accentMarkup(s.headline[locale])}</h1>${s.subline ? `<p>${escape(s.subline[locale])}</p>` : ''}</div>`
		)
		.join('');
	return `<!doctype html>
<html><head><meta charset="utf-8"><style>
${fontFaces(p.fontsDir)}
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${W * 3}px; height: ${H}px; overflow: hidden; }
body { background: ${t.bg}; position: relative; -webkit-font-smoothing: antialiased; }
svg { position: absolute; inset: 0; }
.text { position: absolute; top: ${190 * u}px; width: ${W - 192 * u}px; z-index: 3; }
h1 { font-family: 'Geist Variable'; font-weight: 600; font-size: ${118 * u}px; line-height: 1.04; letter-spacing: -0.03em; color: ${t.ink}; text-wrap: balance; }
h1 em { font-style: normal; color: ${t.accent}; }
p { margin-top: ${36 * u}px; font-family: 'Geist Variable'; font-weight: 400; font-size: ${44 * u}px; line-height: 1.3; color: ${t.muted}; text-wrap: balance; }
</style></head>
<body>
${text}
${back}
${front}
</body></html>`;
}

// One framed phone on a transparent page, for the website.
export function renderPhone(screen: Screen, width: number, device: 'iphone' | 'android') {
	const pad = Math.ceil(width * 0.008);
	const box = phoneBox({
		left: pad,
		top: pad,
		width,
		screenUrl: screen.url,
		screenSize: screen.size,
		android: device === 'android'
	});
	return {
		width: Math.ceil(width + pad * 2),
		height: Math.ceil(box.height + pad * 2),
		html: `<!doctype html><html><head><meta charset="utf-8"><style>* { margin: 0; padding: 0; box-sizing: border-box; } html, body { background: transparent; }</style></head><body>${box.html}</body></html>`
	};
}

export function renderSlide(ctx: Ctx) {
	const { slide, locale, width: W, height: H, screenUrl, screenSize, device, fontsDir } = ctx;
	const android = device === 'android';
	const t = themes[slide.theme ?? 'light'];
	const textBottom = slide.textPosition === 'bottom';

	const phoneW = (slide.phone?.width ?? 0.8) * W;
	const bezel = phoneW * (android ? 0.024 : 0.03);
	const screenW = phoneW - bezel * 2;
	const screenH = (screenW * screenSize.height) / screenSize.width;
	const phoneH = screenH + bezel * 2;
	const outerR = phoneW * (android ? 0.095 : 0.155);
	const screenR = outerR - bezel;
	const phoneTop = (slide.phone?.top ?? (textBottom ? 0.05 : 0.255)) * H;
	const phoneLeft = slide.phone?.left !== undefined ? slide.phone.left * W : (W - phoneW) / 2;
	const pt = screenW / 402;

	const badges = (slide.badges ?? [])
		.map(
			(b) =>
				`<div class="badge" style="left:${b.x * W}px;top:${b.y * H}px"><span class="dot" style="background:${b.color}"></span>${escape(b.text[locale])}</div>`
		)
		.join('');

	let zoom = '';
	if (slide.zoom) {
		const z = slide.zoom;
		const zw = z.width * W;
		const scale = zw / z.crop.w;
		zoom = `<div class="zoom" style="left:${z.x * W}px;top:${z.y * H}px;width:${zw}px;height:${z.crop.h * scale}px;background-size:${screenSize.width * scale}px auto;background-position:${-z.crop.x * scale}px ${-z.crop.y * scale}px"></div>`;
	}

	const u = W / 1320;

	return `<!doctype html>
<html><head><meta charset="utf-8"><style>
${fontFaces(fontsDir)}
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
body { background: ${t.bg}; position: relative; -webkit-font-smoothing: antialiased; }
.text { position: absolute; left: ${96 * u}px; right: ${96 * u}px; ${textBottom ? `bottom: ${150 * u}px` : `top: ${190 * u}px`}; }
h1 { font-family: 'Geist Variable'; font-weight: 600; font-size: ${118 * u}px; line-height: 1.04; letter-spacing: -0.03em; color: ${t.ink}; text-wrap: balance; }
h1 em { font-style: normal; color: ${t.accent}; }
p { margin-top: ${36 * u}px; font-family: 'Geist Variable'; font-weight: 400; font-size: ${44 * u}px; line-height: 1.3; color: ${t.muted}; text-wrap: balance; }
.phone { position: absolute; left: ${phoneLeft}px; top: ${phoneTop}px; width: ${phoneW}px; height: ${phoneH}px; border-radius: ${outerR}px; background: #1a1b1d; padding: ${bezel}px;
	box-shadow: inset 0 0 0 ${2 * u}px #4a4d52, inset 0 0 0 ${7 * u}px #111214;
	transform: rotate(${slide.phone?.rotate ?? 0}deg); }
.phone::before, .phone::after { content: ''; position: absolute; width: ${7 * u}px; background: #2b2d31; border-radius: ${4 * u}px; }
.phone::before { left: ${-6 * u}px; top: ${phoneW * 0.42}px; height: ${phoneW * 0.14}px; box-shadow: 0 ${phoneW * 0.19}px 0 #2b2d31; }
.phone::after { right: ${-6 * u}px; top: ${phoneW * 0.5}px; height: ${phoneW * 0.22}px; }
.screen { position: relative; width: ${screenW}px; height: ${screenH}px; border-radius: ${screenR}px; overflow: hidden; background: #000 url('${screenUrl}') top left / 100% auto no-repeat; }
.status { position: absolute; left: 0; top: 0; width: ${screenW}px; height: ${54 * pt}px; }
.island { position: absolute; left: 50%; top: ${11 * pt}px; width: ${126 * pt}px; height: ${37 * pt}px; margin-left: ${-63 * pt}px; border-radius: ${19 * pt}px; background: #000; }
.badge { position: absolute; display: flex; align-items: center; gap: ${18 * u}px; padding: ${24 * u}px ${38 * u}px ${24 * u}px ${30 * u}px; border-radius: ${20 * u}px; background: ${t.chip}; color: ${t.chipInk}; border: ${4 * u}px solid ${t.ink};
	font-family: 'Geist Variable'; font-weight: 600; font-size: ${42 * u}px; white-space: nowrap; }
.dot { width: ${26 * u}px; height: ${10 * u}px; border-radius: ${3 * u}px; }
.zoom { position: absolute; border-radius: ${44 * u}px; background-color: #000; background-image: url('${screenUrl}'); background-repeat: no-repeat;
	box-shadow: 0 0 0 ${4 * u}px ${t.ink}; }
</style></head>
<body>
<div class="text"><h1>${accentMarkup(slide.headline[locale])}</h1>${slide.subline ? `<p>${escape(slide.subline[locale])}</p>` : ''}</div>
<div class="phone"><div class="screen">${slide.statusBar ? statusBar(slide.statusBar) : ''}${android ? '' : '<div class="island"></div>'}</div></div>
${zoom}
${badges}
</body></html>`;
}

type StoreAsset = {
	locale: Locale;
	fontsDir: string;
	iconUrl: string;
	screens: [Screen, Screen, Screen];
};

// Where the macro card's centre sits in a framed dashboard phone, as a
// fraction of the frame width from its top edge.
const cardCentre = 0.6;

const assetPage = (
	W: number,
	H: number,
	fontsDir: string,
	css: string,
	body: string
) => `<!doctype html>
<html><head><meta charset="utf-8"><style>
${fontFaces(fontsDir)}
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
body { background: ${themes.light.bg}; position: relative; -webkit-font-smoothing: antialiased; }
svg { position: absolute; inset: 0; }
${css}
</style></head><body>${body}</body></html>`;

// App Store product page header, 3840 x 1646 with a 1646 x 661 safe area in
// the centre. No text: the store sets the app name over it, and the daily
// summary card is the one idea. The centre phone is sized so that card fills
// the safe area; everything else may be cropped.
export function renderHeaderAsset(a: StoreAsset) {
	const W = 3840;
	const H = 1646;
	const centre = 1640;
	const side = 1180;
	const phones = [
		phoneBox({
			left: W / 2 - 1560 - side / 2,
			top: 150,
			width: side,
			screenUrl: a.screens[1].url,
			screenSize: a.screens[1].size,
			android: false,
			rotate: -5,
			z: 1
		}),
		phoneBox({
			left: W / 2 + 1560 - side / 2,
			top: 150,
			width: side,
			screenUrl: a.screens[2].url,
			screenSize: a.screens[2].size,
			android: false,
			rotate: 5,
			z: 1
		}),
		phoneBox({
			left: (W - centre) / 2,
			top: H / 2 - cardCentre * centre,
			width: centre,
			screenUrl: a.screens[0].url,
			screenSize: a.screens[0].size,
			android: false,
			z: 2
		})
	]
		.map((p) => p.html)
		.join('');
	return assetPage(W, H, a.fontsDir, '', phones);
}

// App Store search results asset, 3840 x 2560 with a 2168 x 1030 safe area
// at (836, 765): wordmark and one line on the left of it, the dashboard
// phone on the right, two more phones bleeding off the edges.
export function renderSearchAsset(a: StoreAsset) {
	const W = 3840;
	const H = 2560;
	const main = 1060;
	const side = 940;
	const phones = [
		phoneBox({
			left: 140 - side / 2,
			top: 960,
			width: side,
			screenUrl: a.screens[1].url,
			screenSize: a.screens[1].size,
			android: false,
			rotate: -6,
			z: 1
		}),
		phoneBox({
			left: 3560 - side / 2,
			top: 960,
			width: side,
			screenUrl: a.screens[2].url,
			screenSize: a.screens[2].size,
			android: false,
			rotate: 6,
			z: 1
		}),
		phoneBox({
			left: 2460 - main / 2,
			top: H / 2 - cardCentre * main,
			width: main,
			screenUrl: a.screens[0].url,
			screenSize: a.screens[0].size,
			android: false,
			z: 2
		})
	]
		.map((p) => p.html)
		.join('');
	const css = `.copy { position: absolute; left: 836px; top: 765px; width: 1040px; height: 1030px; display: flex; flex-direction: column; justify-content: center; z-index: 3; }
.brand { display: flex; align-items: center; gap: 52px; }
.brand img { width: 160px; height: 160px; }
h1 { font-family: 'Geist Variable'; font-weight: 600; font-size: 128px; line-height: 1; letter-spacing: -0.03em; color: ${themes.light.ink}; }
h2 { margin-top: 76px; font-family: 'Geist Variable'; font-weight: 600; font-size: 112px; line-height: 1.12; letter-spacing: -0.025em; color: ${themes.light.ink}; text-wrap: balance; }
h2 em { font-style: normal; color: ${themes.light.accent}; }
.split { margin-top: 70px; }`;
	return assetPage(
		W,
		H,
		a.fontsDir,
		css,
		`<div class="copy"><div class="brand"><img src="${a.iconUrl}"><h1>Bissbilanz</h1></div><h2>${accentMarkup(feature.tagline[a.locale])}</h2><div class="split">${splitBar(640, 26)}</div></div>
${phones}`
	);
}
