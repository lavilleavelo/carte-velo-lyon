<script lang="ts" generics="T">
	let {
		label,
		choices,
		value = $bindable(),
	}: {
		label: string;
		choices: { id: T; label: string }[];
		value: T;
	} = $props();
</script>

<div class="flex flex-col gap-1">
	<span class="text-xs font-medium text-gray-600">{label}</span>
	<div
		class="flex w-full rounded-md bg-gray-100 p-0.5 text-xs font-semibold"
		role="group"
		aria-label={label}
	>
		{#each choices as choice (choice.label)}
			<button
				type="button"
				aria-pressed={value === choice.id}
				onclick={() => (value = choice.id)}
				class="min-h-10 flex-1 rounded px-2 py-1 leading-tight focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none sm:min-h-0 {value ===
				choice.id
					? 'bg-white text-brand-navy shadow-sm'
					: 'text-gray-500 hover:text-brand-navy'}"
			>
				{choice.label}
			</button>
		{/each}
	</div>
</div>
