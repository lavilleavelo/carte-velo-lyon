<script lang="ts">
	import type { ChartGroup } from './chartGroups';
	import type { ChartReference } from './benchmark';

	type Level = { key: string; label: string; one: string; many: string; style: string };
	type Group = ChartGroup & { value: number; parts?: number[] };

	let {
		groups,
		total,
		noun = { one: 'victime', many: 'victimes' },
		groupTitle = 'groupe',
		levels = [],
		reference = null,
		fixedWidth,
		onMore,
	}: {
		groups: Group[];
		total: number;
		noun?: { one: string; many: string };
		groupTitle?: string;
		levels?: readonly Level[];
		reference?: ChartReference | null;
		fixedWidth?: number;
		onMore?: () => void;
	} = $props();

	const UNITS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
	const MAX_ROWS = 16;
	const LABEL_LEAD = 6;
	const RING_COLOR = '#111827';
	const RING_WIDTH = 2.25;
	const HOLLOW_WIDTH = 1.25;
	const SWATCH_COLOR = '#6b7280';
	const SWATCHES: Record<string, string> = {
		ring: `background:${SWATCH_COLOR};border:${RING_WIDTH}px solid ${RING_COLOR}`,
		solid: `background:${SWATCH_COLOR}`,
		faded: `background:${SWATCH_COLOR};opacity:0.35`,
		hollow: `border:${HOLLOW_WIDTH}px solid ${SWATCH_COLOR};opacity:0.7`,
	};
	const numFmt = new Intl.NumberFormat('fr-FR');
	const pctFmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

	let measured = $state(640);
	const width = $derived(fixedWidth ?? measured);
	let active = $state<string | null>(null);

	const compact = $derived(width < 480);
	const pitch = $derived(compact ? 11 : 14);
	const radius = $derived(compact ? 4 : 5);
	const fontSize = $derived(compact ? 10 : 11);
	const cols = $derived(Math.max(8, Math.floor(width / pitch)));
	const dotUnit = $derived(UNITS.find((u) => total / u <= cols * MAX_ROWS) ?? 1000);

	let context: CanvasRenderingContext2D | null | undefined;
	function textWidth(text: string, weight: number): number {
		if (typeof document === 'undefined') return text.length * fontSize * 0.62;
		context ??= document.createElement('canvas').getContext('2d');
		if (!context) return text.length * fontSize * 0.62;
		context.font = `${weight} ${fontSize}px ${getComputedStyle(document.body).fontFamily}`;
		return context.measureText(text).width;
	}

	function levelsOfDots(parts: number[] | undefined, value: number, n: number): number[] {
		if (!parts?.length || value <= 0) return [];
		const quotas = parts.map((count) => (count / value) * n);
		const dots = quotas.map(Math.floor);
		let left = n - dots.reduce((sum, d) => sum + d, 0);
		const order = quotas
			.map((quota, i) => ({ i, rest: quota - Math.floor(quota) }))
			.sort((a, b) => b.rest - a.rest || a.i - b.i);
		for (const { i } of order) {
			if (left <= 0) break;
			dots[i] += 1;
			left -= 1;
		}
		return dots.flatMap((count, i) => Array.from({ length: count }, () => i));
	}

	const layout = $derived.by(() => {
		const cells = new Map<number, string>();
		let col = 0;
		let row = 0;
		const placed = groups
			.filter((g) => g.value > 0)
			.map((g) => {
				const count = numFmt.format(g.value);
				const labelWidth = textWidth(g.label.toUpperCase(), 700) + textWidth(` ${count}`, 400);
				const cellsFor = (lead: number) =>
					Math.min(cols - 1, Math.ceil((labelWidth + lead + 8) / pitch));
				let lead = col > 0 ? LABEL_LEAD : 0;
				if (col > 0 && col + cellsFor(lead) + 1 > cols) {
					col = 0;
					row += 1;
					lead = 0;
				}
				const labelCells = cellsFor(lead);
				const at = { x: col * pitch + lead, y: row * pitch + pitch / 2 };
				for (let i = 0; i < labelCells; i++) cells.set(row * cols + col + i, g.key);
				col += labelCells;

				const dots: { id: number; cx: number; cy: number; style: string }[] = [];
				const n = Math.max(1, Math.round(g.value / dotUnit));
				const dotLevels = levelsOfDots(g.parts, g.value, n);
				for (let i = 0; i < n; i++) {
					if (col >= cols) {
						col = 0;
						row += 1;
					}
					cells.set(row * cols + col, g.key);
					dots.push({
						id: row * cols + col,
						cx: col * pitch + pitch / 2,
						cy: row * pitch + pitch / 2,
						style: levels[dotLevels[i]]?.style ?? 'solid',
					});
					col += 1;
				}
				return { ...g, count, at, dots };
			});
		return { groups: placed, cells, height: (row + 1) * pitch };
	});

	function readoutOf(key: string | null) {
		const group = key ? groups.find((g) => g.key === key) : null;
		if (!group) return { value: total, detail: 'au total' };
		const parts = levels
			.map((level, i) => ({ level, count: group.parts?.[i] ?? 0 }))
			.filter((part) => part.count > 0)
			.map(({ level, count }) => `${numFmt.format(count)} ${count > 1 ? level.many : level.one}`);
		const name = group.phrase ? `accident ${group.phrase}` : group.label;
		const local = `${name} · ${pctFmt.format((group.value / total) * 100)}\u00a0% du total`;
		const share = reference
			? `${local} · ${reference.label}\u00a0: ${elsewhere(group.key)}`
			: local;
		return {
			value: group.value,
			detail: parts.length ? `${share} · ${parts.join(', ')}` : share,
		};
	}
	const readout = $derived(readoutOf(active));

	const elsewhere = (key: string) =>
		`${pctFmt.format((reference?.shares.get(key) ?? 0) * 100)}\u00a0%`;

	const reading = $derived.by(() => {
		const top = groups.reduce<Group | null>((a, g) => (!a || g.value > a.value ? g : a), null);
		if (!top || total <= 0) return null;
		const unit = `${numFmt.format(dotUnit)} victime${dotUnit > 1 ? 's' : ''}`;
		const count = `${numFmt.format(top.value)} ${top.value > 1 ? noun.many : noun.one}`;
		const pct = pctFmt.format((top.value / total) * 100);
		const subject = top.phrase
			? `Les accidents ${top.phrase} comptent`
			: `Le ${groupTitle} «\u00a0${top.label}\u00a0» concerne`;
		const compared = reference ? `, contre ${elsewhere(top.key)} ${reference.place}` : '';
		const short = `Lecture\u00a0: chaque point représente ${unit}. ${subject} ${count} sur ${numFmt.format(total)}, soit ${pct}\u00a0%${compared}.`;
		const long = `${short} Dans chaque ${groupTitle}, les points vont du plus grave au moins grave.`;
		return { text: levels.length ? long : short, long };
	});

	function groupAt(event: PointerEvent | MouseEvent): string | null {
		const rect = (event.currentTarget as SVGElement).getBoundingClientRect();
		const col = Math.floor((event.clientX - rect.left) / pitch);
		const row = Math.floor((event.clientY - rect.top) / pitch);
		if (col < 0 || col >= cols || row < 0) return null;
		return layout.cells.get(row * cols + col) ?? null;
	}
</script>

{#snippet figure(item: { value: number; detail: string })}
	<span class="text-base font-semibold text-gray-900">{numFmt.format(item.value)}</span>
	{item.value > 1 ? noun.many : noun.one}
	<span class="text-gray-500">· {item.detail}</span>
{/snippet}

<div
	class="mb-2 flex gap-x-3 text-xs text-gray-600 {compact
		? 'flex-col'
		: 'items-center justify-between'}"
>
	<div class="grid min-h-10 items-center">
		{#if total > 0}
			<p class="col-start-1 row-start-1" aria-live="polite" data-export="readout">
				{@render figure(readout)}
			</p>
			{#if !fixedWidth}
				{#each groups as group (group.key)}
					<p class="invisible col-start-1 row-start-1" aria-hidden="true">
						{@render figure(readoutOf(group.key))}
					</p>
				{/each}
			{/if}
		{/if}
	</div>
	{#if total > 0}
		<p class="flex shrink-0 items-center gap-1.5 text-gray-500" data-export="key">
			<span class="inline-block size-2 rounded-full bg-gray-400"></span>
			1 point = {numFmt.format(dotUnit)} victime{dotUnit > 1 ? 's' : ''}
		</p>
	{/if}
</div>

<div
	class="mb-2 flex h-4 items-center gap-x-3 overflow-hidden text-xs whitespace-nowrap text-gray-500"
	data-export="legend"
>
	{#each levels as level (level.key)}
		<span class="flex items-center gap-1.5">
			<span class="box-border inline-block size-2.5 rounded-full" style={SWATCHES[level.style]}
			></span>
			{level.label}
		</span>
	{/each}
</div>

<div bind:clientWidth={measured}>
	{#if total > 0}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
		<svg
			{width}
			height={layout.height}
			viewBox="0 0 {width} {layout.height}"
			class="block touch-pan-y"
			role="img"
			aria-label={layout.groups.map((g) => `${g.label} : ${g.count}`).join(', ')}
			onpointermove={(e) => {
				if (e.pointerType === 'mouse') active = groupAt(e);
			}}
			onpointerleave={(e) => {
				if (e.pointerType === 'mouse') active = null;
			}}
			onclick={(e) => {
				const key = groupAt(e);
				active = key === active ? null : key;
			}}
		>
			{#each layout.groups as group (group.key)}
				<g
					opacity={active && active !== group.key ? 0.25 : 1}
					class="transition-opacity duration-150"
				>
					<text
						x={group.at.x}
						y={group.at.y}
						dominant-baseline="central"
						font-size={fontSize}
						class="fill-gray-900"
					>
						<tspan font-weight="700">{group.label.toUpperCase()}</tspan>
						<tspan class="fill-gray-600" dx="3">{group.count}</tspan>
					</text>
					{#each group.dots as dot (dot.id)}
						{#if dot.style === 'ring'}
							<circle
								cx={dot.cx}
								cy={dot.cy}
								r={radius - RING_WIDTH / 2}
								fill={group.color}
								stroke={RING_COLOR}
								stroke-width={RING_WIDTH}
							/>
						{:else if dot.style === 'hollow'}
							<circle
								cx={dot.cx}
								cy={dot.cy}
								r={radius - HOLLOW_WIDTH / 2}
								fill="none"
								stroke={group.color}
								stroke-width={HOLLOW_WIDTH}
								opacity="0.7"
							/>
						{:else}
							<circle
								cx={dot.cx}
								cy={dot.cy}
								r={radius}
								fill={group.color}
								opacity={dot.style === 'faded' ? 0.35 : 1}
							/>
						{/if}
					{/each}
				</g>
			{/each}
		</svg>
	{:else}
		<p class="py-10 text-center text-sm text-gray-400">Aucune victime ne correspond aux filtres.</p>
	{/if}
</div>

{#if reading}
	<p class="mt-3 grid text-xs text-gray-500 italic">
		<span class="col-start-1 row-start-1">
			<span data-export="note">{reading.text}</span>
			{#if onMore}
				<button
					type="button"
					class="font-medium text-brand-navy not-italic underline underline-offset-2 hover:no-underline"
					onclick={onMore}
				>
					Plus d'infos
				</button>
			{/if}
		</span>
		{#if !fixedWidth}
			<span class="invisible col-start-1 row-start-1" aria-hidden="true">
				{reading.long}
				{#if onMore}
					<span class="font-medium not-italic">Plus d'infos</span>
				{/if}
			</span>
		{/if}
	</p>
{/if}
