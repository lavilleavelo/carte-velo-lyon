<script lang="ts">
	import { NEUTRAL, type MapBin } from './delayMap';

	interface Props {
		bins: MapBin[];
		neutral: string;
		unit: string;
		swatch?: string;
	}

	let { bins, neutral, unit, swatch = NEUTRAL }: Props = $props();
</script>

<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-gray-700">
	<span class="flex items-center gap-1.5">
		<span class="size-3 rounded-[2px]" style:background={swatch}></span>
		{neutral}
	</span>
	{#each bins as bin (bin.min)}
		<span class="flex items-center gap-1.5">
			<span class="size-3 rounded-[2px]" style:background={bin.color}></span>
			{bin.label}
		</span>
	{/each}
	<span class="text-gray-500">{unit}</span>
</div>
