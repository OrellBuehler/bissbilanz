<script lang="ts">
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import ScanBarcode from '@lucide/svelte/icons/scan-barcode';
	import Bot from '@lucide/svelte/icons/bot';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import CookingPot from '@lucide/svelte/icons/cooking-pot';
	import Pill from '@lucide/svelte/icons/pill';
	import Scale from '@lucide/svelte/icons/scale';
	import Moon from '@lucide/svelte/icons/moon';
	import Timer from '@lucide/svelte/icons/timer';
	import ChartLine from '@lucide/svelte/icons/chart-line';
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import Watch from '@lucide/svelte/icons/watch';
	import HeartPulse from '@lucide/svelte/icons/heart-pulse';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Globe from '@lucide/svelte/icons/globe';
	import Apple from '@lucide/svelte/icons/apple';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
	import Dumbbell from '@lucide/svelte/icons/dumbbell';
	import Flame from '@lucide/svelte/icons/flame';
	import GlassWater from '@lucide/svelte/icons/glass-water';
	import Share2 from '@lucide/svelte/icons/share-2';
	import Bell from '@lucide/svelte/icons/bell';
	import CopyCheck from '@lucide/svelte/icons/copy-check';
	import Scissors from '@lucide/svelte/icons/scissors';
	import { Button } from '$lib/components/ui/button/index.js';
	import Seo from '$lib/components/Seo.svelte';
	import PublicShell from '$lib/components/public/PublicShell.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import StripeBuyButton from '$lib/components/StripeBuyButton.svelte';
	import { getLocale } from '$lib/paraglide/runtime';
	import {
		absoluteUrl,
		APP_STORE_URL,
		GITHUB_URL,
		OG_IMAGE,
		PLAY_STORE_URL,
		PLAY_TESTER_GROUP_URL,
		PLAY_TESTING_URL,
		SITE_URL
	} from '$lib/seo';
	import * as m from '$lib/paraglide/messages';

	const appStoreUrl = APP_STORE_URL;
	const heroImage = (screen: string) => `/landing/${screen}-${getLocale()}.webp`;

	const features = [
		{
			icon: ChartColumn,
			title: m.landing_feature_macros_title,
			desc: m.landing_feature_macros_desc
		},
		{
			icon: ScanBarcode,
			title: m.landing_feature_barcode_title,
			desc: m.landing_feature_barcode_desc
		},
		{
			icon: Scissors,
			title: m.landing_feature_cutout_title,
			desc: m.landing_feature_cutout_desc,
			platform: m.landing_platform_mobile
		},
		{ icon: Bot, title: m.landing_feature_ai_title, desc: m.landing_feature_ai_desc },
		{
			icon: CookingPot,
			title: m.landing_feature_recipes_title,
			desc: m.landing_feature_recipes_desc
		},
		{
			icon: ChefHat,
			title: m.landing_feature_suggestions_title,
			desc: m.landing_feature_suggestions_desc
		},
		{
			icon: Share2,
			title: m.landing_feature_sharing_title,
			desc: m.landing_feature_sharing_desc
		},
		{
			icon: CopyCheck,
			title: m.landing_feature_database_title,
			desc: m.landing_feature_database_desc
		},
		{
			icon: Pill,
			title: m.landing_feature_supplements_title,
			desc: m.landing_feature_supplements_desc
		},
		{
			icon: Bell,
			title: m.landing_feature_reminders_title,
			desc: m.landing_feature_reminders_desc
		},
		{ icon: Scale, title: m.landing_feature_weight_title, desc: m.landing_feature_weight_desc },
		{
			icon: Dumbbell,
			title: m.landing_feature_workouts_title,
			desc: m.landing_feature_workouts_desc
		},
		{
			icon: Flame,
			title: m.landing_feature_activity_title,
			desc: m.landing_feature_activity_desc
		},
		{ icon: GlassWater, title: m.landing_feature_day_title, desc: m.landing_feature_day_desc },
		{ icon: Moon, title: m.landing_feature_sleep_title, desc: m.landing_feature_sleep_desc },
		{ icon: Timer, title: m.landing_feature_fasting_title, desc: m.landing_feature_fasting_desc },
		{
			icon: ChartLine,
			title: m.landing_feature_insights_title,
			desc: m.landing_feature_insights_desc
		},
		{
			icon: CloudOff,
			title: m.landing_feature_offline_title,
			desc: m.landing_feature_offline_desc
		},
		{
			icon: Watch,
			title: m.landing_feature_watch_title,
			desc: m.landing_feature_watch_desc,
			platform: m.landing_platform_mobile
		},
		{
			icon: HeartPulse,
			title: m.landing_feature_health_title,
			desc: m.landing_feature_health_desc,
			platform: m.landing_platform_mobile
		},
		{ icon: Smartphone, title: m.landing_feature_pwa_title, desc: m.landing_feature_pwa_desc },
		{
			icon: ShieldCheck,
			title: m.landing_feature_privacy_title,
			desc: m.landing_feature_privacy_desc
		}
	];

	// The three screens shown under the hero, left to right.
	const screens = [
		{ screen: 'dashboard', alt: m.landing_hero_image_dashboard },
		{ screen: 'insights-dark', alt: m.landing_hero_image_insights },
		{ screen: 'weight', alt: m.landing_hero_image_weight }
	];

	const apps = [
		{
			id: 'web',
			icon: Globe,
			title: m.landing_apps_web_title,
			desc: m.landing_apps_web_desc,
			cta: m.landing_apps_web_cta,
			href: '/login',
			external: false
		},
		{
			id: 'ios',
			icon: Apple,
			title: m.landing_apps_ios_title,
			desc: m.landing_apps_ios_desc,
			cta: m.landing_apps_ios_cta,
			href: appStoreUrl,
			external: true
		},
		{
			id: 'android',
			icon: Smartphone,
			title: m.landing_apps_android_title,
			desc: m.landing_apps_android_desc,
			steps: m.landing_apps_android_steps,
			first: { cta: m.landing_apps_android_group_cta, href: PLAY_TESTER_GROUP_URL },
			cta: m.landing_apps_android_cta,
			href: PLAY_TESTING_URL,
			external: true
		}
	];

	const structuredData = $derived({
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'WebSite',
				'@id': `${SITE_URL}/#website`,
				url: SITE_URL,
				name: 'Bissbilanz',
				alternateName: 'Bissbilanz — ' + m.app_tagline(),
				description: m.landing_subheading(),
				inLanguage: getLocale(),
				publisher: { '@id': `${SITE_URL}/#person` }
			},
			{
				'@type': 'Person',
				'@id': `${SITE_URL}/#person`,
				name: 'Orell Bühler',
				url: 'https://orellbuehler.ch',
				sameAs: ['https://github.com/OrellBuehler']
			},
			{
				'@type': 'SoftwareApplication',
				'@id': `${SITE_URL}/#app`,
				name: 'Bissbilanz',
				applicationCategory: 'HealthApplication',
				applicationSubCategory: 'Nutrition & Calorie Tracker',
				operatingSystem: 'Web, Android, iOS, watchOS',
				url: absoluteUrl('/', getLocale()),
				description: m.landing_subheading(),
				image: OG_IMAGE,
				screenshot: ['dashboard', 'insights-dark', 'weight'].map(
					(screen) => `${SITE_URL}${heroImage(screen)}`
				),
				inLanguage: ['en', 'de'],
				isAccessibleForFree: true,
				offers: { '@type': 'Offer', price: '0', priceCurrency: 'CHF' },
				author: { '@id': `${SITE_URL}/#person` },
				publisher: { '@id': `${SITE_URL}/#person` },
				softwareHelp: `${SITE_URL}/support`,
				privacyPolicy: `${SITE_URL}/privacy`,
				featureList: features.map((feature) => feature.title()),
				sameAs: [GITHUB_URL, APP_STORE_URL, PLAY_STORE_URL]
			}
		]
	});
</script>

<Seo
	title={m.seo_home_title()}
	description={m.landing_subheading()}
	path="/"
	jsonLd={structuredData}
/>

{#snippet appButtons()}
	<Button variant="outline" size="lg" href={appStoreUrl} target="_blank" rel="noopener">
		<Apple />
		{m.landing_cta_app_store()}
	</Button>
	<Button variant="outline" size="lg" href="#android">
		<Smartphone />
		{m.landing_cta_beta_android()}
	</Button>
{/snippet}

<PublicShell sticky donateHref="#support">
	{#snippet nav()}
		<Button variant="ghost" href="#features" class="hidden sm:inline-flex">
			{m.landing_cta_secondary()}
		</Button>
		<Button href="/login" size="sm">{m.auth_login()}</Button>
	{/snippet}

	<!-- Hero: a large calm title, the calls to action, then the app in plain frames. -->
	<section class="pt-16 pb-6 sm:pt-24">
		<div class="mx-auto flex max-w-5xl flex-col gap-14 px-6">
			<div class="flex max-w-3xl flex-col gap-6">
				<p class="type-eyebrow text-ink-secondary">{m.landing_badge()}</p>
				<h1
					class="text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.045em] text-balance text-ink sm:text-[4.25rem]"
				>
					{m.landing_headline_1()}<br />
					<span class="text-ink-secondary">{m.landing_headline_2()}</span>
				</h1>
				<p class="max-w-xl text-[1.125rem] leading-relaxed text-ink-secondary">
					<NumText text={m.landing_subheading()} />
				</p>
				<div class="flex flex-col gap-2.5 pt-2 sm:flex-row sm:flex-wrap">
					<Button size="lg" href="/login">
						{m.landing_cta_primary()}
						<ArrowRight />
					</Button>
					{@render appButtons()}
				</div>
				<p class="type-label text-ink-secondary">{m.landing_hero_platforms()}</p>
			</div>

			<ul class="grid grid-cols-3 gap-3 sm:gap-6">
				{#each screens as { screen, alt }, i (screen)}
					<li class="rounded-xl border border-hairline p-2 sm:p-6">
						<img
							src={heroImage(screen)}
							alt={alt()}
							width="652"
							height="1358"
							decoding="async"
							fetchpriority={i === 0 ? 'high' : undefined}
							loading={i === 0 ? undefined : 'lazy'}
							class="mx-auto h-auto w-full max-w-[17rem]"
						/>
					</li>
				{/each}
			</ul>
		</div>
	</section>

	<!-- Features as a ledger: three columns of hairline-ruled entries. -->
	<section id="features" class="scroll-mt-20 py-20" aria-labelledby="features-title">
		<div class="mx-auto flex max-w-5xl flex-col gap-10 px-6">
			<h2
				id="features-title"
				class="max-w-2xl text-[1.75rem] leading-tight font-semibold tracking-[-0.03em] text-balance text-ink sm:text-[2.25rem]"
			>
				{m.landing_features_title()}
			</h2>
			<ul class="grid border-t-[1.5px] border-rule sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-3">
				{#each features as feature (feature.title)}
					{@const Icon = feature.icon}
					<li class="flex gap-3.5 border-b border-hairline py-5">
						<Icon class="mt-0.5 size-5 shrink-0 text-ink-secondary" strokeWidth={1.8} />
						<div class="flex min-w-0 flex-col gap-1">
							<h3 class="type-body font-semibold text-ink">{feature.title()}</h3>
							<p class="type-body-dense text-ink-secondary">
								<NumText text={feature.desc()} />
							</p>
							{#if feature.platform}
								<p class="type-eyebrow pt-1 text-ink-secondary">{feature.platform()}</p>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		</div>
	</section>

	<!-- Apps: one column per platform, each with its way in. -->
	<section id="apps" class="py-20" aria-labelledby="apps-title">
		<div class="mx-auto flex max-w-5xl flex-col gap-10 px-6">
			<div class="flex max-w-2xl flex-col gap-3">
				<h2
					id="apps-title"
					class="text-[1.75rem] leading-tight font-semibold tracking-[-0.03em] text-ink sm:text-[2.25rem]"
				>
					{m.landing_apps_title()}
				</h2>
				<p class="text-[1.0625rem] leading-relaxed text-ink-secondary">
					{m.landing_apps_subtitle()}
				</p>
			</div>
			<ul class="grid gap-x-10 border-t-[1.5px] border-rule sm:grid-cols-3">
				{#each apps as app (app.title)}
					{@const Icon = app.icon}
					<li id={app.id} class="flex scroll-mt-20 flex-col gap-3 border-b border-hairline py-6">
						<Icon class="size-5 text-ink" strokeWidth={1.8} />
						<h3 class="type-body font-semibold text-ink">{app.title()}</h3>
						<div class="type-body-dense flex flex-1 flex-col gap-3 text-ink-secondary">
							<p>{app.desc()}</p>
							{#if app.steps}
								<p>{app.steps()}</p>
							{/if}
						</div>
						{#if app.first}
							<Button
								variant="outline"
								class="mt-2 w-full sm:w-auto sm:self-start"
								href={app.first.href}
								target="_blank"
								rel="noopener"
							>
								{app.first.cta()}
							</Button>
						{/if}
						<Button
							variant="outline"
							class={app.first
								? 'w-full sm:w-auto sm:self-start'
								: 'mt-2 w-full sm:w-auto sm:self-start'}
							href={app.href}
							target={app.external ? '_blank' : undefined}
							rel={app.external ? 'noopener' : undefined}
						>
							{app.cta()}
						</Button>
					</li>
				{/each}
			</ul>
		</div>
	</section>

	<!-- Closing call to action. -->
	<section class="pt-6 pb-20" aria-labelledby="cta-title">
		<div class="mx-auto max-w-5xl px-6">
			<div class="flex flex-col gap-6 border-t-[1.5px] border-rule pt-12">
				<h2
					id="cta-title"
					class="text-[2rem] leading-tight font-semibold tracking-[-0.035em] text-ink sm:text-[2.75rem]"
				>
					{m.landing_cta_headline()}
				</h2>
				<p class="max-w-xl text-[1.0625rem] leading-relaxed text-ink-secondary">
					{m.landing_cta_subtext()}
				</p>
				<div class="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
					<Button size="lg" href="/login">
						{m.landing_cta_primary()}
						<ArrowRight />
					</Button>
					{@render appButtons()}
				</div>
			</div>
		</div>
	</section>

	<!-- Donations. -->
	<section id="support" class="scroll-mt-20 pb-24" aria-labelledby="support-title">
		<div class="mx-auto max-w-5xl px-6">
			<div class="flex flex-col gap-4 border-t border-hairline pt-12">
				<h2 id="support-title" class="text-[1.375rem] font-semibold tracking-[-0.02em] text-ink">
					{m.landing_support_headline()}
				</h2>
				<p class="max-w-2xl text-base leading-relaxed text-ink-secondary">
					{m.landing_support_text()}
				</p>
				<div class="pt-2">
					<StripeBuyButton />
				</div>
			</div>
		</div>
	</section>
</PublicShell>
