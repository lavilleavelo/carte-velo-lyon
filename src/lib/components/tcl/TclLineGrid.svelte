<script module lang="ts">
	export function shortcutClass(active: boolean) {
		return [
			'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
			active
				? 'border-brand-navy bg-brand-navy/5 text-brand-navy'
				: 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50',
		];
	}
</script>

<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import type { Snippet } from 'svelte';
	import { containsFilter } from './search';

	interface Props {
		groups: { label: string; lines: string[] }[];
		selected: string[] | null;
		colors: Record<string, { color: string; text: string } | undefined>;
		onToggle: (line: string) => void;
		input?: HTMLInputElement | null;
		top?: Snippet;
		scroll?: boolean;
		onSearchFocus?: () => void;
	}

	let {
		groups,
		selected,
		colors,
		onToggle,
		input = $bindable(null),
		top,
		scroll = false,
		onSearchFocus,
	}: Props = $props();

	const FALLBACK = { color: '#6b7280', text: '#ffffff' };

	let query = $state('');

	const visibleGroups = $derived(
		groups
			.map((group) => ({
				...group,
				lines: group.lines.filter((line) => containsFilter(line, query) > 0),
			}))
			.filter((group) => group.lines.length > 0),
	);

	function onSearchKey(event: KeyboardEvent) {
		if (event.key !== 'Enter') {
			return;
		}
		event.preventDefault();
		const needle = query.trim().toUpperCase();
		const matches = visibleGroups.flatMap((group) => group.lines);
		const target = matches.find((line) => line === needle) ?? matches[0];
		if (needle && target) {
			if (!selected?.includes(target)) {
				onToggle(target);
			}
			query = '';
		}
	}
</script>

<div class={['flex flex-col', scroll && 'min-h-0']}>
	<label class="flex h-10 shrink-0 items-center gap-2 border-b border-gray-200 px-3">
		<Search class="size-4 shrink-0 text-gray-400" />
		<input
			bind:this={input}
			bind:value={query}
			type="search"
			class="w-full min-w-0 border-0 bg-transparent p-0 text-base text-gray-900 outline-none placeholder:text-gray-400 focus:ring-0 sm:text-sm"
			placeholder="Rechercher une ligne (C13, T1, 86…)"
			aria-label="Rechercher une ligne"
			autocomplete="off"
			enterkeyhint="done"
			onkeydown={onSearchKey}
			onfocus={onSearchFocus}
		/>
	</label>
	<div class={['space-y-3 p-2.5', scroll && 'min-h-0 flex-1 overflow-y-auto overscroll-contain']}>
		{#if top && !query.trim()}
			{@render top()}
		{/if}
		{#each visibleGroups as group (group.label)}
			<div>
				<h3 class="mb-1.5 text-xs font-medium text-gray-500">{group.label}</h3>
				<div class="flex flex-wrap gap-1.5">
					{#each group.lines as line (line)}
						{@const on = selected?.includes(line) ?? false}
						{@const tone = colors[line] ?? FALLBACK}
						<button
							type="button"
							class={[
								'inline-flex h-8 min-w-11 items-center justify-center gap-1.5 rounded-md border px-2 text-sm font-bold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-1 focus-visible:outline-none pointer-coarse:h-9',
								on ? 'shadow-sm' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50',
							]}
							style:background={on ? tone.color : null}
							style:border-color={on ? tone.color : null}
							style:color={on ? tone.text : null}
							aria-pressed={on}
							onclick={() => onToggle(line)}
						>
							{#if !on}
								<span class="size-2 shrink-0 rounded-full" style:background={tone.color}></span>
							{/if}
							{line}
						</button>
					{/each}
				</div>
			</div>
		{:else}
			<p class="py-4 text-center text-sm text-gray-600">Aucune ligne trouvée.</p>
		{/each}
	</div>
</div>
