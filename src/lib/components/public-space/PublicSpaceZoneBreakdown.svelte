<script lang="ts">
	import PublicSpaceSymbol from './PublicSpaceSymbol.svelte';
	import {
		PUBLIC_SPACE_COLORS,
		PUBLIC_SPACE_LABELS,
		type PublicSpaceSegment,
		type PublicSpaceShares,
		type PublicSpaceZone,
		publicSpaceCountedKm,
	} from '$lib/utils/publicSpace';
	import { PUBLIC_SPACE_HIDDEN_COLOR } from '$lib/components/public-space/segmentKeys';

	let {
		zone,
		shares,
		segmentKeys,
	}: {
		zone: PublicSpaceZone;
		shares: PublicSpaceShares;
		segmentKeys: readonly PublicSpaceSegment[];
	} = $props();

	const decimal = new Intl.NumberFormat('fr-FR', {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	});

	const segments = $derived(shares.segments.filter((s) => segmentKeys.includes(s.key)));
	const filtered = $derived(segments.some((s) => s.hidden));

	const measuredShare = $derived.by(() => {
		const total = publicSpaceCountedKm(zone);
		return total > 0 ? formatPct((zone.measuredKm / total) * 100) : '—';
	});

	function formatPct(value: number): string {
		return `${decimal.format(value)} %`;
	}

	function formatHa(m2: number): string {
		return `${decimal.format(m2 / 10_000)} ha`;
	}
</script>

{#if shares.totalM2 > 0}
	<ul class="space-y-0.5">
		{#each segments as segment (segment.key)}
			{@const off = segment.hidden}
			<li class="flex items-center gap-2 {off ? 'text-gray-400' : ''}">
				<PublicSpaceSymbol segment={segment.key} badge muted={off} size={10} />
				<span class="flex-1">{PUBLIC_SPACE_LABELS[segment.key]}</span>
				<span class="tabular-nums">{off ? '—' : formatPct(segment.pct)}</span>
				<span class="w-16 text-right tabular-nums {off ? '' : 'text-gray-500'}"
					>{formatHa(segment.m2)}</span
				>
			</li>
		{/each}
	</ul>
	<p class="mt-1.5 flex justify-between gap-2 border-t border-gray-100 pt-1.5">
		<span>{filtered ? 'Total affiché' : 'Total'}</span>
		<span class="tabular-nums">{formatHa(shares.totalM2)}</span>
	</p>
{:else}
	<p class="text-gray-500">Aucune surface mesurée.</p>
{/if}
<p class="mt-1 text-gray-600">
	{PUBLIC_SPACE_LABELS.sejour}&nbsp;: <span class="tabular-nums">{formatHa(zone.m2.sejour)}</span>
</p>
{#if !segmentKeys.includes('parkingHorsVoirie')}
	<p class="text-gray-600">
		{PUBLIC_SPACE_LABELS.parkingHorsVoirie}&nbsp;:
		<span class="tabular-nums">{formatHa(zone.m2.parkingHorsVoirie)}</span>
	</p>
{/if}
<p class="text-gray-600">
	Rues à largeur mesurée&nbsp;: <span class="tabular-nums">{measuredShare}</span>, le reste est
	estimé
</p>
