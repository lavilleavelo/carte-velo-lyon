<script lang="ts">
	import * as Popover from '$lib/components/ui/popover/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { tick } from 'svelte';

	const FIELDS = ['ref_du', 'ref_au', 'cmp_du', 'cmp_au'] as const;
	type Field = (typeof FIELDS)[number];
	type Pinned = Record<Field, string | null>;

	interface Props {
		ranges: Record<'before' | 'after', { from: string; to: string }>;
		pinned: Pinned;
		hasAfter: boolean;
		colors: Record<'before' | 'after', string>;
	}

	let { ranges, pinned, hasAfter, colors }: Props = $props();

	const PERIODS = [
		{ key: 'before', label: 'Avant', detail: 'période de référence', from: 'ref_du', to: 'ref_au' },
		{ key: 'after', label: 'Après', detail: 'période comparée', from: 'cmp_du', to: 'cmp_au' },
	] as const;

	const dayFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		timeZone: 'Europe/Paris',
	});

	let open = $state(false);
	let editing = $state(false);
	let draft = $state<Pinned>({ ref_du: null, ref_au: null, cmp_du: null, cmp_au: null });
	let anchor = $state<HTMLSpanElement | null>(null);

	const current = $derived(editing ? draft : pinned);
	const shown = $derived<Record<Field, string>>({
		ref_du: ranges.before.from,
		ref_au: ranges.before.to,
		cmp_du: ranges.after.from,
		cmp_au: ranges.after.to,
	});

	function short(day: string): string {
		return dayFormat.format(new Date(`${day}T12:00:00`));
	}

	const summary = $derived({
		before: `${short(ranges.before.from)} – ${short(ranges.before.to)}`,
		after: hasAfter
			? `${short(ranges.after.from)} – ${short(ranges.after.to)}`
			: `dès le ${short(ranges.after.from)}`,
	});

	function changed(): boolean {
		return FIELDS.some((field) => draft[field] !== pinned[field]);
	}

	async function apply() {
		open = false;
		if (changed()) {
			await tick();
			anchor?.closest('form')?.requestSubmit();
		}
		editing = false;
	}

	function reset() {
		draft = { ref_du: null, ref_au: null, cmp_du: null, cmp_au: null };
		apply();
	}

	function onOpenChange(value: boolean) {
		if (value) {
			draft = { ...pinned };
			editing = true;
		} else {
			apply();
		}
	}
</script>

<span bind:this={anchor} class="contents">
	{#each FIELDS as field (field)}
		{#if current[field]}
			<input type="hidden" name={field} value={current[field]} />
		{/if}
	{/each}
</span>

<Popover.Root bind:open {onOpenChange}>
	<Popover.Trigger
		class="inline-flex min-h-9 max-w-full items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-1 text-left text-sm text-gray-900 hover:bg-gray-50"
		aria-label="Périodes comparées"
	>
		<span class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
			{#each PERIODS as period (period.key)}
				<span class="inline-flex items-center gap-1.5 whitespace-nowrap">
					<span class="size-2.5 rounded-[2px]" style:background={colors[period.key]}></span>
					<span class="text-gray-600">{period.label}</span>
					<span class="font-medium">{summary[period.key]}</span>
				</span>
			{/each}
		</span>
		<ChevronDown class="size-4 shrink-0 text-gray-500" />
	</Popover.Trigger>
	<Popover.Content class="z-50 w-80 border border-gray-200 bg-white p-0 shadow-lg" align="start">
		<div class="space-y-4 p-4">
			{#each PERIODS as period (period.key)}
				<fieldset>
					<legend class="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-gray-900">
						<span class="size-2.5 rounded-[2px]" style:background={colors[period.key]}></span>
						{period.label}
						<span class="font-normal text-gray-500">({period.detail})</span>
					</legend>
					<div class="flex items-center gap-2 text-sm text-gray-700">
						<label class="sr-only" for={`tcl-${period.from}`}>{period.label}, du</label>
						<input
							id={`tcl-${period.from}`}
							type="date"
							class="h-9 min-w-0 flex-1 rounded-md border-gray-300 px-2 py-1 text-sm"
							value={draft[period.from] ?? shown[period.from]}
							onchange={(event) => (draft[period.from] = event.currentTarget.value || null)}
						/>
						au
						<label class="sr-only" for={`tcl-${period.to}`}>{period.label}, au</label>
						<input
							id={`tcl-${period.to}`}
							type="date"
							class="h-9 min-w-0 flex-1 rounded-md border-gray-300 px-2 py-1 text-sm"
							value={draft[period.to] ?? shown[period.to]}
							onchange={(event) => (draft[period.to] = event.currentTarget.value || null)}
						/>
					</div>
				</fieldset>
			{/each}
			<p class="text-xs leading-relaxed text-gray-500">
				Évitez les semaines exceptionnelles (Fête des Lumières, vacances) pour une comparaison
				juste.
			</p>
		</div>
		<div class="flex items-center justify-between gap-2 border-t border-gray-200 p-2">
			<button
				type="button"
				class="rounded-md px-2 py-1 text-sm text-gray-600 hover:bg-gray-100"
				onclick={reset}
			>
				Dates par défaut
			</button>
			<button
				type="button"
				class="rounded-md bg-brand-navy px-3 py-1 text-sm text-white"
				onclick={apply}
			>
				Appliquer
			</button>
		</div>
	</Popover.Content>
</Popover.Root>
