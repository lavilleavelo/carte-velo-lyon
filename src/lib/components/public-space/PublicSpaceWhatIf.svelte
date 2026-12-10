<script lang="ts">
	import { Slider } from '$lib/components/ui/slider';
	import {
		BIKE_PATH_TWO_WAY_WIDTH,
		BIKE_RACK_AREA,
		CAR_SPACE_AREA,
		type PublicSpaceZone,
		publicSpaceCountedKm,
	} from '$lib/utils/publicSpace';
	import {
		PUBLIC_SPACE_DEFAULT_CONVERT,
		PUBLIC_SPACE_MAX_CONVERT,
	} from '$lib/utils/publicSpaceParams';

	let {
		zone,
		percent = $bindable(PUBLIC_SPACE_DEFAULT_CONVERT),
	}: { zone: PublicSpaceZone; percent: number } = $props();

	interface Equivalent {
		id: string;
		value: string;
		unit: string;
		convention: string;
		comparison: string;
	}

	const titleId = $props.id();
	let sliderRef: HTMLElement | null = $state(null);

	const integer = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
	const decimal = new Intl.NumberFormat('fr-FR', {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	});

	const parking = $derived(Math.max(zone.m2.stationnement, 0));
	const maxArea = $derived((parking * PUBLIC_SPACE_MAX_CONVERT) / 100);
	const area = $derived((parking * percent) / 100);
	const spaces = $derived(area / CAR_SPACE_AREA);
	const countedKm = $derived(publicSpaceCountedKm(zone));
	const length = $derived(countedKm * 1000);

	const formatArea = (m2: number) =>
		maxArea >= 10_000 ? `${decimal.format(m2 / 10_000)} ha` : `${integer.format(m2)} m²`;

	const equivalents: Equivalent[] = $derived.by(() => {
		const pathM = area / BIKE_PATH_TWO_WAY_WIDTH;
		const pathInKm = maxArea / BIKE_PATH_TWO_WAY_WIDTH >= 1000;
		const sidewalkCm = length > 0 ? (area / (2 * length)) * 100 : 0;
		const pistes = zone.facts.pisteKm;
		const racks = zone.facts.bikeParkingPlaces;
		return [
			{
				id: 'piste',
				value: pathInKm ? decimal.format(pathM / 1000) : integer.format(pathM),
				unit: pathInKm ? 'km de piste cyclable' : 'm de piste cyclable',
				convention: `bidirectionnelle, ${integer.format(BIKE_PATH_TWO_WAY_WIDTH)} m de large`,
				comparison:
					pistes > 0
						? `Le territoire en compte ${decimal.format(pistes)} km aujourd’hui.`
						: 'Le territoire n’en compte aucune aujourd’hui.',
			},
			{
				id: 'arceaux',
				value: integer.format(area / BIKE_RACK_AREA),
				unit: 'places pour vélos',
				convention: `${integer.format(BIKE_RACK_AREA)} m² par vélo stationné`,
				comparison:
					racks > 0
						? `${integer.format(racks)} places d’arceaux existent aujourd’hui.`
						: 'Aucune place d’arceau recensée aujourd’hui.',
			},
			{
				id: 'arbres',
				value: integer.format(Math.floor(spaces)),
				unit: 'arbres d’alignement',
				convention: 'un arbre par place de voiture supprimée',
				comparison: 'Ordre de grandeur courant pour un arbre de rue et sa fosse.',
			},
			{
				id: 'trottoirs',
				value: sidewalkCm >= 10 ? integer.format(sidewalkCm) : decimal.format(sidewalkCm),
				unit: 'cm de trottoir en plus',
				convention: 'des deux côtés de toutes les rues comptées',
				comparison:
					length > 0
						? `Réparti sur ${integer.format(countedKm)} km de rues.`
						: 'Aucune rue mesurée sur ce territoire.',
			},
		];
	});

	$effect(() => {
		const thumb = sliderRef?.querySelector('[role="slider"]');
		thumb?.setAttribute('aria-labelledby', titleId);
		thumb?.setAttribute('aria-valuetext', `${percent} % du stationnement sur voirie`);
	});
</script>

<section class="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
	<h3 id={titleId} class="text-base font-semibold text-balance text-brand-navy">
		Et si <span class="inline-grid rounded-md bg-brand-navy/5 px-1 text-center tabular-nums"
			><span class="invisible col-start-1 row-start-1">{PUBLIC_SPACE_MAX_CONVERT}&nbsp;%</span><span
				class="col-start-1 row-start-1">{percent}&nbsp;%</span
			></span
		>
		du stationnement sur voirie changeait d’usage&nbsp;?
	</h3>

	<div class="mt-3 flex items-center gap-3">
		<span class="w-8 shrink-0 text-xs text-gray-500 tabular-nums" aria-hidden="true">0&nbsp;%</span>
		<Slider
			type="single"
			bind:ref={sliderRef}
			bind:value={percent}
			min={0}
			max={PUBLIC_SPACE_MAX_CONVERT}
			step={5}
			class="py-3 [&_[data-slot=slider-thumb]]:size-5"
		/>
		<span class="w-8 shrink-0 text-right text-xs text-gray-500 tabular-nums" aria-hidden="true">
			{PUBLIC_SPACE_MAX_CONVERT}&nbsp;%
		</span>
	</div>

	{#if parking > 0}
		<p class="mt-2 text-sm text-gray-700" aria-live="polite">
			<span class="font-semibold text-brand-navy tabular-nums">{formatArea(area)}</span>
			libérés, soit
			<span class="font-semibold text-brand-navy tabular-nums"
				>{integer.format(Math.floor(spaces))}</span
			>
			places de voiture sur
			<span class="tabular-nums">{integer.format(parking / CAR_SPACE_AREA)}</span>
			({integer.format(CAR_SPACE_AREA)}&nbsp;m² par place).
		</p>
	{:else}
		<p class="mt-2 text-sm text-gray-700">
			Aucun stationnement sur voirie mesuré sur ce territoire&nbsp;: rien à convertir.
		</p>
	{/if}

	<p class="mt-4 text-xs font-semibold tracking-wide text-gray-500 uppercase">
		De quoi faire, au choix
	</p>
	<ul
		class="mt-2 grid gap-y-1 sm:grid-cols-[1fr_auto_1fr] lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr]"
	>
		{#each equivalents as item, index (item.id)}
			{#if index > 0}
				<li
					class="flex items-center justify-center px-2 text-xs font-semibold text-gray-400 italic {index ===
					2
						? 'sm:hidden lg:flex'
						: ''}"
					aria-hidden="true"
				>
					ou
				</li>
			{/if}
			<li class="flex flex-col rounded-xl border border-gray-200 bg-gray-50/70 p-3">
				<p class="flex flex-wrap items-baseline gap-x-1.5 sm:flex-col sm:items-start sm:gap-0.5">
					<span class="text-2xl leading-none font-bold text-brand-navy tabular-nums"
						>{item.value}</span
					>
					<span class="text-sm font-medium text-gray-700">{item.unit}</span>
				</p>
				<p class="mt-1 text-xs text-gray-500">{item.convention}</p>
				<p class="mt-auto pt-2 text-xs leading-snug text-gray-600">{item.comparison}</p>
			</li>
		{/each}
	</ul>

	<p class="mt-3 text-xs leading-snug text-gray-500">
		Ce sont des conversions de surface, pour donner un ordre de grandeur. Les quatre équivalents ne
		s’additionnent pas, et la surface de stationnement est elle-même estimée (largeur de chaussée
		moins largeur circulée).
	</p>
</section>
