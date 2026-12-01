<script lang="ts">
	import TclUpcomingStops, { type UpcomingStop } from './TclUpcomingStops.svelte';

	interface Props {
		label: string;
		color: string;
		text: string;
		destination: string;
		status: { label: string; tone: string } | null;
		number: string;
		age: { label: string; fresh: boolean } | null;
		stops: UpcomingStop[];
		skip?: number;
		end?: boolean;
		loading?: boolean;
	}

	let {
		label,
		color,
		text,
		destination,
		status,
		number,
		age,
		stops,
		skip = 0,
		end = false,
		loading = false,
	}: Props = $props();
</script>

<div class="w-72 p-3 text-xs text-gray-600">
	<div class="flex items-center gap-2">
		<span
			class="shrink-0 rounded px-1.5 py-0.5 text-sm leading-tight font-bold"
			style:background={color}
			style:color={text}>{label}</span
		>
		<span class="min-w-0 truncate text-sm font-semibold text-gray-900">→ {destination}</span>
	</div>
	{#if status || number || age}
		<div class="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
			{#if status}
				<span class={['rounded-full px-2 py-0.5 font-medium', status.tone]}>{status.label}</span>
			{/if}
			{#if number}
				<span>n° <span class="font-medium text-gray-900 tabular-nums">{number}</span></span>
			{/if}
			{#if age}
				<span class="inline-flex items-center gap-1.5">
					<span class={['size-1.5 rotate-45', age.fresh ? 'bg-emerald-500' : 'bg-amber-500']}
					></span>
					{age.label}
				</span>
			{/if}
		</div>
	{/if}
	{#if stops.length > 0 || loading}
		<TclUpcomingStops
			class="mt-2 border-t border-gray-100 pt-1.5"
			{color}
			{stops}
			{skip}
			{end}
			{loading}
		/>
	{/if}
</div>
