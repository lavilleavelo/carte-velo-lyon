<script lang="ts">
	import MapIcon from '@lucide/svelte/icons/map';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { browser } from '$app/environment';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { useSearchParams, validateSearchParams } from 'runed/kit';
	import MobileDrawer from '$lib/components/MobileDrawer.svelte';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import PublicSpaceBars from '$lib/components/public-space/PublicSpaceBars.svelte';
	import PublicSpaceFilters from '$lib/components/public-space/PublicSpaceFilters.svelte';
	import PublicSpaceMap from '$lib/components/public-space/PublicSpaceMap.svelte';
	import PublicSpaceMethod from '$lib/components/public-space/PublicSpaceMethod.svelte';
	import PublicSpaceSettings from '$lib/components/public-space/PublicSpaceSettings.svelte';
	import PublicSpaceStackedBar from '$lib/components/public-space/PublicSpaceStackedBar.svelte';
	import PublicSpaceSummary from '$lib/components/public-space/PublicSpaceSummary.svelte';
	import PublicSpaceWhatIf from '$lib/components/public-space/PublicSpaceWhatIf.svelte';
	import PublicSpaceZoneSelect from '$lib/components/public-space/PublicSpaceZoneSelect.svelte';
	import PublicSpaceZoneBreakdown from '$lib/components/public-space/PublicSpaceZoneBreakdown.svelte';
	import {
		formatPublicSpacePct,
		PUBLIC_SPACE_METRIC_SEGMENTS,
		publicSpaceGroupPct,
		publicSpaceSegmentKeys,
		publicSpaceVisibleKeys,
	} from '$lib/components/public-space/segmentKeys';
	import { LYON_ARRONDISSEMENT_INSEE } from '$lib/config/lyon';
	import {
		PUBLIC_SPACE_CAR_LABEL,
		PUBLIC_SPACE_DEFAULT_OPTIONS,
		publicSpaceShares,
		ZONE30_BIKE_SHARE,
		type PublicSpaceDenominator,
		type PublicSpaceOptions,
		type PublicSpaceSegment,
		type PublicSpaceZone,
	} from '$lib/utils/publicSpace';
	import {
		PUBLIC_SPACE_DEFAULT_OPACITY,
		publicSpaceParamsSchema,
	} from '$lib/utils/publicSpaceParams';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const params = useSearchParams(publicSpaceParamsSchema, { pushHistory: false, noScroll: true });
	if (!browser) params.update(validateSearchParams(page.url, publicSpaceParamsSchema).data);

	function headlineFigures(zone: PublicSpaceZone, denominator: PublicSpaceDenominator) {
		const shares = publicSpaceShares(zone, { ...PUBLIC_SPACE_DEFAULT_OPTIONS, denominator });
		const pct = (...keys: PublicSpaceSegment[]) =>
			Math.round(
				shares.segments
					.filter((segment) => keys.includes(segment.key))
					.reduce((sum, segment) => sum + segment.pct, 0),
			);
		return {
			car: pct('circulee', 'stationnement', 'parkingHorsVoirie'),
			parking: pct('stationnement', 'parkingHorsVoirie'),
			pieton: pct('pieton'),
			velo: pct('velo', 'veloPartage'),
			bus: pct('bus'),
		};
	}
	const street = $derived(headlineFigures(data.metropole, 'voirie'));
	const roadway = $derived(headlineFigures(data.metropole, 'chaussee'));
	const lyonStreet = $derived(headlineFigures(data.lyon, 'voirie'));
	const lyonRoadway = $derived(headlineFigures(data.lyon, 'chaussee'));

	const isDesktop = new MediaQuery('(min-width: 1024px)');

	const allZones = $derived([data.lyon, ...data.arrondissements, ...data.communes, data.metropole]);
	const selectedZone = $derived(allZones.find((zone) => zone.id === params.zone) ?? null);

	let opacity = $state(untrack(() => params.opacity));
	let filtersDrawerOpen = $state(false);
	let focus: { bbox: [number, number, number, number]; key: number } | null = $state(
		untrack(() => {
			const bbox = selectedZone?.bbox ?? data.metropole.bbox;
			return bbox ? { bbox, key: 0 } : null;
		}),
	);
	let focusKey = 0;
	let mapColumnEl: HTMLElement | undefined = $state();

	const options: PublicSpaceOptions = $derived({
		denominator: params.denominator,
		shareZone30: params.shareZone30,
		includeOffStreet: params.offStreet,
		hidden: params.hidden,
	});
	const segmentKeys = $derived(publicSpaceSegmentKeys(options));
	const visibleKeys = $derived(publicSpaceVisibleKeys(segmentKeys, params.hidden));
	const sharesById = $derived(
		new Map(allZones.map((zone) => [zone.id, publicSpaceShares(zone, options)])),
	);
	const panelZone = $derived(selectedZone ?? data.metropole);
	const panelShares = $derived(
		sharesById.get(panelZone.id) ?? publicSpaceShares(panelZone, options),
	);
	const panelCarPct = $derived(
		publicSpaceGroupPct(panelShares, PUBLIC_SPACE_METRIC_SEGMENTS.car, visibleKeys),
	);
	const zoneInsees = $derived.by(() => {
		if (panelZone.id === data.metropole.id) return null;
		return panelZone.id === data.lyon.id
			? LYON_ARRONDISSEMENT_INSEE.map(Number)
			: [Number(panelZone.id)];
	});
	const clipInsees = $derived(params.clip ? zoneInsees : null);
	const clipLabel = $derived(panelZone.id === data.metropole.id ? null : panelZone.name);
	const carShareByInsee = $derived.by(() => {
		const carKeys = PUBLIC_SPACE_METRIC_SEGMENTS.car;
		if (!carKeys.some((key) => visibleKeys.includes(key))) return null;
		const entries: [number, number][] = [];
		for (const zone of [...data.arrondissements, ...data.communes]) {
			const shares = sharesById.get(zone.id);
			const pct = shares ? publicSpaceGroupPct(shares, carKeys, visibleKeys) : null;
			if (pct !== null) entries.push([Number(zone.id), pct]);
		}
		return Object.fromEntries(entries) as Record<number, number>;
	});

	let scrollAfterNavigation: HTMLElement | number | null = null;

	afterNavigate(() => {
		const target = scrollAfterNavigation;
		scrollAfterNavigation = null;
		if (typeof target === 'number') window.scrollTo(0, target);
		else target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	});

	function selectZone(zone: PublicSpaceZone) {
		const changed =
			zone.id !== params.zone || params.zoom !== 0 || params.lat !== 0 || params.lng !== 0;
		if (changed) params.update({ zone: zone.id, zoom: 0, lat: 0, lng: 0 });
		if (zone.bbox) {
			focusKey += 1;
			focus = { bbox: zone.bbox, key: focusKey };
		}

		if (isDesktop.current || params.fullscreen || !mapColumnEl) return;
		const top = mapColumnEl.getBoundingClientRect().top;
		if (top >= 0 && top <= window.innerHeight / 2) return;
		if (changed) scrollAfterNavigation = mapColumnEl;
		else mapColumnEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function selectZoneById(id: string) {
		const zone = allZones.find((z) => z.id === id);
		if (zone) selectZone(zone);
	}

	function clearZone() {
		params.update({ zone: '', zoom: 0, lat: 0, lng: 0 });
		if (data.metropole.bbox) {
			focusKey += 1;
			focus = { bbox: data.metropole.bbox, key: focusKey };
		}
	}

	function scrollToMap(event: MouseEvent) {
		if (!fullscreenEl) return;
		event.preventDefault();
		fullscreenEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
		fullscreenEl.focus({ preventScroll: true });
	}

	function resetFilters() {
		opacity = PUBLIC_SPACE_DEFAULT_OPACITY;
		params.update({ hidden: [], opacity: PUBLIC_SPACE_DEFAULT_OPACITY });
	}

	let scrollYBeforeFullscreen = 0;

	$effect.pre(() => {
		if (params.fullscreen) scrollYBeforeFullscreen = window.scrollY;
	});

	let fullscreenEl: HTMLElement | undefined = $state();

	$effect(() => {
		if (!params.fullscreen) return;
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		fullscreenEl?.focus({ preventScroll: true });
		const onKeyDown = (e: KeyboardEvent) => {
			const inField = e.target instanceof Element && e.target.closest('input, select, textarea');
			if (e.key !== 'Escape' || inField) return;
			params.fullscreen = false;
		};
		window.addEventListener('keydown', onKeyDown);
		return () => {
			document.body.style.overflow = previousOverflow;
			window.removeEventListener('keydown', onKeyDown);
			filtersDrawerOpen = false;
			scrollAfterNavigation = scrollYBeforeFullscreen;
		};
	});
</script>

{#snippet panelHeader()}
	<div class="flex items-center justify-between">
		<h2 class="flex items-center gap-2 text-lg font-bold text-brand-navy">
			<SlidersHorizontal size={18} aria-hidden="true" />
			Filtres
		</h2>
		<button
			type="button"
			onclick={resetFilters}
			class="rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
			title="Réinitialiser les filtres"
			aria-label="Réinitialiser les filtres"
		>
			<RotateCcw size={18} aria-hidden="true" />
		</button>
	</div>
{/snippet}

{#snippet zoneSelect(variant: 'field' | 'title')}
	<PublicSpaceZoneSelect
		lyon={data.lyon}
		arrondissements={data.arrondissements}
		communes={data.communes}
		metropole={data.metropole}
		value={panelZone}
		{variant}
		onChange={selectZone}
	/>
{/snippet}

{#snippet summaryTitle()}
	{@render zoneSelect('title')}
{/snippet}

{#snippet panelBody()}
	<div class="space-y-4">
		<section class="space-y-2">
			<h3 class="text-xs font-semibold tracking-wide text-gray-500 uppercase">Territoire</h3>
			{@render zoneSelect('field')}
			<div class="space-y-1.5 pt-1">
				<p class="flex items-baseline justify-between gap-2 text-xs">
					<span class="font-medium text-gray-600">{PUBLIC_SPACE_CAR_LABEL}</span>
					<span class="text-sm font-bold text-brand-navy tabular-nums">
						{panelCarPct === null ? '—' : formatPublicSpacePct(panelCarPct)}
					</span>
				</p>
				<PublicSpaceStackedBar shares={panelShares} />
			</div>
			<label
				class="flex min-h-8 items-center gap-2 text-xs font-medium {clipLabel
					? 'cursor-pointer text-gray-700'
					: 'text-gray-400'}"
			>
				<Checkbox
					checked={params.clip && clipLabel !== null}
					disabled={clipLabel === null}
					onCheckedChange={(checked) => (params.clip = checked === true)}
					class="border-gray-300"
				/>
				Limiter la carte à ce territoire
			</label>
			<div class="text-xs text-gray-800">
				<PublicSpaceZoneBreakdown zone={panelZone} shares={panelShares} {segmentKeys} />
			</div>
		</section>

		<section class="space-y-1.5 border-t border-gray-100 pt-3">
			<h3 class="text-xs font-semibold tracking-wide text-gray-500 uppercase">Carte</h3>
			<PublicSpaceFilters {params} bind:opacity />
		</section>

		<section class="space-y-2 border-t border-gray-100 pt-3">
			<h3 class="text-xs font-semibold tracking-wide text-gray-500 uppercase">Options de calcul</h3>
			<PublicSpaceSettings {params} />
		</section>
	</div>
{/snippet}

<div class="space-y-6 py-4 md:py-6">
	<header class="space-y-4">
		<div class="flex flex-wrap items-center gap-2">
			<h1 class="text-2xl font-bold text-brand-navy md:text-3xl">
				Comment est partagé l'espace public dans la Métropole de Lyon&nbsp;?
			</h1>
			<span
				class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold tracking-wide text-amber-800 uppercase"
			>
				Prototype
			</span>
		</div>
		<div class="max-w-3xl space-y-3">
			<p class="text-lg leading-relaxed text-gray-800">
				La voiture occupe <strong class="text-brand-navy">{street.car}&nbsp;%</strong> de l'espace
				des rues et des parkings de surface de la Métropole de Lyon&nbsp;: {street.car -
					street.parking}&nbsp;% pour circuler et {street.parking}&nbsp;% pour stationner. Les
				piétons en ont {street.pieton}&nbsp;%, les vélos {street.velo}&nbsp;%, les bus et les trams {street.bus}&nbsp;%.
				Dans la ville de Lyon, la voiture occupe
				<strong class="text-brand-navy">{lyonStreet.car}&nbsp;%</strong>
				de cet espace et les piétons {lyonStreet.pieton}&nbsp;%.
			</p>
			<p class="leading-relaxed text-gray-700">
				Ces parts sont des surfaces au sol&nbsp;: les rues, mesurées d'une façade à l'autre,
				trottoirs compris, et les parkings de surface hors voirie. Dans les zones 30 sans piste ni
				bande cyclable, {Math.round(ZONE30_BIKE_SHARE * 100)}&nbsp;% de la chaussée est attribuée au
				vélo. Les options de calcul permettent de retirer les parkings et ce partage en zone 30.
			</p>
			<p class="border-l-4 border-amber-300 pl-3 leading-relaxed text-gray-700">
				On lit souvent que 75&nbsp;% de la voirie est dédiée à la voiture. En retirant les trottoirs
				du calcul, la voiture occupe <strong class="text-brand-navy">{roadway.car}&nbsp;%</strong>
				de l'espace dans la Métropole et
				<strong class="text-brand-navy">{lyonRoadway.car}&nbsp;%</strong> à Lyon.
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<PublicSpaceMethod lyon={data.lyon} metropole={data.metropole} bind:open={params.method} />
			<a
				href="#carte"
				onclick={scrollToMap}
				class="inline-flex items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-brand-navy hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
			>
				<MapIcon class="size-4" aria-hidden="true" />
				Explorer la carte
			</a>
		</div>
		<p class="text-xs text-gray-500">
			Sources&nbsp;: données ouvertes de la Métropole de Lyon (chaussées et trottoirs, arceaux vélo)
			et OpenStreetMap (aménagements cyclables, voies de tram, parkings hors voirie).
		</p>
	</header>

	<PublicSpaceSummary
		zone={panelZone}
		shares={panelShares}
		{segmentKeys}
		{options}
		{params}
		isDefaultZone={selectedZone === null || selectedZone.id === data.metropole.id}
		onClearZone={clearZone}
		title={summaryTitle}
	/>

	<PublicSpaceWhatIf zone={panelZone} bind:percent={params.convert} />

	<div class="mx-[calc(50%-50vw)] px-4 sm:px-6 lg:px-8">
		<div class="grid gap-4 lg:grid-cols-[420px_minmax(0,1fr)] lg:items-start">
			<div class="order-2 min-w-0 space-y-3 lg:order-1">
				<h2 class="text-lg font-bold text-brand-navy">Comparer les territoires</h2>
				<PublicSpaceBars
					lyon={data.lyon}
					arrondissements={data.arrondissements}
					communes={data.communes}
					metropole={data.metropole}
					{params}
					{sharesById}
					{segmentKeys}
					onSelect={selectZone}
				/>
			</div>
			<div
				id="carte"
				bind:this={fullscreenEl}
				class={params.fullscreen
					? 'fixed inset-0 z-50 flex bg-white outline-none'
					: 'order-1 flex h-[60svh] scroll-mt-20 overflow-hidden rounded-lg border border-gray-200 outline-none lg:sticky lg:top-20 lg:order-2 lg:h-[calc(100svh-7rem)] lg:min-h-[560px]'}
				role={params.fullscreen ? 'dialog' : 'region'}
				aria-modal={params.fullscreen ? 'true' : undefined}
				aria-label={params.fullscreen
					? 'Carte du partage de la rue en plein écran'
					: 'Carte du partage de la rue'}
				tabindex="-1"
			>
				<div bind:this={mapColumnEl} class="h-full min-w-0 flex-1 scroll-mt-20">
					<PublicSpaceMap
						{params}
						bind:opacity
						{focus}
						{clipInsees}
						{clipLabel}
						{zoneInsees}
						{carShareByInsee}
						onOpenFilters={() => (filtersDrawerOpen = true)}
						onSelectZone={selectZoneById}
					/>
				</div>
				{#if params.fullscreen && params.panel}
					<aside
						class="hidden h-full w-80 shrink-0 border-l border-gray-200 bg-white shadow-xl md:flex md:flex-col"
					>
						<div class="border-b border-gray-200 p-3">
							{@render panelHeader()}
						</div>
						<div class="flex-1 overflow-y-auto p-3">
							{@render panelBody()}
						</div>
					</aside>
				{/if}
				{#if params.fullscreen}
					<div class="md:hidden">
						<MobileDrawer
							bind:open={filtersDrawerOpen}
							snapPoints={[0.5, 0.9]}
							initialSnapPoint={0}
							header={panelHeader}
							closeButton
						>
							<div class="px-2 py-2">
								{@render panelBody()}
							</div>
						</MobileDrawer>
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>
