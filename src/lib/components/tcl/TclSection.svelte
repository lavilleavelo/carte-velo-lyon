<script lang="ts">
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
			<h2 class="text-lg font-bold text-gray-900 md:text-xl">{title}</h2>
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
	{#if explain}
		<details class="group mt-3 max-w-3xl rounded-lg border border-gray-200 bg-gray-50 px-4 py-2.5">
			<summary
				class="cursor-pointer list-none text-sm font-medium text-gray-800 group-open:mb-2 marker:hidden"
			>
				<span class="mr-1 inline-block transition-transform group-open:rotate-90">›</span>
				{explainTitle}
			</summary>
			<div class="space-y-2 text-sm leading-relaxed text-gray-700">
				{@render explain()}
			</div>
		</details>
	{/if}
</section>
