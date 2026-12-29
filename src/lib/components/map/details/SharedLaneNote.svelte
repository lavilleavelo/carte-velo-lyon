<script lang="ts">
	import Info from '@lucide/svelte/icons/info';
	import { legendPageHref } from '$lib/utils/cyclewayLegend';
	import { isPictogramLane, sharedLaneTags } from '$lib/utils/osmCycleway';

	let { properties }: { properties: Record<string, unknown> } = $props();

	const CHAUCIDOU_TAGS = [
		'cycleway:both=lane',
		'cycleway:both:lane=advisory',
		'lanes=1',
		'oneway=no',
	];

	const tags = $derived(sharedLaneTags(properties));
	const pictogram = $derived(isPictogramLane(properties));
</script>

{#snippet tagList(items: string[])}
	<span class="mt-1 flex flex-wrap gap-1">
		{#each items as tag (tag)}
			<code class="rounded bg-white px-1 py-0.5 text-[11px] text-gray-800">{tag}</code>
		{/each}
	</span>
{/snippet}

<div class="flex items-start gap-2 rounded-md bg-gray-50 px-2 py-1.5 text-xs text-gray-600">
	<Info size={14} class="mt-0.5 shrink-0 text-gray-400" />
	<div class="flex flex-col gap-2 leading-snug">
		<p>
			Les vélos et les voitures partagent la même voie, {pictogram
				? 'avec des pictogrammes vélo au sol'
				: 'le plus souvent avec de simples pictogrammes vélo au sol'}. Ce n’est pas un aménagement
			cyclable, donc la carte ne le dessine pas.
		</p>
		<div>
			Dans OpenStreetMap, cette rue est taguée
			{@render tagList(tags)}
		</div>
		{#if !pictogram}
			<div>
				Si c’est un chaucidou, il faut remplacer ce tag par
				{@render tagList(CHAUCIDOU_TAGS)}
				<p class="mt-1">
					<a
						href={legendPageHref('chaucidou')}
						onclick={(e) => e.stopPropagation()}
						class="font-medium whitespace-nowrap text-brand-navy underline hover:no-underline"
						>En savoir plus</a
					>
				</p>
			</div>
		{/if}
	</div>
</div>
