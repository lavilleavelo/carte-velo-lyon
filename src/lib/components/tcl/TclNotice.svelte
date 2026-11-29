<script lang="ts">
	import * as Popover from '$lib/components/ui/popover/index.js';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import type { Snippet } from 'svelte';

	interface Props {
		label: string;
		class?: string;
		children: Snippet;
	}

	let { label, class: className = '', children }: Props = $props();
</script>

<Popover.Root>
	<Popover.Trigger
		class={[
			'inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
			className,
		]}
		aria-label={label}
		title={label}
	>
		<TriangleAlert class="size-4" />
	</Popover.Trigger>
	<Popover.Content
		class="z-50 w-72 border border-gray-200 bg-white p-3 text-sm leading-relaxed text-gray-700 shadow-lg"
		align="end"
	>
		{@render children()}
	</Popover.Content>
</Popover.Root>
