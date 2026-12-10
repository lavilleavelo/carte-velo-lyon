<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import {
		formatPublicSpaceDecimal,
		formatPublicSpacePct,
		PUBLIC_SPACE_METRIC_SEGMENTS,
		publicSpaceGroupPct,
	} from '$lib/components/public-space/segmentKeys';
	import {
		PUBLIC_SPACE_CAR_LABEL,
		PUBLIC_SPACE_LABELS,
		PUBLIC_SPACE_SHORT_LABELS,
		type PublicSpaceSegment,
		type PublicSpaceShares,
		type PublicSpaceZone,
		publicSpaceCountedKm,
	} from '$lib/utils/publicSpace';
	import { PUBLIC_SPACE_SORTS, type PublicSpaceSort } from '$lib/utils/publicSpaceParams';

	let {
		zones,
		sharesById,
		segmentKeys,
		visibleKeys,
		sort,
		available,
		onSort,
	}: {
		zones: PublicSpaceZone[];
		sharesById: Map<string, PublicSpaceShares>;
		segmentKeys: readonly PublicSpaceSegment[];
		visibleKeys: readonly PublicSpaceSegment[];
		sort: PublicSpaceSort;
		available: (sort: PublicSpaceSort) => boolean;
		onSort: (sort: PublicSpaceSort) => void;
	} = $props();

	const SEGMENT_SORTS = new Map<string, PublicSpaceSort>(
		PUBLIC_SPACE_SORTS.filter((id) => id !== 'name' && id !== 'car').map((id) => [id, id]),
	);

	function measuredPct(zone: PublicSpaceZone): string {
		const total = publicSpaceCountedKm(zone);
		return total > 0 ? formatPublicSpacePct((zone.measuredKm / total) * 100) : '—';
	}

	function carPct(shares: PublicSpaceShares | undefined): string {
		const value = shares
			? publicSpaceGroupPct(shares, PUBLIC_SPACE_METRIC_SEGMENTS.car, visibleKeys)
			: null;
		return value === null ? '—' : formatPublicSpacePct(value);
	}
</script>

{#snippet header(label: string, title: string, id: PublicSpaceSort | undefined, first = false)}
	<th
		scope="col"
		{title}
		aria-sort={id && sort === id ? (id === 'name' ? 'ascending' : 'descending') : undefined}
		class="px-2 py-1.5 font-semibold whitespace-nowrap {first
			? 'sticky left-0 z-10 bg-gray-50 text-left'
			: 'text-right'}"
	>
		{#if id}
			<button
				type="button"
				disabled={!available(id)}
				onclick={() => onSort(id)}
				class="inline-flex items-center gap-0.5 rounded hover:text-brand-navy focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none disabled:text-gray-400 {sort ===
				id
					? 'text-brand-navy underline'
					: ''}"
			>
				{label}
				<ArrowDown class="size-3 {sort === id ? '' : 'invisible'}" aria-hidden="true" />
			</button>
		{:else}
			{label}
		{/if}
	</th>
{/snippet}

<p class="mb-1 text-xs text-gray-500">
	Faites défiler le tableau vers la droite pour voir toutes les colonnes.
</p>
<div
	class="overflow-x-auto rounded-md border border-gray-200 bg-white [scrollbar-color:var(--color-gray-400)_transparent] [scrollbar-width:thin]"
>
	<table class="w-full text-xs tabular-nums">
		<caption class="sr-only">
			Répartition de l'espace de voirie par territoire, en %. Cliquez sur un en-tête pour trier.
		</caption>
		<thead class="bg-gray-50 text-left text-gray-600">
			<tr>
				{@render header('Territoire', 'Trier par nom', 'name', true)}
				{@render header(PUBLIC_SPACE_CAR_LABEL, 'Part de la voiture', 'car')}
				{#each segmentKeys as key (key)}
					{@render header(
						PUBLIC_SPACE_SHORT_LABELS[key],
						PUBLIC_SPACE_LABELS[key],
						SEGMENT_SORTS.get(key),
					)}
				{/each}
				{@render header('Total (ha)', 'Surface comptée', undefined)}
				{@render header(
					`${PUBLIC_SPACE_SHORT_LABELS.sejour} (ha)`,
					PUBLIC_SPACE_LABELS.sejour,
					undefined,
				)}
				{@render header(
					`${PUBLIC_SPACE_LABELS.parkingHorsVoirie} (ha)`,
					PUBLIC_SPACE_LABELS.parkingHorsVoirie,
					undefined,
				)}
				{@render header(
					'Largeur mesurée',
					'Part des rues comptées dont la largeur est mesurée, le reste étant estimé',
					undefined,
				)}
			</tr>
		</thead>
		<tbody class="divide-y divide-gray-100 text-gray-800">
			{#each zones as zone (zone.id)}
				{@const shares = sharesById.get(zone.id)}
				<tr class={zone.kind === 'total' ? 'font-semibold' : ''}>
					<th
						scope="row"
						class="sticky left-0 z-10 max-w-36 truncate bg-white px-2 py-1 text-left font-medium shadow-[1px_0_0_var(--color-gray-200)]"
						title={zone.name}
					>
						{zone.name}
					</th>
					<td class="px-2 py-1 text-right whitespace-nowrap">{carPct(shares)}</td>
					{#each segmentKeys as key (key)}
						{@const segment = shares?.segments.find((s) => s.key === key)}
						<td class="px-2 py-1 text-right whitespace-nowrap">
							{shares && shares.totalM2 > 0 && segment && !segment.hidden
								? formatPublicSpacePct(segment.pct)
								: '—'}
						</td>
					{/each}
					<td class="px-2 py-1 text-right">
						{shares && shares.totalM2 > 0 ? formatPublicSpaceDecimal(shares.totalM2 / 10_000) : '—'}
					</td>
					<td class="px-2 py-1 text-right">{formatPublicSpaceDecimal(zone.m2.sejour / 10_000)}</td>
					<td class="px-2 py-1 text-right">
						{formatPublicSpaceDecimal(zone.m2.parkingHorsVoirie / 10_000)}
					</td>
					<td class="px-2 py-1 text-right whitespace-nowrap">{measuredPct(zone)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
