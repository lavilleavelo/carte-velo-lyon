<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import TclUpcomingStops, { type UpcomingStop } from './TclUpcomingStops.svelte';
	import type { StopTime } from './stopTimes';

	type Stop = { name: string; id: number | null; time: StopTime | null };

	interface Props {
		color: string;
		last: Stop | null;
		next: Stop | null;
		later?: UpcomingStop[];
		end?: boolean;
		open?: boolean;
		onStop?: (id: number) => void;
		vehicle?: Snippet;
	}

	let {
		color,
		last,
		next,
		later = [],
		end = false,
		open = $bindable(false),
		onStop,
		vehicle,
	}: Props = $props();

	const hasLater = $derived(next !== null && later.length > 0);
</script>

{#snippet stop(item: Stop, label: string, bar: string)}
	<li class="flex gap-2">
		<span class="relative flex w-4 shrink-0 justify-center" aria-hidden="true">
			<span class={['absolute w-1', bar]} style:background={color}></span>
			<span
				class="relative mt-0.5 size-3 rounded-full border-[3px] bg-white"
				style:border-color={color}
			></span>
		</span>
		<div class="min-w-0 flex-1">
			<span class="sr-only">{label} : </span>
			{#if onStop && item.id !== null}
				{@const id = item.id}
				<button
					type="button"
					class="rounded text-left font-medium text-brand-navy underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
					onclick={() => onStop(id)}>{item.name}</button
				>
			{:else}
				<span class="font-medium text-gray-900">{item.name}</span>
			{/if}
			{#if item.time}
				<p class="flex flex-wrap gap-x-1 text-gray-500 tabular-nums">
					<span>prévu&nbsp;{item.time.planned}</span>
					{#if item.time.estimate}
						<span class="whitespace-nowrap"
							><span aria-hidden="true">→&nbsp;</span><span class={['font-medium', item.time.tone]}
								><span class="sr-only">, </span>{item.time.estimate}</span
							></span
						>
					{/if}
				</p>
			{/if}
		</div>
	</li>
{/snippet}

{#if last || next}
	<ol class="mt-2 text-xs text-gray-600">
		{#if last}
			{@render stop(last, 'Dernier arrêt', 'top-2 bottom-0')}
		{/if}
		<li class="flex gap-2">
			<span class="relative flex w-4 shrink-0 items-center justify-center" aria-hidden="true">
				<span
					class={['absolute w-1', last ? 'top-0' : 'top-1/2', next ? 'bottom-0' : 'bottom-1/2']}
					style:background={color}
				></span>
				<span class="relative size-3.5 rounded-full ring-2 ring-white" style:background={color}
				></span>
			</span>
			<div class="min-w-0 flex-1 py-1.5">
				{#if vehicle}
					{@render vehicle()}
				{:else}
					<span class="sr-only">Position du véhicule</span>
				{/if}
			</div>
		</li>
		{#if next}
			{@render stop(next, 'Prochain arrêt', hasLater ? 'top-0 bottom-0' : 'top-0 h-2')}
		{/if}
		{#if hasLater}
			<li>
				{#if open}
					<TclUpcomingStops {color} stops={later} {end} {onStop} />
				{/if}
				<div class="flex gap-2">
					<span class="relative flex w-4 shrink-0 justify-center" aria-hidden="true">
						{#if !open}
							<span class="absolute inset-y-0 border-l-4 border-dotted" style:border-color={color}
							></span>
						{/if}
					</span>
					<button
						type="button"
						class="-ml-1 inline-flex items-center gap-1 rounded px-1 py-1 font-medium text-brand-navy hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
						aria-expanded={open}
						onclick={() => (open = !open)}
					>
						{open
							? 'Masquer les arrêts suivants'
							: later.length === 1
								? 'Horaire de l’arrêt suivant'
								: `Horaires des ${later.length} arrêts suivants`}
						<ChevronDown size={14} class={['transition-transform', open && 'rotate-180']} />
					</button>
				</div>
			</li>
		{/if}
	</ol>
{/if}
