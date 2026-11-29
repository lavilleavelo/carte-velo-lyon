<script lang="ts">
	interface Props {
		label: string;
		options: { key: string; label: string; color?: string }[];
		value: string;
		onChange: (key: string) => void;
	}

	let { label, options, value, onChange }: Props = $props();
</script>

<div
	class="inline-flex shrink-0 rounded-lg border border-gray-200 bg-white p-0.5"
	role="radiogroup"
	aria-label={label}
>
	{#each options as option (option.key)}
		<button
			type="button"
			role="radio"
			aria-checked={value === option.key}
			class={[
				'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-1 focus-visible:outline-none',
				value === option.key
					? 'bg-brand-navy font-medium text-white'
					: 'text-gray-700 hover:bg-gray-100',
			]}
			onclick={() => onChange(option.key)}
		>
			{#if option.color}
				<span class="size-2.5 rounded-[2px] ring-1 ring-white/70" style:background={option.color}
				></span>
			{/if}
			{option.label}
		</button>
	{/each}
</div>
