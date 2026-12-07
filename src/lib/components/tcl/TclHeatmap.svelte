<script lang="ts" module>
	export const UNPLANNED_BACKGROUND =
		'repeating-linear-gradient(45deg, #d1d5db 0 1.5px, #f9fafb 1.5px 5px)';

	const VALUES_KEY = 'tcl-heatmap-values';
	const cellValues = $state({ shown: false, loaded: false });

	function luminance(hex: string): number {
		const match = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
		if (!match) {
			return 1;
		}
		const [r, g, b] = match.slice(1).map((part) => Number.parseInt(part, 16) / 255);
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	}
</script>

<script lang="ts" generics="Cell extends { n: number; median: number | null; p90: number | null }">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';

	type ProfileSeries = {
		key: string;
		label: string;
		shortLabel?: string;
		color: string;
		values: (number | null)[];
	};

	interface Props {
		rows: { day: string; hours: (Cell | null)[]; planned?: number[] | null }[];
		metric: 'median' | 'p90';
		bins: { min: number; color: string; label: string }[];
		neutralColor: string;
		dividerDay?: string;
		formatDay: (day: string) => string;
		formatDayShort?: (day: string) => string;
		formatValue: (minutes: number) => string;
		legend?: Snippet;
		profile?: { title: string; series: ProfileSeries[] };
		metricLabels?: Record<'median' | 'p90', string>;
		cellDetail?: (cell: Cell) => string;
		colorValue?: (cell: Cell) => number | null;
		faint?: (cell: Cell) => boolean;
		formatCell?: (value: number) => string;
	}

	let {
		rows,
		metric,
		bins,
		neutralColor,
		dividerDay,
		formatDay,
		formatDayShort = formatDay,
		formatValue,
		legend,
		profile,
		metricLabels = { median: 'retard habituel', p90: 'gros retards' },
		cellDetail,
		colorValue = (cell) => cell[metric],
		faint = () => false,
		formatCell,
	}: Props = $props();

	$effect(() => {
		if (!cellValues.loaded) {
			cellValues.shown = localStorage.getItem(VALUES_KEY) === '1';
			cellValues.loaded = true;
		}
	});

	function toggleValues(shown: boolean) {
		cellValues.shown = shown;
		localStorage.setItem(VALUES_KEY, shown ? '1' : '0');
	}

	function describe(cell: Cell): string {
		return cellDetail
			? cellDetail(cell)
			: `retard habituel ${formatValue(cell.median ?? 0)}, 1 véhicule sur 10 au-delà de ${formatValue(cell.p90 ?? 0)} (${cell.n.toLocaleString('fr-FR')} positions)`;
	}

	const CHART_HEIGHT = 150;
	const CHART_PADDING = 8;

	const wide = new MediaQuery('min-width: 40rem');
	const pointRadius = $derived(wide.current ? 4 : 2.5);

	type Target = { day: string | null; hour: number };

	let hovered = $state<Target | null>(null);
	let pinned = $state<Target | null>(null);

	const shown = $derived(hovered ?? pinned);

	function pin(target: Target) {
		pinned = pinned?.day === target.day && pinned?.hour === target.hour ? null : target;
	}

	const hours = $derived(
		[...Array.from({ length: 19 }, (_, index) => index + 5), 0, 1, 2, 3, 4].filter(
			(hour) => hour >= 5 || rows.some((row) => (row.hours[hour]?.n ?? 0) > 0),
		),
	);

	const shownRow = $derived(
		shown?.day ? (rows.find((row) => row.day === shown.day) ?? null) : null,
	);
	const shownCell = $derived(shown && shownRow ? (shownRow.hours[shown.hour] ?? null) : null);
	const shownUnplanned = $derived(
		shown !== null && shownCell === null && shownRow?.planned?.[shown.hour] === 0,
	);
	const activeIndex = $derived(shown ? hours.indexOf(shown.hour) : -1);

	const profileSeries = $derived(
		(profile?.series ?? []).filter((item) => hours.some((hour) => item.values[hour] != null)),
	);
	const yTicks = $derived(
		niceTicks(
			Math.max(0, ...profileSeries.flatMap((item) => hours.map((hour) => item.values[hour] ?? 0))),
		),
	);
	const yTop = $derived(yTicks[yTicks.length - 1]);

	function niceTicks(max: number): number[] {
		if (max <= 0) {
			return [0, 1];
		}
		const raw = max / 4;
		const power = 10 ** Math.floor(Math.log10(raw));
		const step = [1, 2, 5, 10].map((factor) => factor * power).find((value) => value >= raw)!;
		return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, index) => index * step);
	}

	function y(value: number): number {
		return CHART_PADDING + (1 - value / yTop) * (CHART_HEIGHT - 2 * CHART_PADDING);
	}

	function x(index: number): string {
		return `${((index + 0.5) / hours.length) * 100}%`;
	}

	function lowerFirst(text: string): string {
		return text.charAt(0).toLocaleLowerCase('fr-FR') + text.slice(1);
	}

	function hourRange(hour: number): string {
		return `de ${hour} h à ${(hour + 1) % 24} h`;
	}

	function fill(value: number): string {
		let result = neutralColor;
		for (const bin of bins) {
			if (value >= bin.min) {
				result = bin.color;
			}
		}
		return result;
	}

	function color(cell: Cell): string {
		const value = colorValue(cell);
		if (value === null) {
			return 'transparent';
		}
		const result = fill(value);
		return faint(cell)
			? `repeating-linear-gradient(135deg, ${result} 0 3px, #fff 3px 5px)`
			: result;
	}

	function textClass(cell: Cell, value: number): string {
		if (faint(cell)) {
			return 'text-gray-900 [text-shadow:0_0_2px_#fff,0_0_2px_#fff]';
		}
		return luminance(fill(value)) < 0.5 ? 'text-white' : 'text-gray-900';
	}
</script>

{#snippet hourLabels()}
	<div></div>
	{#each hours as hour, index (hour)}
		<div
			class={[
				'flex justify-center tabular-nums',
				shown?.hour === hour ? 'font-semibold text-gray-900' : 'text-gray-500',
				shown?.hour !== hour &&
					(hour % 3 !== 0 || Math.abs(index - activeIndex) === 1) &&
					'max-sm:invisible',
			]}
		>
			{hour}
		</div>
	{/each}
{/snippet}

{#if rows.every((row) => row.hours.every((value) => (value?.n ?? 0) === 0))}
	<p class="p-6 text-sm text-gray-500">Aucune donnée pour l'instant.</p>
{:else}
	<div
		class="relative grid gap-px text-xs sm:gap-[2px]"
		style:grid-template-columns="auto repeat({hours.length}, minmax(0, 1fr))"
	>
		{@render hourLabels()}
		{#each rows as row (row.day)}
			<div
				class={[
					'flex items-center pr-1.5 whitespace-nowrap text-gray-700 sm:pr-2',
					row.day === dividerDay && 'border-t-2 border-gray-500 font-semibold',
				]}
			>
				<span class="sm:hidden">{formatDayShort(row.day)}</span>
				<span class="max-sm:hidden">{formatDay(row.day)}</span>
			</div>
			{#each hours as hour (hour)}
				{@const value = row.hours[hour]}
				{#if value}
					{@const shade = colorValue(value)}
					<button
						type="button"
						class={[
							'flex h-5 cursor-pointer items-center justify-center rounded-[2px] focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none sm:h-6',
							shown?.day === row.day && shown?.hour === hour && 'ring-2 ring-gray-900',
						]}
						style:background={color(value)}
						aria-label={`${formatDay(row.day)}, ${hour} h : ${describe(value)}`}
						aria-pressed={pinned?.day === row.day && pinned?.hour === hour}
						onmouseenter={() => (hovered = { day: row.day, hour })}
						onmouseleave={() => (hovered = null)}
						onclick={() => pin({ day: row.day, hour })}
					>
						{#if formatCell && cellValues.shown && shade !== null}
							<span
								class={[
									'text-[10px] leading-none font-medium tabular-nums max-sm:hidden lg:text-[11px]',
									textClass(value, shade),
								]}
								aria-hidden="true"
							>
								{formatCell(shade)}
							</span>
						{/if}
					</button>
				{:else if row.planned?.[hour] === 0}
					<button
						type="button"
						class={[
							'h-5 cursor-pointer rounded-[2px] focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none sm:h-6',
							shown?.day === row.day && shown?.hour === hour && 'ring-2 ring-gray-900',
						]}
						style:background={UNPLANNED_BACKGROUND}
						aria-label={`${formatDay(row.day)}, ${hour} h : aucun passage prévu`}
						aria-pressed={pinned?.day === row.day && pinned?.hour === hour}
						onmouseenter={() => (hovered = { day: row.day, hour })}
						onmouseleave={() => (hovered = null)}
						onclick={() => pin({ day: row.day, hour })}
					></button>
				{:else}
					<div class="h-5 rounded-[2px] bg-gray-50 sm:h-6"></div>
				{/if}
			{/each}
		{/each}
		{#if shown && shown.day === null && activeIndex >= 0}
			<div
				class="pointer-events-none absolute inset-0 rounded-[3px] ring-2 ring-gray-900"
				style:grid-column="{activeIndex + 2} / span 1"
				style:grid-row="2 / span {rows.length}"
			></div>
		{/if}
		{#if legend || formatCell}
			<div class="col-span-full flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
				{#if legend}
					<div class="min-w-0">{@render legend()}</div>
				{/if}
				{#if formatCell}
					<label
						class="mt-3 flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-gray-700 max-sm:hidden"
					>
						<input
							type="checkbox"
							class="accent-brand-navy"
							checked={cellValues.shown}
							onchange={(event) => toggleValues(event.currentTarget.checked)}
						/>
						Valeurs dans les cases
					</label>
				{/if}
			</div>
		{/if}
		{#if profile && profileSeries.length > 0}
			<div class="col-span-full mt-5 mb-1">
				<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
					<h3 class="text-sm font-semibold text-gray-900">{profile.title}</h3>
					{#each profileSeries as item (item.key)}
						<span class="inline-flex items-center gap-1.5 text-gray-700">
							<span class="size-2.5 shrink-0 rounded-[2px]" style:background={item.color}></span>
							{item.label}
						</span>
					{/each}
				</div>
			</div>
			<div class="relative" style:height="{CHART_HEIGHT}px">
				{#each yTicks as tick (tick)}
					<span
						class="absolute right-1.5 -translate-y-1/2 whitespace-nowrap text-gray-500 tabular-nums sm:right-2"
						style:top="{y(tick)}px"
					>
						{formatValue(tick)}
					</span>
				{/each}
			</div>
			<div class="relative" style:grid-column="2 / -1" style:height="{CHART_HEIGHT}px">
				<svg class="absolute inset-0 size-full overflow-visible" aria-hidden="true">
					{#each yTicks as tick (tick)}
						<line x1="0" x2="100%" y1={y(tick)} y2={y(tick)} class="stroke-gray-200" />
					{/each}
					{#if activeIndex >= 0}
						<rect
							x="{(activeIndex / hours.length) * 100}%"
							width="{100 / hours.length}%"
							y="0"
							height="100%"
							rx="3"
							class="fill-gray-900/8"
						/>
					{/if}
					{#each profileSeries as item (item.key)}
						{#each hours.slice(1) as hour, index (hour)}
							{@const from = item.values[hours[index]]}
							{@const to = item.values[hour]}
							{#if from != null && to != null}
								<line
									x1={x(index)}
									y1={y(from)}
									x2={x(index + 1)}
									y2={y(to)}
									stroke={item.color}
									stroke-width="2"
									stroke-linecap="round"
								/>
							{/if}
						{/each}
						{#each hours as hour, index (hour)}
							{@const value = item.values[hour]}
							{#if value != null}
								<circle
									cx={x(index)}
									cy={y(value)}
									r={index === activeIndex ? pointRadius + 1.5 : pointRadius}
									fill={item.color}
									class="stroke-white"
									stroke-width={index === activeIndex ? 2 : 0}
								/>
							{/if}
						{/each}
					{/each}
				</svg>
				<div
					class="absolute inset-0 grid"
					style:grid-template-columns="repeat({hours.length}, minmax(0, 1fr))"
				>
					{#each hours as hour (hour)}
						<button
							type="button"
							class="cursor-pointer rounded-[2px] focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
							aria-label={`${profile.title}, ${hourRange(hour)} : ${profileSeries
								.map((item) => `${item.label} ${formatValue(item.values[hour] ?? 0)}`)
								.join(', ')}`}
							aria-pressed={pinned?.day === null && pinned?.hour === hour}
							onmouseenter={() => (hovered = { day: null, hour })}
							onmouseleave={() => (hovered = null)}
							onclick={() => pin({ day: null, hour })}
						></button>
					{/each}
				</div>
			</div>
			{@render hourLabels()}
		{/if}
	</div>
	<p class="mt-2 min-h-8 text-xs text-gray-700 sm:min-h-5" aria-live="polite">
		{#if shown?.day && shownCell}
			<span class="font-medium">{formatDay(shown.day)}, {hourRange(shown.hour)}</span>
			: {describe(shownCell)}
		{:else if shown?.day && shownUnplanned}
			<span class="font-medium">{formatDay(shown.day)}, {hourRange(shown.hour)}</span>
			: aucun passage prévu par les horaires théoriques (déviation, début ou fin de service)
		{:else if shown && shown.day === null}
			<span class="font-medium">De {shown.hour} h à {(shown.hour + 1) % 24} h, tous les jours</span>
			: {metricLabels[metric]}
			{profileSeries
				.map((item) => {
					const value = item.values[shown.hour];
					const text = value === null || value === undefined ? '—' : formatValue(value);
					return profileSeries.length === 1
						? text
						: `${lowerFirst(item.shortLabel ?? item.label)} : ${text}`;
				})
				.join(' · ')}
		{:else}
			Survolez ou touchez une case ou la courbe pour voir le détail de l’heure.
		{/if}
	</p>
{/if}
