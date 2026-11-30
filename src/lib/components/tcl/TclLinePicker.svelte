<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { containsFilter } from './search';

	interface Props {
		groups: { label: string; lines: string[] }[];
		grenette: string[];
		selected: string[] | null;
		colors: Record<string, { color: string; text: string } | undefined>;
		onChange: (lines: string[] | null) => void;
	}

	let { groups, grenette, selected, colors, onChange }: Props = $props();

	const FALLBACK = { color: '#6b7280', text: '#ffffff' };
	const pickerId = $props.id();

	let open = $state(false);
	let query = $state('');
	let input = $state<HTMLInputElement | null>(null);

	const order = $derived(groups.flatMap((group) => group.lines));
	const isGrenette = $derived(
		selected !== null &&
			selected.length === grenette.length &&
			selected.every((line) => grenette.includes(line)),
	);
	const custom = $derived(selected !== null && !isGrenette);
	const visibleGroups = $derived(
		groups
			.map((group) => ({
				...group,
				lines: group.lines.filter((line) => containsFilter(line, query) > 0),
			}))
			.filter((group) => group.lines.length > 0),
	);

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
		query = '';
		if (open && matchMedia('(pointer: fine)').matches) {
			await tick();
			input?.focus();
		}
	}

	function onSearchKey(event: KeyboardEvent) {
		if (event.key !== 'Enter') {
			return;
		}
		event.preventDefault();
		const needle = query.trim().toUpperCase();
		const matches = visibleGroups.flatMap((group) => group.lines);
		const target = matches.find((line) => line === needle) ?? matches[0];
		if (needle && target) {
			toggle(target);
			query = '';
		}
	}

	function chip(active: boolean) {
		return [
			'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
			active
				? 'border-brand-navy bg-brand-navy/5 text-brand-navy'
				: 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50',
		];
	}
</script>

<div class="space-y-2">
	<div class="flex flex-wrap items-center gap-1.5">
		<button
			type="button"
			class={chip(selected === null)}
			aria-pressed={selected === null}
			onclick={() => onChange(null)}
		>
			Tout le réseau
		</button>
		<button
			type="button"
			class={chip(isGrenette)}
			aria-pressed={isGrenette}
			title={`Lignes de la rue Grenette : ${grenette.join(', ')}`}
			onclick={() => change([...grenette])}
		>
			Rue Grenette
		</button>
		<button
			type="button"
			class={chip(custom)}
			aria-expanded={open}
			aria-controls={pickerId}
			onclick={toggleOpen}
		>
			Choisir des lignes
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
			<label class="flex h-10 items-center gap-2 border-b border-gray-200 px-3">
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
				/>
			</label>
			<div class="space-y-3 p-2.5">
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
									onclick={() => toggle(line)}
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
	{/if}
</div>
