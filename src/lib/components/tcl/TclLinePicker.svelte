<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import TclLineGrid, { shortcutClass } from './TclLineGrid.svelte';

	interface Props {
		groups: { label: string; lines: string[] }[];
		grenette: string[];
		selected: string[] | null;
		colors: Record<string, { color: string; text: string } | undefined>;
		onChange: (lines: string[] | null) => void;
		onSearchFocus?: () => void;
	}

	let { groups, grenette, selected, colors, onChange, onSearchFocus }: Props = $props();

	const FALLBACK = { color: '#6b7280', text: '#ffffff' };
	const pickerId = $props.id();

	let open = $state(false);
	let input = $state<HTMLInputElement | null>(null);

	const order = $derived(groups.flatMap((group) => group.lines));
	const isGrenette = $derived(
		selected !== null &&
			selected.length === grenette.length &&
			selected.every((line) => grenette.includes(line)),
	);
	const custom = $derived(selected !== null && !isGrenette);

	function change(lines: string[]) {
		const wanted = new Set(lines);
		const next = [
			...order.filter((line) => wanted.has(line)),
			...lines.filter((line) => !order.includes(line)),
		];
		onChange(next.length === 0 ? null : next);
	}

	function toggle(line: string) {
		const base = selected ?? [];
		change(base.includes(line) ? base.filter((item) => item !== line) : [...base, line]);
	}

	async function toggleOpen() {
		open = !open;
		if (open && matchMedia('(pointer: fine)').matches) {
			await tick();
			input?.focus();
		}
	}
</script>

<div class="space-y-2">
	<div class="flex flex-wrap items-center gap-1.5">
		<button
			type="button"
			class={shortcutClass(selected === null)}
			aria-pressed={selected === null}
			onclick={() => onChange(null)}
		>
			Tout le réseau
		</button>
		<button
			type="button"
			class={shortcutClass(isGrenette)}
			aria-pressed={isGrenette}
			title={`Lignes de la rue Grenette : ${grenette.join(', ')}`}
			onclick={() => change([...grenette])}
		>
			Rue Grenette
		</button>
		<button
			type="button"
			class={shortcutClass(custom)}
			aria-expanded={open}
			aria-controls={pickerId}
			onclick={toggleOpen}
		>
			Choisir des lignes
			{#if custom}
				<span
					class="rounded-full bg-brand-navy px-1.5 text-xs leading-5 font-semibold text-white tabular-nums"
					>{selected?.length}</span
				>
			{/if}
			<ChevronDown class={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
		</button>
	</div>

	{#if selected !== null && !open}
		<ul class="flex flex-wrap gap-1.5" aria-label="Lignes affichées">
			{#each selected as line (line)}
				{@const tone = colors[line] ?? FALLBACK}
				<li>
					<button
						type="button"
						class="inline-flex h-7 items-center gap-1 rounded pr-1.5 pl-2 text-xs font-bold whitespace-nowrap inset-ring inset-ring-black/10 hover:brightness-110 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-1 focus-visible:outline-none pointer-coarse:h-8"
						style:background={tone.color}
						style:color={tone.text}
						aria-label={`Retirer la ligne ${line}`}
						title={`Retirer la ligne ${line}`}
						onclick={() => toggle(line)}
					>
						{line}
						<X class="size-3.5" />
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	{#if open}
		<div id={pickerId} class="rounded-lg border border-gray-200 bg-white">
			<TclLineGrid {groups} {selected} {colors} onToggle={toggle} {onSearchFocus} bind:input />
		</div>
	{/if}
</div>
