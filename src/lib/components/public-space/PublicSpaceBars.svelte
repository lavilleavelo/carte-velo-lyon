<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Download from '@lucide/svelte/icons/download';
	import * as Tooltip from '$lib/components/ui/tooltip';
	import PublicSpaceStackedBar from '$lib/components/public-space/PublicSpaceStackedBar.svelte';
	import PublicSpaceSymbol from './PublicSpaceSymbol.svelte';
	import PublicSpaceTable from '$lib/components/public-space/PublicSpaceTable.svelte';
	import PublicSpaceZoneBreakdown from '$lib/components/public-space/PublicSpaceZoneBreakdown.svelte';
	import {
		formatPublicSpacePct,
		PUBLIC_SPACE_HIDDEN_COLOR,
		PUBLIC_SPACE_METRIC_LABELS,
		PUBLIC_SPACE_METRIC_SEGMENTS,
		publicSpaceGroupPct,
		publicSpaceVisibleKeys,
		type PublicSpaceMetric,
	} from '$lib/components/public-space/segmentKeys';
	import {
		PUBLIC_SPACE_CAR_LABEL,
		PUBLIC_SPACE_COLORS,
		PUBLIC_SPACE_LABELS,
		PUBLIC_SPACE_SEGMENTS,
		PUBLIC_SPACE_SHORT_LABELS,
		type PublicSpaceSegment,
		type PublicSpaceShares,
		type PublicSpaceZone,
	} from '$lib/utils/publicSpace';
	import {
		PUBLIC_SPACE_SORTS,
		togglePublicSpaceHidden,
		type PublicSpaceSearchParams,
		type PublicSpaceSort,
	} from '$lib/utils/publicSpaceParams';

	let {
		lyon,
		arrondissements,
		communes,
		metropole,
		params,
		sharesById,
		segmentKeys,
		onSelect,
	}: {
		lyon: PublicSpaceZone;
		arrondissements: PublicSpaceZone[];
		communes: PublicSpaceZone[];
		metropole: PublicSpaceZone;
		params: PublicSpaceSearchParams;
		sharesById: Map<string, PublicSpaceShares>;
		segmentKeys: readonly PublicSpaceSegment[];
		onSelect: (zone: PublicSpaceZone) => void;
	} = $props();

	const SORT_LABELS: Record<PublicSpaceSort, string> = {
		name: 'Nom',
		car: PUBLIC_SPACE_CAR_LABEL,
		stationnement: PUBLIC_SPACE_SHORT_LABELS.stationnement,
		pieton: PUBLIC_SPACE_SHORT_LABELS.pieton,
		velo: PUBLIC_SPACE_SHORT_LABELS.velo,
		bus: PUBLIC_SPACE_LABELS.bus,
	};

	const FALLBACK_METRICS: readonly PublicSpaceMetric[] = [
		'car',
		'pieton',
		'velo',
		'bus',
		'stationnement',
	];

	const CSV_SOURCES =
		'Sources : Métropole de Lyon (chaussées et trottoirs, arceaux vélo), OpenStreetMap (aménagements cyclables, voies de tram, parkings hors voirie), Insee (population).';

	const visibleKeys = $derived(publicSpaceVisibleKeys(segmentKeys, params.hidden));

	function available(sort: PublicSpaceSort): boolean {
		return (
			sort === 'name' || PUBLIC_SPACE_METRIC_SEGMENTS[sort].some((key) => visibleKeys.includes(key))
		);
	}

	const sortKey = $derived<PublicSpaceSort>(available(params.sort) ? params.sort : 'name');
	const metric = $derived<PublicSpaceMetric | null>(
		sortKey !== 'name' ? sortKey : (FALLBACK_METRICS.find(available) ?? null),
	);

	function metricValue(zone: PublicSpaceZone): number | null {
		const shares = sharesById.get(zone.id);
		if (!metric || !shares) return null;
		return publicSpaceGroupPct(shares, PUBLIC_SPACE_METRIC_SEGMENTS[metric], visibleKeys);
	}

	function sorted(zones: PublicSpaceZone[]): PublicSpaceZone[] {
		if (sortKey === 'name') return zones;
		return [...zones].sort((a, b) => (metricValue(b) ?? -1) - (metricValue(a) ?? -1));
	}

	const sortedArrondissements = $derived(sorted(arrondissements));
	const sortedCommunes = $derived(sorted(communes));
	const referenceValue = $derived(metricValue(metropole));
	const ranked = $derived(sortKey !== 'name');

	function markerLeft(pct: number): string {
		return `calc(0.625rem + (100% - 1.25rem) * ${pct / 100})`;
	}

	function csvCell(value: string | number | null): string {
		if (value === null) return '';
		if (typeof value === 'number') return String(value).replace('.', ',');
		return /[;"\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
	}

	function downloadCsv() {
		const header = [
			'Territoire',
			'Code',
			'Population',
			'Voies de circulation (m²)',
			'dont en zone 30 (m²)',
			'Stationnement sur voirie (m²)',
			'Parkings hors voirie (m²)',
			'Couloirs de bus (m²)',
			'Voies de tram (m²)',
			'Vélo sur chaussée (m²)',
			'Vélo sur trottoir (m²)',
			'Zones de rencontre (m²)',
			'Trottoirs (m²)',
			'Aires piétonnes (m²)',
			'Places, parcs et jardins (m²)',
			'Pistes cyclables (km)',
			'Bandes cyclables (km)',
			'Arceaux vélo (places)',
			'Rues à largeur mesurée (km)',
			'Rues à largeur estimée (km)',
			'Voies hors calcul (km)',
		];
		const rows = [lyon, ...arrondissements, ...communes, metropole].map((zone) => [
			zone.name,
			zone.id,
			zone.facts.population ?? null,
			...[
				zone.m2.circulee,
				zone.m2.circuleeZone30,
				zone.m2.stationnement,
				zone.m2.parkingHorsVoirie,
				zone.m2.bus,
				zone.m2.tram,
				zone.m2.veloChaussee,
				zone.m2.veloTrottoir,
				zone.m2.rencontre,
				zone.m2.trottoir,
				zone.m2.airePietonne,
				zone.m2.sejour,
			].map(Math.round),
			zone.facts.pisteKm,
			zone.facts.bandeKm,
			zone.facts.bikeParkingPlaces,
			zone.measuredKm,
			zone.estimatedKm,
			zone.unmeasuredKm,
		]);
		const csv = [[CSV_SOURCES], header, ...rows]
			.map((row) => row.map(csvCell).join(';'))
			.join('\r\n');
		const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'partage-de-la-rue-metropole-de-lyon.csv';
		link.click();
		URL.revokeObjectURL(url);
	}
</script>

{#snippet row(zone: PublicSpaceZone, emphasis: boolean, rank: number | null)}
	{@const shares = sharesById.get(zone.id)}
	{@const value = metricValue(zone)}
	{@const selected = params.zone === zone.id}
	{#if shares}
		<li>
			<Tooltip.Root>
				<Tooltip.Trigger
					type="button"
					aria-pressed={selected}
					onclick={() => onSelect(zone)}
					class="block w-full rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none {selected
						? 'bg-brand-navy/5 ring-1 ring-brand-navy/50'
						: 'hover:bg-gray-50'}"
				>
					<span class="flex items-baseline gap-2">
						{#if rank !== null}
							<span class="w-5 shrink-0 text-right text-xs text-gray-400 tabular-nums">{rank}</span>
						{/if}
						<span
							class="min-w-0 flex-1 truncate text-sm text-brand-navy {emphasis
								? 'font-bold'
								: 'font-medium'}"
							title={zone.name}>{zone.name}</span
						>
						<span
							class="shrink-0 text-sm tabular-nums {value === null
								? 'text-gray-400'
								: 'text-brand-navy'} {emphasis ? 'font-bold' : 'font-semibold'}"
						>
							{value === null ? '—' : formatPublicSpacePct(value)}
						</span>
					</span>
					<PublicSpaceStackedBar {shares} class="mt-1.5" />
				</Tooltip.Trigger>
				<Tooltip.Content
					side="right"
					sideOffset={8}
					class="w-72 border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 shadow-lg"
					arrowClasses="bg-white border-r border-b border-gray-200"
				>
					<p class="mb-1.5 font-semibold text-brand-navy">{zone.name}</p>
					<PublicSpaceZoneBreakdown {zone} {shares} {segmentKeys} />
				</Tooltip.Content>
			</Tooltip.Root>
		</li>
	{/if}
{/snippet}

{#snippet group(
	id: string,
	label: string,
	zones: PublicSpaceZone[],
	open: boolean,
	toggle: () => void,
)}
	<section>
		<button
			type="button"
			aria-expanded={open}
			aria-controls={id}
			onclick={toggle}
			class="relative z-20 flex min-h-10 w-full items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-2 text-left text-sm font-semibold text-brand-navy hover:bg-gray-50"
		>
			<span class="flex items-center gap-2">
				{label}
				<span
					class="rounded-full bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-600 tabular-nums"
					>{zones.length}</span
				>
			</span>
			<ChevronDown
				class="size-4 text-gray-400 transition-transform {open ? 'rotate-180' : ''}"
				aria-hidden="true"
			/>
		</button>
		{#if open}
			<ul {id} class="space-y-0.5 pb-1">
				{#each zones as zone, index (zone.id)}
					{@render row(zone, false, ranked ? index + 1 : null)}
				{/each}
			</ul>
		{/if}
	</section>
{/snippet}

<div class="rounded-2xl border border-gray-200 bg-white shadow-sm">
	<div class="space-y-2 border-b border-gray-100 p-3">
		<ul
			class="flex flex-wrap items-center gap-1.5"
			aria-label="Légende, cliquer pour masquer ou afficher une classe"
		>
			{#each PUBLIC_SPACE_SEGMENTS as key (key)}
				{@const counted = segmentKeys.includes(key)}
				{@const shown = counted && !params.hidden.includes(key)}
				<li>
					<button
						type="button"
						disabled={!counted}
						aria-pressed={counted ? shown : undefined}
						title={counted
							? PUBLIC_SPACE_LABELS[key]
							: `${PUBLIC_SPACE_LABELS[key]} : hors calcul avec les options choisies`}
						onclick={() => (params.hidden = togglePublicSpaceHidden(params.hidden, key))}
						class="flex min-h-10 items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none sm:min-h-0 {!counted
							? 'cursor-not-allowed border-gray-100 bg-white text-gray-300'
							: shown
								? 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50'
								: 'border-dashed border-gray-300 bg-gray-50 text-gray-400 line-through hover:text-gray-600'}"
					>
						<PublicSpaceSymbol segment={key} badge muted={!shown} size={11} />
						{PUBLIC_SPACE_SHORT_LABELS[key]}
					</button>
				</li>
			{/each}
		</ul>
		<div class="flex items-center justify-between gap-2 text-xs">
			<label class="flex items-center gap-1.5 text-gray-500">
				Trier par
				<select
					value={sortKey}
					onchange={(event) => (params.sort = event.currentTarget.value as PublicSpaceSort)}
					class="h-10 rounded-md border border-gray-300 bg-white px-2 text-xs font-semibold text-brand-navy focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none sm:h-7"
				>
					{#each PUBLIC_SPACE_SORTS as sort (sort)}
						<option value={sort} disabled={!available(sort)}>{SORT_LABELS[sort]}</option>
					{/each}
				</select>
			</label>
			<button
				type="button"
				disabled={params.hidden.length === 0}
				onclick={() => (params.hidden = [])}
				class="min-h-10 rounded px-1.5 text-gray-600 underline hover:text-gray-900 disabled:text-gray-300 disabled:no-underline sm:min-h-0"
			>
				Tout afficher
			</button>
		</div>
	</div>

	<Tooltip.Provider delayDuration={150}>
		<div class="relative p-1.5">
			<div
				class="relative flex items-center justify-between px-2.5 pt-1 pb-0.5 text-[11px] text-gray-500"
			>
				<span>Territoire</span>
				<span
					class="absolute top-1 -translate-x-1/2 font-medium text-gray-500"
					style:left={markerLeft(50)}
					aria-hidden="true">50&nbsp;%</span
				>
				<span class="text-right">
					{metric ? PUBLIC_SPACE_METRIC_LABELS[metric] : 'Part'}
					{#if referenceValue !== null}
						<span class="block text-gray-400 tabular-nums"
							>moyenne de la Métropole {formatPublicSpacePct(referenceValue)}</span
						>
					{/if}
				</span>
			</div>

			<div class="relative">
				<span
					class="pointer-events-none absolute inset-y-0 z-10 border-l border-dashed border-gray-500/70"
					style:left={markerLeft(50)}
					aria-hidden="true"
				></span>
				{#if metric === 'car' && referenceValue !== null}
					<span
						class="pointer-events-none absolute inset-y-0 z-10 border-l border-dotted border-brand-navy/40"
						style:left={markerLeft(referenceValue)}
						aria-hidden="true"
					></span>
				{/if}

				<ul>
					{@render row(metropole, true, null)}
					{@render row(lyon, true, null)}
				</ul>

				{@render group(
					'public-space-arrondissements',
					'Arrondissements de Lyon',
					sortedArrondissements,
					params.arrondissements,
					() => (params.arrondissements = !params.arrondissements),
				)}
				{@render group(
					'public-space-communes',
					'Autres communes',
					sortedCommunes,
					params.communes,
					() => (params.communes = !params.communes),
				)}
			</div>
		</div>
	</Tooltip.Provider>

	<div class="space-y-2 border-t border-gray-100 p-3">
		<p class="text-xs text-gray-500">
			Le trait pointillé marque 50&nbsp;%{metric === 'car' && referenceValue !== null
				? ', le trait plus léger la moyenne de la Métropole'
				: ''}. Cliquez sur un territoire pour l'afficher sur la carte.
		</p>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<button
				type="button"
				aria-expanded={params.table}
				aria-controls="public-space-table"
				onclick={() => (params.table = !params.table)}
				class="flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-navy hover:underline sm:min-h-8"
			>
				<ChevronDown
					class="size-4 transition-transform {params.table ? 'rotate-180' : ''}"
					aria-hidden="true"
				/>
				{params.table ? 'Masquer le tableau' : 'Voir le tableau'}
			</button>
			<button
				type="button"
				onclick={downloadCsv}
				class="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3 text-sm font-medium text-brand-navy hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none sm:min-h-8"
			>
				<Download class="size-4" aria-hidden="true" />
				Télécharger (CSV)
			</button>
		</div>
		<p class="text-xs text-gray-500">
			Surfaces en m² par classe, km d'aménagements cyclables et population, pour chaque territoire.
			{CSV_SOURCES}
		</p>
		{#if params.table}
			<div id="public-space-table">
				<PublicSpaceTable
					zones={[lyon, ...sortedArrondissements, ...sortedCommunes, metropole]}
					{sharesById}
					{segmentKeys}
					{visibleKeys}
					sort={sortKey}
					{available}
					onSort={(sort) => (params.sort = sort)}
				/>
			</div>
		{/if}
	</div>
</div>
