<script lang="ts">
	import { SEX_FILTERS, type SexFilterId } from './types';

	let {
		value,
		onChange,
	}: {
		value: SexFilterId;
		onChange: (value: SexFilterId) => void;
	} = $props();
</script>

<div class="mt-3 flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
	<span
		class="flex items-center gap-1 text-xs font-medium whitespace-nowrap text-gray-600 uppercase"
	>
		Sexe
		{#if value !== 'tous'}
			<span
				class="ml-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-brand-navy"
				title="Filtre actif"
				aria-label="Filtre actif"
			></span>
		{/if}
	</span>
	<div
		class="inline-flex rounded-md bg-gray-100 p-0.5 text-[10px]"
		role="group"
		aria-label="Sexe des victimes"
	>
		{#each SEX_FILTERS as s (s.id)}
			<button
				type="button"
				class={value === s.id
					? 'rounded bg-white px-1.5 py-0.5 font-semibold text-brand-navy shadow-sm'
					: 'rounded px-1.5 py-0.5 text-gray-500 hover:text-gray-800'}
				aria-pressed={value === s.id}
				onclick={() => onChange(s.id)}
			>
				{s.label}
			</button>
		{/each}
	</div>
</div>
