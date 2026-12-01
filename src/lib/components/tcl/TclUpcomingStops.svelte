<script lang="ts" module>
	import type { Arrival } from './stopTimes';

	export type UpcomingStop = { id: number | null; name: string; time: Arrival | null };
</script>

<script lang="ts">
	interface Props {
		color: string;
		stops: UpcomingStop[];
		skip?: number;
		end?: boolean;
		loading?: boolean;
		onStop?: (id: number) => void;
		class?: string;
	}

	let {
		color,
		stops,
		skip = 0,
		end = false,
		loading = false,
		onStop,
		class: className,
	}: Props = $props();
</script>

{#snippet rail(kind: 'solid' | 'last' | 'dotted', terminus: boolean)}
	<span class="relative flex w-4 shrink-0 justify-center self-stretch" aria-hidden="true">
		{#if kind === 'dotted'}
			<span class="absolute inset-y-0 border-l-4 border-dotted" style:border-color={color}></span>
		{:else}
			<span
				class={['absolute top-0 w-1', kind === 'last' ? 'h-1/2' : 'bottom-0']}
				style:background={color}
			></span>
			<span
				class={[
					'relative my-auto rounded-full bg-white',
					terminus ? 'size-3 border-[3px]' : 'size-2.5 border-2',
				]}
				style:border-color={color}
			></span>
		{/if}
	</span>
{/snippet}

<ol class={['text-xs', className]}>
	{#each stops as stop, index (index)}
		{@const final = index === stops.length - 1}
		{@const terminus = final && end}
		{#if skip > 0 && final && index > 0}
			<li class="flex min-h-5 items-center gap-2 text-gray-500">
				{@render rail('dotted', false)}
				<span>{skip} arrêt{skip > 1 ? 's' : ''}</span>
			</li>
		{/if}
		<li class="flex min-h-6 items-center gap-2">
			{@render rail(final && !loading ? 'last' : 'solid', terminus)}
			<span class="min-w-0 flex-1 py-0.5">
				{#if onStop && stop.id !== null}
					{@const id = stop.id}
					<button
						type="button"
						class={[
							'block max-w-full truncate rounded text-left text-brand-navy underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
							terminus && 'font-semibold',
						]}
						onclick={() => onStop(id)}>{stop.name}</button
					>
				{:else}
					<span
						class={['block truncate', terminus ? 'font-semibold text-gray-900' : 'text-gray-800']}
						>{stop.name}</span
					>
				{/if}
			</span>
			{#if stop.time}
				<span class="shrink-0 whitespace-nowrap tabular-nums">
					{#if stop.time.planned}
						<span class="sr-only">prévu</span>
						<s class="mr-0.5 text-gray-400">{stop.time.planned}</s>
						<span class="sr-only">, attendu</span>
					{/if}
					<span class={['font-semibold', stop.time.tone]}>{stop.time.at}</span>
				</span>
			{/if}
		</li>
	{/each}
	{#if loading}
		{#each ['w-3/5', 'w-2/5'] as width, index (width)}
			<li class="flex min-h-6 items-center gap-2" aria-hidden="true">
				{@render rail(index === 1 ? 'last' : 'solid', false)}
				<span class="min-w-0 flex-1">
					<span
						class={[
							'block h-2.5 animate-pulse rounded bg-gray-200 motion-reduce:animate-none',
							width,
						]}
					></span>
				</span>
				<span
					class="h-2.5 w-9 shrink-0 animate-pulse rounded bg-gray-200 motion-reduce:animate-none"
				></span>
			</li>
		{/each}
	{/if}
</ol>
