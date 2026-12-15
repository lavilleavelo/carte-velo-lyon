<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import Info from '@lucide/svelte/icons/info';
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		children: Snippet;
		open?: boolean;
		trigger?: boolean;
	}

	let { title, children, open = $bindable(false), trigger = true }: Props = $props();
</script>

{#if trigger}
	<button
		type="button"
		class="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
		aria-label={title}
		{title}
		onclick={() => (open = true)}
	>
		<Info class="size-[1.125rem]" />
	</button>
{/if}

<Dialog.Root bind:open>
	<Dialog.Content class="flex max-h-[85dvh] flex-col sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
		</Dialog.Header>
		<div class="-mr-2 flex-1 space-y-3 overflow-y-auto pr-2 text-sm leading-relaxed text-gray-700">
			{@render children()}
		</div>
	</Dialog.Content>
</Dialog.Root>
