<script lang="ts">
	import PublicSpaceSymbol from './PublicSpaceSymbol.svelte';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Slider } from '$lib/components/ui/slider';
	import {
		PUBLIC_SPACE_COLORS,
		PUBLIC_SPACE_LABELS,
		type PublicSpaceLegendKey,
	} from '$lib/utils/publicSpace';
	import {
		PUBLIC_SPACE_MAP_KEYS,
		togglePublicSpaceHidden,
		type PublicSpaceSearchParams,
	} from '$lib/utils/publicSpaceParams';

	let {
		params,
		opacity = $bindable(),
		clipLabel = null,
	}: {
		params: PublicSpaceSearchParams;
		opacity: number;
		clipLabel?: string | null;
	} = $props();

	const keys = $derived(
		PUBLIC_SPACE_MAP_KEYS.flatMap((key): PublicSpaceLegendKey[] =>
			key === 'velo' && params.shareZone30 ? ['velo', 'veloPartage'] : [key],
		),
	);
	const excluded = (key: PublicSpaceLegendKey) =>
		key === 'pieton' && params.denominator === 'chaussee';

	function commitOpacity(value: number) {
		params.opacity = Math.round(value * 100) / 100;
	}
</script>

<div class="space-y-2">
	<ul class="space-y-0.5" aria-label="Classes affichées sur la carte">
		{#each keys as key (key)}
			{@const off = excluded(key)}
			{@const shown = !off && !params.hidden.includes(key)}
			<li>
				<button
					type="button"
					aria-pressed={shown}
					disabled={off}
					title={off ? 'Hors calcul en « Chaussée seule »' : undefined}
					onclick={() => (params.hidden = togglePublicSpaceHidden(params.hidden, key))}
					class="flex w-full cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-left text-[11px] enabled:hover:bg-gray-100 disabled:cursor-default pointer-coarse:min-h-10 pointer-coarse:text-xs {shown
						? 'text-gray-700'
						: 'text-gray-400'}"
				>
					{#if key === 'inconnu'}
						<span
							class="inline-block h-0 w-4 shrink-0 border-t-2 border-dashed {shown
								? ''
								: 'opacity-40'}"
							style:border-color={PUBLIC_SPACE_COLORS[key]}
							aria-hidden="true"
						></span>
					{:else}
						<PublicSpaceSymbol segment={key} badge size={10} class={shown ? '' : 'opacity-30'} />
					{/if}
					<span class="min-w-0 flex-1 {shown ? '' : 'line-through'}"
						>{PUBLIC_SPACE_LABELS[key]}</span
					>
					{#if off}
						<span class="shrink-0 text-[10px]">hors calcul</span>
					{:else if shown}
						<Eye class="size-3 shrink-0 text-gray-400" aria-hidden="true" />
					{:else}
						<EyeOff class="size-3 shrink-0" aria-hidden="true" />
					{/if}
				</button>
			</li>
		{/each}
	</ul>
	<p class="flex items-center gap-2 px-1 text-[11px] text-gray-500">
		<span
			class="relative inline-block h-2.5 w-4 shrink-0 rounded-[2px] bg-gray-300"
			aria-hidden="true"
		>
			<span
				class="absolute inset-x-0 top-1/2 -translate-y-px border-t border-dashed border-gray-700"
			></span>
		</span>
		Bande claire, axe pointillé&nbsp;: largeur estimée
	</p>
	<p class="flex items-center gap-2 px-1 text-[11px] text-gray-500">
		<span class="inline-flex h-2.5 w-4 shrink-0 items-center" aria-hidden="true">
			<span
				class="w-full border-t-[3px] border-dashed opacity-55"
				style:border-color={PUBLIC_SPACE_COLORS.velo}
			></span>
		</span>
		Vélo en tirets&nbsp;: voie verte ou tracé à l’écart des rues, hors calcul
	</p>
	<button
		type="button"
		disabled={params.hidden.length === 0}
		class="px-1 text-[11px] text-gray-500 underline hover:text-gray-700 disabled:text-gray-300 disabled:no-underline pointer-coarse:py-2"
		onclick={() => (params.hidden = [])}
	>
		Tout afficher
	</button>

	{#if clipLabel}
		<label
			class="flex cursor-pointer items-center gap-2 border-t border-gray-100 px-1 pt-2 text-[11px] text-gray-700"
		>
			<Checkbox
				checked={params.clip}
				onCheckedChange={(checked) => (params.clip = checked === true)}
				class="size-3.5 border-gray-300"
			/>
			<span class="min-w-0 truncate">Limiter à {clipLabel}</span>
		</label>
	{/if}

	<div class="border-t border-gray-100 pt-2">
		<div class="mb-1.5 flex items-center justify-between text-[11px] text-gray-600">
			<span>Opacité</span>
			<span class="tabular-nums">{Math.round(opacity * 100)}&nbsp;%</span>
		</div>
		<Slider
			type="single"
			bind:value={opacity}
			min={0}
			max={1}
			step={0.05}
			onValueCommit={commitOpacity}
		/>
	</div>
</div>
