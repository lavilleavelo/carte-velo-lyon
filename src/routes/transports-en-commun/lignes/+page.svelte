<script lang="ts">
	import TclLineBadge from '$lib/components/tcl/TclLineBadge.svelte';
	import { containsFilter } from '$lib/components/tcl/search';
	import Search from '@lucide/svelte/icons/search';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let search = $state('');

	const groups = $derived(
		data.groups
			.map((group) => ({
				...group,
				lines: group.lines.filter(
					(line) => containsFilter(line.line, search, [line.label, line.name]) === 1,
				),
			}))
			.filter((group) => group.lines.length > 0),
	);
	const total = $derived(data.groups.reduce((sum, group) => sum + group.lines.length, 0));
</script>

{#snippet lineList(lines: (typeof data.groups)[number]['lines'])}
	<ul class="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
		{#each lines as line (line.line)}
			<li>
				<a
					href={resolve('/transports-en-commun/lignes/[ligne]', { ligne: line.line })}
					class="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-gray-800 hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
				>
					<TclLineBadge
						line={line.line}
						label={line.label}
						color={line.color}
						text={line.text}
						class="min-w-11 px-1.5 py-0.5 text-xs"
					/>
					<span class="min-w-0 sm:truncate">{line.name}</span>
				</a>
			</li>
		{/each}
	</ul>
{/snippet}

<div class="py-4 md:py-6">
	<header
		class="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 rounded-2xl bg-brand-navy px-5 py-4 text-white shadow-lg md:px-8 md:py-5"
	>
		<div class="min-w-0">
			<h1 class="text-2xl font-bold md:text-3xl">Lignes TCL</h1>
			<p class="mt-1 text-sm text-white/90">
				Une fiche par ligne : parcours, arrêts, horaires prévus, véhicules en circulation et retards
				mesurés.
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<a
				href={resolve('/transports-en-commun/suivi-retard')}
				class="inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20"
				>Suivi des retards →</a
			>
			<a
				href={resolve('/transports-en-commun')}
				class="inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20"
				>Carte en direct →</a
			>
			<a
				href={resolve('/transports-en-commun/vehicules')}
				class="inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20"
				>Véhicules →</a
			>
		</div>
	</header>

	{#if total === 0}
		<p class="text-sm text-gray-600">
			La liste des lignes n’est pas encore chargée. Réessayez dans quelques minutes.
		</p>
	{:else}
		<label class="relative mb-6 block max-w-md">
			<span class="sr-only">Rechercher une ligne ou un terminus</span>
			<Search
				class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-gray-500"
			/>
			<input
				type="search"
				bind:value={search}
				placeholder="Ligne ou terminus (C13, T1, Perrache…)"
				class="h-10 w-full rounded-lg border border-gray-300 bg-white pr-3 pl-9 text-sm text-gray-900 placeholder:text-gray-500 focus:border-brand-navy focus:ring-brand-navy"
			/>
		</label>

		{#each groups as group (group.kind)}
			<section class="mb-8">
				{#if group.kind === 'school' && search.trim() === ''}
					<details class="group">
						<summary
							class="cursor-pointer list-none text-lg font-bold text-gray-900 marker:hidden md:text-xl"
						>
							<span class="mr-1 inline-block transition-transform group-open:rotate-90">›</span>
							{group.label}
							<span class="text-sm font-normal text-gray-500">({group.lines.length})</span>
						</summary>
						<div class="mt-3">
							{@render lineList(group.lines)}
						</div>
					</details>
				{:else}
					<h2 class="mb-3 text-lg font-bold text-gray-900 md:text-xl">
						{group.label}
						<span class="text-sm font-normal text-gray-500">({group.lines.length})</span>
					</h2>
					{@render lineList(group.lines)}
				{/if}
			</section>
		{:else}
			<p class="text-sm text-gray-600">Aucune ligne ne correspond à «&nbsp;{search}&nbsp;».</p>
		{/each}
	{/if}
</div>
