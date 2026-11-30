<script lang="ts">
	import * as Popover from '$lib/components/ui/popover/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import X from '@lucide/svelte/icons/x';
	import { afterNavigate } from '$app/navigation';
	import { tick } from 'svelte';
	import TclLineGrid, { shortcutClass } from './TclLineGrid.svelte';

	interface Props {
		groups: { label: string; lines: string[] }[];
		grenette: string[];
		selected: string[] | null;
		colors: Record<string, { color: string; text: string } | undefined>;
		grenetteOnly?: boolean;
	}

	let { groups, grenette, selected, colors, grenetteOnly = false }: Props = $props();

	const SUBMIT_DELAY_MS = 500;

	let open = $state(false);
	let chosen = $state<{ lines: string[] | null } | null>(null);
	let anchor = $state<HTMLSpanElement | null>(null);
	let input = $state<HTMLInputElement | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;

	const current = $derived(chosen ? chosen.lines : selected);
	const empty = $derived(current !== null && current.length === 0);
	const submitted = $derived(empty ? selected : current);
	const shownGroups = $derived(
		grenetteOnly ? [{ label: 'Lignes de la rue Grenette', lines: grenette }] : groups,
	);
	const order = $derived(shownGroups.flatMap((group) => group.lines));

	afterNavigate(() => {
		if (timer === undefined && !empty) {
			chosen = null;
		}
	});

	function sameLines(a: string[] | null, b: string[] | null): boolean {
		if (a === null || b === null) {
			return a === b;
		}
		return a.length === b.length && a.every((line) => b.includes(line));
	}

	const summary = $derived.by(() => {
		if (current === null) {
			return 'Tout le réseau';
		}
		if (sameLines(current, grenette)) {
			return `Rue Grenette (${grenette.join(', ')})`;
		}
		if (current.length === 0) {
			return 'Aucune ligne';
		}
		return current.length <= 4
			? current.join(', ')
			: `${current.slice(0, 3).join(', ')} et ${current.length - 3} autres`;
	});

	function choose(lines: string[] | null) {
		const wanted = new Set(lines ?? []);
		const next = lines === null ? null : order.filter((line) => wanted.has(line));
		chosen = { lines: next };
		clearTimeout(timer);
		timer = next !== null && next.length === 0 ? undefined : setTimeout(submit, SUBMIT_DELAY_MS);
	}

	function onOpenChange(value: boolean) {
		if (!value && empty) {
			chosen = null;
		}
	}

	function submit() {
		timer = undefined;
		if (chosen && sameLines(chosen.lines, selected)) {
			chosen = null;
			return;
		}
		anchor?.closest('form')?.requestSubmit();
	}

	function toggle(line: string) {
		const base = current ?? [];
		choose(base.includes(line) ? base.filter((item) => item !== line) : [...base, line]);
	}

	async function focusSearch(event: Event) {
		event.preventDefault();
		if (matchMedia('(pointer: fine)').matches) {
			await tick();
			input?.focus();
		}
	}
</script>

<span bind:this={anchor} class="contents">
	{#if submitted === null}
		<input type="hidden" name="ligne" value="reseau" />
	{:else}
		{#each submitted as line (line)}
			<input type="hidden" name="ligne" value={line} />
		{/each}
	{/if}
</span>

<Popover.Root bind:open {onOpenChange}>
	<Popover.Trigger
		class="inline-flex h-9 max-w-full items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-left text-sm text-gray-900 hover:bg-gray-50 sm:max-w-[22rem]"
	>
		<span class="text-gray-600">Lignes</span>
		<span class="truncate font-medium">{summary}</span>
		<ChevronDown class="size-4 shrink-0 text-gray-500" />
	</Popover.Trigger>
	<Popover.Content
		class="z-50 flex max-h-[min(28rem,var(--bits-popover-content-available-height))] w-80 max-w-[calc(100vw-1rem)] flex-col overflow-hidden border border-gray-200 bg-white p-0 shadow-lg"
		align="start"
		collisionPadding={8}
		onOpenAutoFocus={focusSearch}
	>
		<TclLineGrid
			groups={shownGroups}
			selected={current}
			{colors}
			onToggle={toggle}
			bind:input
			scroll
		>
			{#snippet top()}
				<div>
					<h3 class="mb-1.5 text-xs font-medium text-gray-500">Raccourcis</h3>
					<div class="flex flex-wrap gap-1.5">
						<button
							type="button"
							class={shortcutClass(sameLines(current, grenette))}
							aria-pressed={sameLines(current, grenette)}
							title={`Lignes de la rue Grenette : ${grenette.join(', ')}`}
							onclick={() => choose([...grenette])}
						>
							Rue Grenette
						</button>
						{#if !grenetteOnly}
							<button
								type="button"
								class={shortcutClass(current === null)}
								aria-pressed={current === null}
								onclick={() => choose(null)}
							>
								Tout le réseau
							</button>
						{/if}
						{#if empty}
							<span class="inline-flex h-8 items-center px-1 text-xs text-gray-600">
								Choisissez une ou plusieurs lignes.
							</span>
						{:else}
							<button
								type="button"
								class={[shortcutClass(false), 'disabled:pointer-events-none disabled:opacity-40']}
								disabled={current === null}
								onclick={() => choose([])}
							>
								<X class="size-3.5" />
								Tout désélectionner
							</button>
						{/if}
					</div>
				</div>
			{/snippet}
		</TclLineGrid>
	</Popover.Content>
</Popover.Root>
