<script lang="ts">
	import {
		PUBLIC_SPACE_COLORS,
		PUBLIC_SPACE_SHORT_LABELS,
		type PublicSpaceShares,
	} from '$lib/utils/publicSpace';
	import { formatPublicSpacePct } from '$lib/components/public-space/segmentKeys';
	import PublicSpaceSymbol from './PublicSpaceSymbol.svelte';

	let { shares, class: className = '' }: { shares: PublicSpaceShares; class?: string } = $props();

	const visible = $derived(shares.segments.filter((s) => s.pct > 0));
	const label = $derived(
		visible.length > 0
			? `Répartition : ${visible
					.map((s) => `${PUBLIC_SPACE_SHORT_LABELS[s.key]} ${formatPublicSpacePct(s.pct)}`)
					.join(', ')}`
			: 'Aucune surface mesurée',
	);
</script>

<span class="relative block w-full {className}" role="img" aria-label={label}>
	{#if shares.totalM2 > 0}
		<span class="flex h-5 w-full gap-[2px] overflow-hidden rounded-[4px]">
			{#each visible as segment (segment.key)}
				<span
					class="@container flex h-full min-w-px items-center justify-center overflow-hidden"
					style:flex="{segment.pct} 1 0"
					style:background-color={PUBLIC_SPACE_COLORS[segment.key]}
				>
					<PublicSpaceSymbol segment={segment.key} class="hidden @min-[20px]:inline-flex" />
				</span>
			{/each}
		</span>
	{:else}
		<span class="block h-5 w-full rounded-[4px] bg-gray-200"></span>
	{/if}
</span>
