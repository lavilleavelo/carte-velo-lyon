<script lang="ts">
	import type { Component } from 'svelte';
	import Bike from '@lucide/svelte/icons/bike';
	import Bus from '@lucide/svelte/icons/bus';
	import Car from '@lucide/svelte/icons/car';
	import CircleParking from '@lucide/svelte/icons/circle-parking';
	import Footprints from '@lucide/svelte/icons/footprints';
	import SquareParking from '@lucide/svelte/icons/square-parking';
	import Trees from '@lucide/svelte/icons/trees';
	import { PUBLIC_SPACE_COLORS, type PublicSpaceLegendKey } from '$lib/utils/publicSpace';
	import { PUBLIC_SPACE_HIDDEN_COLOR } from './segmentKeys';

	let {
		segment,
		badge = false,
		muted = false,
		size = 12,
		class: className = '',
	}: {
		segment: PublicSpaceLegendKey;
		badge?: boolean;
		muted?: boolean;
		size?: number;
		class?: string;
	} = $props();

	const ICONS: Partial<
		Record<PublicSpaceLegendKey, Component<{ size?: number | string; strokeWidth?: number }>>
	> = {
		circulee: Car,
		stationnement: CircleParking,
		parkingHorsVoirie: SquareParking,
		pieton: Footprints,
		velo: Bike,
		veloPartage: Bike,
		bus: Bus,
		sejour: Trees,
	};
	const DARK_INK: readonly PublicSpaceLegendKey[] = ['circulee', 'veloPartage'];

	const Icon = $derived(ICONS[segment]);
	const hasGlyph = $derived(segment === 'rencontre' || Icon !== undefined);
	const ink = $derived(DARK_INK.includes(segment) ? 'text-gray-900' : 'text-white');
</script>

{#snippet glyph()}
	{#if segment === 'rencontre'}
		<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
			<circle cx="5.2" cy="5" r="2.1" />
			<path
				d="M3.6 8.3h3.2a1.6 1.6 0 0 1 1.6 1.6v4.3H7.3v6a.9.9 0 0 1-1.8 0v-5h-.6v5a.9.9 0 0 1-1.8 0v-6H2v-4.3a1.6 1.6 0 0 1 1.6-1.6z"
			/>
			<rect x="11" y="12.6" width="12" height="6" rx="1.8" />
			<path
				fill-rule="evenodd"
				d="M12.8 13l1.5-4a1.4 1.4 0 0 1 1.3-.9h2.8a1.4 1.4 0 0 1 1.3.9l1.5 4zM15.2 9.9h3.6l.9 2.3h-5.4z"
			/>
			<rect x="11.9" y="18" width="2.8" height="3.4" rx=".9" />
			<rect x="19.3" y="18" width="2.8" height="3.4" rx=".9" />
		</svg>
	{:else if Icon}
		<Icon {size} strokeWidth={2.25} />
	{/if}
{/snippet}

{#if badge}
	<span
		class="inline-flex shrink-0 items-center justify-center rounded-[4px] {ink} {className}"
		style:width="{size + 6}px"
		style:height="{size + 6}px"
		style:background-color={muted ? PUBLIC_SPACE_HIDDEN_COLOR : PUBLIC_SPACE_COLORS[segment]}
		aria-hidden="true"
	>
		{@render glyph()}
	</span>
{:else if hasGlyph}
	<span class="shrink-0 {ink} {className || 'inline-flex'}" aria-hidden="true">
		{@render glyph()}
	</span>
{/if}
