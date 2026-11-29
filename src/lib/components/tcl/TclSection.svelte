<script lang="ts">
	import TclInfo from './TclInfo.svelte';
	import type { Snippet } from 'svelte';

	interface Props {
		id?: string;
		title: string;
		intro?: Snippet;
		actions?: Snippet;
		explain?: Snippet;
		explainTitle?: string;
		children?: Snippet;
	}

	let {
		id,
		title,
		intro,
		actions,
		explain,
		explainTitle = 'Comment lire ces chiffres',
		children,
	}: Props = $props();
</script>

<section {id} class="mb-10 scroll-mt-40">
	<div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
		<div class="min-w-0">
			<div class="flex items-center gap-1">
				<h2 class="text-lg font-bold text-gray-900 md:text-xl">{title}</h2>
				{#if explain}
					<TclInfo title={explainTitle}>
						{@render explain()}
					</TclInfo>
				{/if}
			</div>
			{#if intro}
				<div class="mt-1 max-w-3xl text-sm leading-relaxed text-gray-600">
					{@render intro()}
				</div>
			{/if}
		</div>
		{#if actions}
			<div class="flex flex-wrap items-center gap-2">
				{@render actions()}
			</div>
		{/if}
	</div>
	{#if children}
		<div class="mt-4">
			{@render children()}
		</div>
	{/if}
</section>
