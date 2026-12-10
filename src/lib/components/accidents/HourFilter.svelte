<script lang="ts">
	import { GRAVITIES, HOURS, type Breakdown } from './types';

	let {
		histogram,
		max,
		gravitySet,
		from,
		to,
		active,
		onChange,
	}: {
		histogram: { hour: number; breakdown: Breakdown; total: number }[];
		max: number;
		gravitySet: Set<string>;
		from: number;
		to: number;
		active: boolean;
		onChange: (from: number, to: number) => void;
	} = $props();

	const numFmt = new Intl.NumberFormat('fr-FR');
	const HEIGHT = 48;
	const TICKS = [0, 6, 12, 18, 24];
	const PRESETS = [
		{ id: 'all', label: 'Tout', from: 0, to: 24 },
		{ id: 'day', label: 'Journée', from: 6, to: 22 },
		{ id: 'night', label: 'Nuit', from: 22, to: 6 },
	] as const;
	const selectClass =
		'rounded border border-gray-200 bg-white px-1 py-0.5 text-[11px] text-gray-700 tabular-nums focus:border-brand-navy focus:outline-none';

	let hovered = $state<number | null>(null);
	let dragStart = $state<number | null>(null);
	let dragEnd = $state<number | null>(null);
	let pointerHandled = false;
	let customRange = $state<string | null>(null);

	const rangeKey = $derived(`${from}-${to}`);
	const preset = $derived(
		active ? (PRESETS.find((p) => p.from === from && p.to === to)?.id ?? null) : 'all',
	);
	const mode = $derived(preset === null || customRange === rangeKey ? 'custom' : preset);

	function presetClass(pressed: boolean): string {
		return pressed
			? 'rounded bg-white px-1.5 py-0.5 font-semibold text-brand-navy shadow-sm'
			: 'rounded px-1.5 py-0.5 text-gray-500 hover:text-gray-800';
	}

	const shown = $derived.by(() => {
		if (dragStart === null || dragEnd === null) return { from, to };
		return { from: Math.min(dragStart, dragEnd), to: Math.max(dragStart, dragEnd) + 1 };
	});

	function isShown(h: number): boolean {
		const { from: a, to: b } = shown;
		return a < b ? h >= a && h < b : h >= a || h < b;
	}

	function select(a: number, b: number) {
		if (b - a === 1 && active && from === a && to === b) onChange(0, 24);
		else onChange(a, b);
	}

	function endDrag() {
		if (dragStart === null || dragEnd === null) return;
		const range = shown;
		dragStart = null;
		dragEnd = null;
		select(range.from, range.to);
	}
</script>

<svelte:window onpointerup={endDrag} />

<div class="mt-3 border-t border-gray-100 pt-3">
	<div class="mb-2 flex items-center justify-between gap-2">
		<span class="flex items-center gap-1 text-xs font-medium text-gray-600 uppercase">
			Heure
			{#if active}
				<span
					class="ml-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-brand-navy"
					title="Filtre actif"
					aria-label="Filtre actif"
				></span>
			{/if}
		</span>
		<div
			class="inline-flex rounded-md bg-gray-100 p-0.5 text-[10px]"
			role="group"
			aria-label="Plage horaire"
		>
			{#each PRESETS as p (p.id)}
				<button
					type="button"
					class={presetClass(mode === p.id)}
					aria-pressed={mode === p.id}
					title={p.id === 'all' ? 'Toute la journée' : `${p.from} h – ${p.to} h`}
					onclick={() => {
						customRange = null;
						onChange(p.from, p.to);
					}}
				>
					{p.label}
				</button>
			{/each}
			<button
				type="button"
				class={presetClass(mode === 'custom')}
				aria-pressed={mode === 'custom'}
				title="Choisir une plage horaire"
				onclick={() => (customRange = rangeKey)}
			>
				Perso
			</button>
		</div>
	</div>
	<div
		class="flex touch-pan-y items-end gap-px select-none"
		style="height: {HEIGHT}px;"
		role="group"
		aria-label="Histogramme des victimes par heure de la journée"
		onmouseleave={() => (hovered = null)}
	>
		{#each histogram as { hour, breakdown, total } (hour)}
			<button
				type="button"
				class="relative flex h-full flex-1 flex-col-reverse rounded-t-sm transition-opacity hover:!opacity-100"
				style="opacity: {isShown(hour) ? 1 : 0.25}; min-width: 0;"
				title={`${hour} h – ${hour + 1} h : ${numFmt.format(total)} victime${total > 1 ? 's' : ''}`}
				aria-pressed={active && isShown(hour)}
				onpointerdown={(e) => {
					pointerHandled = e.pointerType === 'mouse';
					if (!pointerHandled) return;
					e.preventDefault();
					dragStart = hour;
					dragEnd = hour;
				}}
				onpointerenter={() => {
					hovered = hour;
					if (dragStart !== null) dragEnd = hour;
				}}
				onclick={() => {
					if (pointerHandled) {
						pointerHandled = false;
						return;
					}
					select(hour, hour + 1);
				}}
			>
				{#each GRAVITIES as g (g.id)}
					{@const c = gravitySet.has(g.id) ? breakdown[g.id] : 0}
					{#if c > 0}
						<div
							style="background-color: {g.color}; height: {(c / max) * HEIGHT}px; width: 100%;"
						></div>
					{/if}
				{/each}
				{#if total === 0}
					<div style="height: 1px; width: 100%; background: #e5e7eb;"></div>
				{/if}
			</button>
		{/each}
	</div>
	<div class="mt-1 flex items-baseline justify-between text-[10px] text-gray-400 tabular-nums">
		{#if hovered !== null}
			{@const hv = histogram[hovered]}
			<span>0 h</span>
			<span class="font-semibold text-gray-700">
				{hovered} h – {hovered + 1} h : {numFmt.format(hv?.total ?? 0)}
			</span>
			<span>24 h</span>
		{:else}
			{#each TICKS as t (t)}
				<span>{t} h</span>
			{/each}
		{/if}
	</div>
	{#if mode === 'custom'}
		<div class="mt-2 flex items-center justify-end gap-1 text-[11px] text-gray-500">
			<label class="flex items-center gap-1">
				de
				<select
					class={selectClass}
					value={String(from)}
					onchange={(e) => onChange(Number(e.currentTarget.value), to)}
				>
					{#each HOURS as h (h)}
						<option value={String(h)}>{h} h</option>
					{/each}
				</select>
			</label>
			<label class="flex items-center gap-1">
				à
				<select
					class={selectClass}
					value={String(to)}
					onchange={(e) => onChange(from, Number(e.currentTarget.value))}
				>
					{#each HOURS as h (h)}
						<option value={String(h + 1)}>{h + 1} h</option>
					{/each}
				</select>
			</label>
		</div>
	{/if}
</div>
