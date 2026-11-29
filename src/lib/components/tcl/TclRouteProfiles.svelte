<script lang="ts" module>
	type Period = 'before' | 'after';

	export type ProfileRoute = {
		key: string;
		line: string;
		headsign: string;
		stops: { id: number; name: string }[];
		segments: Record<Period, ([n: number, planned: number, actual: number] | null)[]>;
		delays: Record<Period, ([n: number, delay: number] | null)[]>;
		dwells: Record<Period, ([n: number, seconds: number] | null)[]>;
	};

	export type ProfileFocus = { key: string; index: number | null };
</script>

<script lang="ts">
	import MapPin from '@lucide/svelte/icons/map-pin';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		routes: ProfileRoute[];
		mode: 'spent' | 'lost';
		period: Period;
		compare: boolean;
		colors: Record<Period, string>;
		labels: Record<Period, string>;
		format: (seconds: number) => string;
		fromStop?: number | null;
		toStop?: number | null;
		markedStop?: number | null;
		stretch?: { from: string; to: string; label: string } | null;
		locate?: boolean;
		stickyLegend?: boolean;
		topLimit?: () => number;
		onFocus?: (focus: ProfileFocus | null) => void;
		onPin?: (focus: ProfileFocus | null) => void;
		onSelect?: (from: number, to: number) => void;
		onLocate?: () => void;
	}

	let {
		routes,
		mode,
		period,
		compare,
		colors,
		labels,
		format,
		fromStop = null,
		toStop = null,
		markedStop = null,
		stretch = null,
		locate = false,
		stickyLegend = false,
		topLimit,
		onFocus,
		onPin,
		onSelect,
		onLocate,
	}: Props = $props();

	const FOCUS = '#2563eb';
	const INK = '#0f172a';
	const MUTED = '#64748b';
	const RULE = '#cbd5e1';
	const GRID = '#eef2f6';
	const HELD = '#94a3b8';
	const FROM = '#1e3a8a';
	const TO = '#f54900';
	const TOP = 8;
	const PLOT = 60;
	const AXIS = TOP + PLOT + 13;
	const HEIGHT = AXIS + 24;
	const STEPS = [10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
	const SHORT: Record<Period, string> = { before: 'Avant', after: 'Après' };

	let width = $state(0);
	let hovered = $state.raw<ProfileFocus | null>(null);
	let pinned = $state.raw<ProfileFocus | null>(null);
	let hoveredRow = $state<string | null>(null);
	let frame = $state.raw({ row: 0, top: 0, bottom: 0, limit: 0, height: 0 });
	let tipHeight = $state(230);
	let legendHeight = $state(0);

	const narrow = $derived(width < 560);
	const left = $derived(narrow ? 40 : 50);
	const right = $derived(width - 12);
	const other = $derived<Period>(period === 'before' ? 'after' : 'before');
	const both = $derived(
		compare &&
			routes.some((route) => route.segments.before.some(Boolean)) &&
			routes.some((route) => route.segments.after.some(Boolean)),
	);
	const drawn = $derived<Period[]>(
		both && (mode === 'lost' || !narrow) ? ['before', 'after'] : [period],
	);
	const hasDwell = $derived(
		routes.some((route) => drawn.some((key) => route.dwells[key].some(Boolean))),
	);
	const active = $derived.by(() => {
		const focus = hovered ?? pinned;
		return focus && routes.some((route) => route.key === focus.key) ? focus : null;
	});
	const isPinned = $derived(
		active !== null && hovered === null && pinned !== null && active.index !== null,
	);

	const hubs = $derived.by(() => {
		const lines = new Map<string, Set<string>>();
		for (const route of routes) {
			for (const stop of route.stops) {
				lines.set(stop.name, (lines.get(stop.name) ?? new Set()).add(route.line));
			}
		}
		return new Set([...lines].filter(([, served]) => served.size > 1).map(([name]) => name));
	});

	function scale(low: number, high: number) {
		const span = high - low;
		const step = STEPS.find((value) => span / value <= 3.5) ?? 3600;
		const min = low < 0 ? low - span * 0.08 : 0;
		const max = high + span * 0.04;
		const ticks: number[] = [];
		for (let value = Math.ceil(min / step) * step; value <= max; value += step) {
			ticks.push(value);
		}
		return {
			min,
			max,
			ticks,
			y: (value: number) => TOP + PLOT * (1 - (value - min) / (max - min)),
		};
	}

	const sharedAxis = $derived.by(() => {
		const values = routes
			.flatMap((route) =>
				drawn.flatMap((key) =>
					route.segments[key].flatMap((stat) => (stat ? [stat[1], stat[2]] : [])),
				),
			)
			.sort((a, b) => a - b);
		const top = values.at(-1) ?? 60;
		const typical = values[Math.floor((values.length - 1) * 0.97)] ?? top;
		return scale(0, Math.max(60, top > typical * 1.35 ? typical * 1.15 : top));
	});

	function tickLabel(value: number): string {
		return value === 0 ? '0' : format(value);
	}

	function signed(value: number): string {
		return Math.abs(value) < 0.5 ? '0 s' : `${value > 0 ? '+' : ''}${format(value)}`;
	}

	function roundedTop(x: number, y: number, w: number, h: number): string {
		const r = Math.min(2, w / 2, h);
		return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
	}

	function textWidth(text: string): number {
		return text.length * 5.7 + 6;
	}

	function stopLabels(route: ProfileRoute, xs: number[], priority: number[]) {
		const placed: { from: number; to: number; x: number; text: string; anchor: string }[] = [];
		const last = route.stops.length - 1;
		const place = (index: number) => {
			const text = route.stops[index].name;
			const size = textWidth(text);
			const anchor = index === 0 ? 'start' : index === last ? 'end' : 'middle';
			const x = index === 0 ? xs[0] - 4 : index === last ? xs[last] + 4 : xs[index];
			const from = anchor === 'start' ? x : anchor === 'end' ? x - size : x - size / 2;
			if (
				from < 0 ||
				from + size > width ||
				placed.some((label) => from < label.to + 14 && from + size > label.from - 14)
			) {
				return;
			}
			placed.push({ from, to: from + size, x, text, anchor });
		};
		place(0);
		place(last);
		priority.forEach(place);
		const inner = route.stops.map((_, index) => index).slice(1, -1);
		for (const pool of [
			inner.filter((index) => hubs.has(route.stops[index].name)),
			inner.filter((index) => !hubs.has(route.stops[index].name)),
		]) {
			while (pool.length > 0) {
				let best = 0;
				let bestGap = -1;
				pool.forEach((index, position) => {
					const gap = Math.min(
						...placed.map((label) => Math.abs((label.from + label.to) / 2 - xs[index])),
					);
					if (gap > bestGap) {
						bestGap = gap;
						best = position;
					}
				});
				place(pool.splice(best, 1)[0]);
			}
		}
		return placed;
	}

	const rows = $derived(
		width === 0
			? []
			: routes.map((route) => {
					const delays = drawn.flatMap((key) =>
						route.delays[key].flatMap((stat) => (stat ? [stat[1]] : [])),
					);
					const axis =
						mode === 'lost' ? scale(Math.min(0, ...delays), Math.max(120, ...delays)) : sharedAxis;
					const count = route.stops.length - 1;
					const step = (right - left) / count;
					const xs = route.stops.map((_, index) => left + index * step);
					const group = Math.min(
						step * (drawn.length === 2 ? 0.72 : 0.5),
						drawn.length === 2 ? 40 : 28,
					);
					const gap = drawn.length === 2 && group >= 9 ? 2 : drawn.length === 2 ? 1 : 0;
					const barWidth = Math.max(1.5, (group - gap) / drawn.length);
					const base = axis.y(0);

					const bars =
						mode === 'spent'
							? route.segments[period].flatMap((_, index) =>
									drawn.flatMap((key, position) => {
										const stat = route.segments[key][index];
										if (!stat) {
											return [];
										}
										const [, planned, actual] = stat;
										const x = xs[index] + (step - group) / 2 + position * (barWidth + gap);
										const clipped = actual > axis.max;
										const yActual = axis.y(Math.min(actual, axis.max));
										const yPlanned = axis.y(Math.min(planned, axis.max));
										const dwell = route.dwells[key][index];
										const yDwell = dwell ? axis.y(Math.min(dwell[1], actual, axis.max)) : base;
										const held = base - yDwell >= 1.5;
										const floor = held ? yDwell - 1 : base;
										const within = Math.max(yActual, yPlanned);
										const top = Math.min(yPlanned, floor);
										return [
											{
												id: `${key}${index}`,
												color: colors[key],
												clipped,
												x,
												width: barWidth,
												yActual,
												yPlanned,
												body:
													floor - within < 0.5
														? null
														: actual > planned
															? `M${x},${floor}V${within}H${x + barWidth}V${floor}Z`
															: roundedTop(x, within, barWidth, floor - within),
												excess:
													actual > planned && top - yActual >= 0.5
														? roundedTop(x, yActual, barWidth, top - yActual)
														: null,
												held: !held
													? null
													: floor - yActual < 0.5
														? roundedTop(x, yDwell, barWidth, base - yDwell)
														: `M${x},${base}V${yDwell}H${x + barWidth}V${base}Z`,
											},
										];
									}),
								)
							: [];

					const lines =
						mode === 'lost'
							? drawn.map((key) => {
									const points = route.delays[key].map((stat, index) =>
										stat ? { index, x: xs[index], y: axis.y(stat[1]) } : null,
									);
									const runs: { index: number; x: number; y: number }[][] = [];
									let run: { index: number; x: number; y: number }[] = [];
									for (const point of points) {
										if (point) {
											run.push(point);
										} else if (run.length > 0) {
											runs.push(run);
											run = [];
										}
									}
									if (run.length > 0) {
										runs.push(run);
									}
									return {
										key,
										color: colors[key],
										points: points.filter((point) => point !== null),
										path: runs
											.map((item) =>
												item.map((point, i) => `${i ? 'L' : 'M'}${point.x},${point.y}`).join(''),
											)
											.join(''),
										area:
											key === period
												? runs
														.filter((item) => item.length > 1)
														.map(
															(item) =>
																`M${item[0].x},${base}${item.map((point) => `L${point.x},${point.y}`).join('')}L${item.at(-1)!.x},${base}Z`,
														)
														.join('')
												: '',
									};
								})
							: [];

					const measured = (key: Period, index: number) =>
						route.segments[key][index] !== null && (!both || route.segments[other][index] !== null);
					const total = (key: Period, column: 1 | 2) =>
						route.segments[key].reduce(
							(sum, stat, index) => sum + (stat && measured(key, index) ? stat[column] : 0),
							0,
						);
					const stopped = (key: Period) => {
						let sum = 0;
						for (let index = 0; index < count; index++) {
							if (measured(key, index)) {
								const dwell = route.dwells[key][index];
								if (!dwell) {
									return null;
								}
								sum += dwell[1];
							}
						}
						return sum > 0 ? sum : null;
					};
					const peak = (key: Period) =>
						route.delays[key].reduce<{ delay: number; name: string } | null>(
							(best, stat, index) =>
								stat && (!best || stat[1] > best.delay)
									? { delay: stat[1], name: route.stops[index].name }
									: best,
							null,
						);

					const ends = stretch
						? [stretch.from, stretch.to]
								.map((name) => route.stops.findIndex((stop) => stop.name === name))
								.sort((a, b) => a - b)
						: [];
					const band =
						ends.length === 2 && ends[0] >= 0 && ends[0] !== ends[1]
							? { x: xs[ends[0]], width: xs[ends[1]] - xs[ends[0]] }
							: null;

					return {
						route,
						axis,
						count,
						step,
						xs,
						base,
						bars,
						lines,
						band,
						labels: stopLabels(route, xs, band ? ends : []),
						empty:
							mode === 'spent'
								? bars.length === 0
								: lines.every((line) => line.points.length === 0),
						planned: total(period, 1),
						actual: total(period, 2),
						stopped: stopped(period),
						reference: both ? total(other, 2) : null,
						peak: peak(period),
						referencePeak: both ? peak(other) : null,
					};
				}),
	);

	const activeRow = $derived(
		active ? (rows.find((row) => row.route.key === active.key) ?? null) : null,
	);

	const detail = $derived.by(() => {
		if (!activeRow || active === null || active.index === null) {
			return null;
		}
		const { route, xs, step } = activeRow;
		const index = active.index;
		const columns = (both ? (['before', 'after'] as Period[]) : [period]).map((key) => {
			const stat = route.segments[key][index];
			const arrival = route.delays[key][index + 1];
			const dwell = stat ? route.dwells[key][index] : null;
			return {
				key,
				n: stat?.[0] ?? 0,
				stopped: dwell ? format(dwell[1]) : null,
				planned: stat ? format(stat[1]) : '—',
				actual: stat ? format(stat[2]) : '—',
				gap: stat ? signed(stat[2] - stat[1]) : '—',
				late: stat !== null && stat[2] - stat[1] >= 10,
				arrival: arrival ? format(arrival[1]) : '—',
			};
		});
		const size = both ? 304 : 252;
		const middle = xs[index] + step / 2;
		const side =
			middle + step / 2 + 14 + size <= width
				? middle + step / 2 + 14
				: middle - step / 2 - 14 - size;
		return {
			route,
			index,
			from: route.stops[index],
			to: route.stops[index + 1],
			columns,
			measured: columns.some((column) => column.n > 0),
			size,
			x: narrow || side < 0 ? Math.max(0, Math.min(width - size, middle - size / 2)) : side,
			below: narrow || side < 0,
		};
	});

	function calloutOf(row: (typeof rows)[number], focused: number | null) {
		const marked = row.route.stops.findIndex((stop) => stop.id === markedStop);
		if (focused === null && marked < 0) {
			return null;
		}
		const stops = row.route.stops;
		const text =
			focused !== null ? `${stops[focused].name} → ${stops[focused + 1].name}` : stops[marked].name;
		const half = textWidth(text) / 2 + 4;
		const center = focused !== null ? row.xs[focused] + row.step / 2 : row.xs[marked];
		return { text, half, x: Math.max(half, Math.min(width - half, center)) };
	}

	const tipTop = $derived.by(() => {
		const room = frame.height - tipHeight - 8;
		if (detail?.below) {
			const under = frame.bottom - 2;
			return (under <= room ? under : Math.max(frame.limit, frame.top - tipHeight - 4)) - frame.row;
		}
		return Math.max(frame.limit, Math.min(frame.top + 14, room)) - frame.row;
	});

	function emit() {
		const focus = hovered ?? pinned;
		onFocus?.(focus ?? (hoveredRow ? { key: hoveredRow, index: null } : null));
	}

	function measure(target: EventTarget | null): DOMRect {
		const element = target as HTMLElement;
		const box = element.getBoundingClientRect();
		frame = {
			row: element.parentElement?.getBoundingClientRect().top ?? box.top,
			top: box.top,
			bottom: box.bottom,
			limit: (topLimit?.() ?? 0) + (stickyLegend ? legendHeight : 0) + 6,
			height: window.innerHeight,
		};
		return box;
	}

	function indexAt(event: MouseEvent, count: number): number {
		const box = measure(event.currentTarget);
		const step = (right - left) / count;
		return Math.max(0, Math.min(count - 1, Math.floor((event.clientX - box.left - left) / step)));
	}

	function hover(next: ProfileFocus | null) {
		if (hovered?.key !== next?.key || hovered?.index !== next?.index) {
			hovered = next;
			emit();
		}
	}

	function pin(next: ProfileFocus | null) {
		pinned = next;
		emit();
		onPin?.(next);
	}

	function enterRow(key: string | null) {
		hoveredRow = key;
		emit();
	}

	function onpointermove(event: PointerEvent, key: string, count: number) {
		if (event.pointerType !== 'touch') {
			hover({ key, index: indexAt(event, count) });
		}
	}

	function onclick(event: MouseEvent, key: string, count: number) {
		const index = indexAt(event, count);
		const same = pinned?.key === key && pinned.index === index;
		hovered = null;
		pin(same ? null : { key, index });
	}

	function onkeydown(event: KeyboardEvent, key: string, count: number) {
		const current = pinned?.key === key && pinned.index !== null ? pinned.index : null;
		const moves: Record<string, number> = {
			ArrowRight: Math.min(count - 1, (current ?? -1) + 1),
			ArrowLeft: Math.max(0, (current ?? 1) - 1),
			Home: 0,
			End: count - 1,
		};
		if (event.key in moves) {
			event.preventDefault();
			measure(event.currentTarget);
			hovered = null;
			pin({ key, index: moves[event.key] });
		} else if (event.key === 'Enter' && current !== null) {
			const route = routes.find((item) => item.key === key);
			if (route) {
				onSelect?.(route.stops[current].id, route.stops[current + 1].id);
			}
		}
	}

	function describe(row: (typeof rows)[number], index: number | null): string {
		if (index === null) {
			return 'Aucun tronçon choisi';
		}
		const stat = row.route.segments[period][index];
		const dwell = row.route.dwells[period][index];
		const name = `${row.route.stops[index].name} vers ${row.route.stops[index + 1].name}`;
		return stat
			? `${name} : réel ${format(stat[2])}${dwell ? `, dont ${format(dwell[1])} à l’arrêt de départ` : ''}, prévu ${format(stat[1])}, ${stat[0]} trajets`
			: `${name} : pas assez de trajets mesurés`;
	}
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && pinned && pin(null)} />

{#snippet swatch(color: string, opacity: number)}
	<span class="h-3 w-2 shrink-0 rounded-t-[2px]" style:background={color} style:opacity></span>
{/snippet}

<div class="rounded-xl border border-gray-200 bg-white shadow-xs" bind:clientWidth={width}>
	<div
		class={[
			'flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-t-xl border-b border-gray-100 bg-white px-3 py-2.5 text-xs text-gray-700 md:px-4',
			stickyLegend && 'sticky top-[calc(4rem+var(--bar,6rem))] z-[4]',
		]}
		bind:clientHeight={legendHeight}
	>
		{#if mode === 'spent'}
			{#if drawn.length > 1}
				{#each drawn as key (key)}
					<span class="inline-flex items-center gap-1.5">
						{@render swatch(colors[key], 0.4)}
						{@render swatch(colors[key], 1)}
						Temps réel {SHORT[key].toLowerCase()}
					</span>
				{/each}
				<span class="text-gray-500">partie foncée : au-delà du temps prévu</span>
			{:else}
				<span class="inline-flex items-center gap-1.5">
					{@render swatch(colors[period], 0.4)}
					Temps réel {labels[period]}
				</span>
				<span class="inline-flex items-center gap-1.5">
					{@render swatch(colors[period], 1)}
					dont au-delà du temps prévu
				</span>
			{/if}
			{#if hasDwell}
				<span class="inline-flex items-center gap-1.5">
					{@render swatch(HELD, 1)}
					dont à l'arrêt de départ
				</span>
			{/if}
			<span class="inline-flex items-center gap-1.5">
				<span class="h-0.5 w-3.5 shrink-0 rounded-full" style:background={INK}></span>
				Temps prévu
			</span>
		{:else}
			{#each drawn as key (key)}
				<span class="inline-flex items-center gap-1.5">
					<span class="h-0.5 w-3.5 shrink-0 rounded-full" style:background={colors[key]}></span>
					Retard habituel à l'arrêt {drawn.length > 1 ? SHORT[key].toLowerCase() : labels[key]}
				</span>
			{/each}
		{/if}
		{#if stretch && rows.some((row) => row.band)}
			<span class="inline-flex items-center gap-1.5 text-gray-500">
				<span class="h-3 w-3.5 shrink-0 rounded-[2px] bg-slate-900/10"></span>
				de {stretch.from} à {stretch.to}
			</span>
		{/if}
	</div>

	<div class="divide-y divide-gray-100">
		{#each rows as row (row.route.key)}
			{@const route = row.route}
			{@const focused = active?.key === route.key ? active.index : null}
			{@const callout = calloutOf(row, focused)}
			<div
				class="relative px-0 pt-2.5 pb-1"
				role="group"
				aria-label={`Ligne ${route.line} vers ${route.headsign}`}
				onpointerenter={() => enterRow(route.key)}
				onpointerleave={() => enterRow(null)}
			>
				<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 md:px-4">
					<div class="flex min-w-0 items-baseline gap-2">
						<span
							class="shrink-0 rounded bg-brand-navy px-1.5 py-0.5 text-xs leading-none font-semibold text-white tabular-nums"
						>
							{route.line}
						</span>
						<span class="truncate text-sm font-medium text-gray-900">vers {route.headsign}</span>
					</div>
					<div class="text-xs text-gray-600 tabular-nums">
						{#if row.empty}
							Pas assez de trajets mesurés
						{:else if mode === 'spent' && row.reference !== null}
							{@const before = period === 'before' ? row.actual : row.reference}
							{@const after = period === 'before' ? row.reference : row.actual}
							avant {format(before)} → après
							<span class="font-semibold text-gray-900">{format(after)}</span>
							<span
								class={[
									'ml-1 font-semibold',
									after - before >= 10
										? 'text-red-700'
										: after - before <= -10
											? 'text-emerald-700'
											: 'text-gray-600',
								]}>{signed(after - before)}</span
							>
							<span class="text-gray-500">· prévu {format(row.planned)}</span>
						{:else if mode === 'spent'}
							<span class="font-semibold text-gray-900">{format(row.actual)}</span> en réel pour
							{format(row.planned)} prévues{#if row.stopped !== null}, dont {format(row.stopped)} aux
								arrêts{/if}
						{:else if row.peak}
							Jusqu'à <span class="font-semibold text-gray-900">{format(row.peak.delay)}</span>
							de retard, à {row.peak.name}
							{#if row.referencePeak}
								· {SHORT[other].toLowerCase()}&nbsp;: {format(row.referencePeak.delay)}
							{/if}
						{/if}
					</div>
				</div>

				<div
					class="mt-1 cursor-crosshair touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-inset"
					role="slider"
					tabindex="0"
					aria-label={`Tronçon de la ligne ${route.line} vers ${route.headsign}`}
					aria-valuemin={1}
					aria-valuemax={row.count}
					aria-valuenow={(focused ?? 0) + 1}
					aria-valuetext={describe(row, focused)}
					onpointermove={(event) => onpointermove(event, route.key, row.count)}
					onpointerleave={() => hover(null)}
					onclick={(event) => onclick(event, route.key, row.count)}
					onkeydown={(event) => onkeydown(event, route.key, row.count)}
				>
					<svg {width} height={HEIGHT} class="block" aria-hidden="true">
						{#each row.axis.ticks as tick (tick)}
							<line
								x1={left}
								x2={right}
								y1={row.axis.y(tick)}
								y2={row.axis.y(tick)}
								stroke={tick === 0 ? RULE : GRID}
							/>
							<text
								x={left - 8}
								y={row.axis.y(tick) + 3.5}
								text-anchor="end"
								font-size="10"
								fill={MUTED}
								class="tabular-nums">{tickLabel(tick)}</text
							>
						{/each}

						{#if row.band && stretch}
							<rect
								x={row.band.x}
								y={TOP - 4}
								width={row.band.width}
								height={AXIS - TOP + 4}
								fill={INK}
								opacity="0.06"
							/>
							<text
								x={row.band.x + row.band.width / 2}
								y={TOP + 3}
								text-anchor="middle"
								font-size="9.5"
								font-weight="600"
								fill={MUTED}
								stroke="#fff"
								stroke-width="3"
								paint-order="stroke">{stretch.label}</text
							>
						{/if}

						{#if focused !== null}
							<rect
								x={row.xs[focused]}
								y={TOP - 4}
								width={row.step}
								height={AXIS - TOP + 4}
								fill={FOCUS}
								opacity="0.09"
							/>
						{/if}

						{#each row.lines as line (line.key)}
							{#if line.area}
								<path d={line.area} fill={line.color} opacity="0.12" />
							{/if}
							<path
								d={line.path}
								fill="none"
								stroke={line.color}
								stroke-width="2"
								stroke-linejoin="round"
								stroke-linecap="round"
							/>
							{#if row.step >= 9}
								{#each line.points as point (point.index)}
									<circle
										cx={point.x}
										cy={point.y}
										r={focused !== null && (point.index === focused || point.index === focused + 1)
											? 4
											: 2}
										fill={line.color}
										stroke="#fff"
										stroke-width="1"
									/>
								{/each}
							{/if}
						{/each}

						{#each row.bars as bar (bar.id)}
							{#if bar.body}
								<path d={bar.body} fill={bar.color} opacity="0.4" />
							{/if}
							{#if bar.excess}
								<path d={bar.excess} fill={bar.color} />
							{/if}
							{#if bar.held}
								<path d={bar.held} fill={HELD} />
							{/if}
							{#if bar.clipped}
								<path
									d={`M${bar.x - 1},${TOP + 5}L${bar.x + bar.width + 1},${TOP + 2}`}
									stroke="#fff"
									stroke-width="2"
								/>
							{/if}
							<line
								x1={bar.x - (bar.width >= 4 ? 2 : 0.5)}
								x2={bar.x + bar.width + (bar.width >= 4 ? 2 : 0.5)}
								y1={bar.yPlanned}
								y2={bar.yPlanned}
								stroke={INK}
								stroke-width="1.5"
							/>
						{/each}

						<line
							x1={row.xs[0]}
							x2={row.xs[row.count]}
							y1={AXIS}
							y2={AXIS}
							stroke={RULE}
							stroke-width="2"
						/>
						{#if focused !== null}
							<line
								x1={row.xs[focused]}
								x2={row.xs[focused + 1]}
								y1={AXIS}
								y2={AXIS}
								stroke={FOCUS}
								stroke-width="3"
							/>
						{/if}
						{#each route.stops as stop, index (index)}
							{@const end = index === 0 || index === row.count}
							{@const lit = focused !== null && (index === focused || index === focused + 1)}
							{@const role = stop.id === fromStop ? FROM : stop.id === toStop ? TO : null}
							{#if stop.id === markedStop}
								<circle
									cx={row.xs[index]}
									cy={AXIS}
									r="7"
									fill="#fff"
									stroke={FOCUS}
									stroke-width="2"
								/>
							{/if}
							<circle
								cx={row.xs[index]}
								cy={AXIS}
								r={lit || role ? 4.5 : row.step < 9 ? 1.5 : end ? 3.5 : 2.75}
								fill={lit ? FOCUS : (role ?? (end ? '#334155' : '#fff'))}
								stroke={lit || role ? '#fff' : end ? '#334155' : MUTED}
								stroke-width={lit || role ? 1.5 : 1.25}
							/>
						{/each}

						{#each row.labels as label (label.text + label.x)}
							<text
								x={label.x}
								y={AXIS + 17}
								text-anchor={label.anchor}
								font-size="10.5"
								fill={MUTED}
								opacity={callout &&
								label.from < callout.x + callout.half &&
								label.to > callout.x - callout.half
									? 0
									: callout
										? 0.3
										: 1}>{label.text}</text
							>
						{/each}
						{#if callout}
							<text
								x={callout.x}
								y={AXIS + 17}
								text-anchor="middle"
								font-size="10.5"
								font-weight="600"
								fill={FOCUS}
								stroke="#fff"
								stroke-width="3"
								paint-order="stroke">{callout.text}</text
							>
						{/if}
					</svg>
				</div>

				{#if detail && detail.route.key === route.key}
					<div
						class={[
							'absolute z-[5] rounded-lg border border-gray-200 bg-white p-3 text-xs shadow-lg',
							!isPinned && 'pointer-events-none',
						]}
						style:width="{detail.size}px"
						style:left="{detail.x}px"
						style:top="{tipTop}px"
						bind:clientHeight={tipHeight}
					>
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<div class="text-gray-500">{route.line} vers {route.headsign}</div>
								<div class="mt-0.5 text-sm leading-snug font-semibold text-gray-900">
									{detail.from.name} <span class="font-normal text-gray-400">→</span>
									{detail.to.name}
								</div>
							</div>
							{#if isPinned}
								<button
									type="button"
									class="-mt-1 -mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
									aria-label="Fermer"
									onclick={() => pin(null)}
								>
									<X class="size-4" />
								</button>
							{/if}
						</div>
						{#if detail.measured}
							<table class="mt-2 w-full tabular-nums">
								{#if detail.columns.length > 1}
									<thead>
										<tr class="text-gray-600">
											<th></th>
											{#each detail.columns as column (column.key)}
												<th class="pb-1 pl-3 text-right font-medium whitespace-nowrap">
													<span
														class="mr-1 inline-block size-2 rounded-[2px]"
														style:background={colors[column.key]}
													></span>{SHORT[column.key]}
												</th>
											{/each}
										</tr>
									</thead>
								{/if}
								<tbody>
									<tr>
										<th class="py-0.5 text-left font-normal text-gray-600">Temps réel habituel</th>
										{#each detail.columns as column (column.key)}
											<td class="pl-3 text-right font-semibold whitespace-nowrap text-gray-900">
												{column.actual}
											</td>
										{/each}
									</tr>
									{#if detail.columns.some((column) => column.stopped !== null)}
										<tr>
											<th class="py-0.5 text-left font-normal whitespace-nowrap text-gray-600">
												dont arrêt de départ
											</th>
											{#each detail.columns as column (column.key)}
												<td class="pl-3 text-right whitespace-nowrap text-gray-900">
													{column.stopped ?? '—'}
												</td>
											{/each}
										</tr>
									{/if}
									<tr>
										<th class="py-0.5 text-left font-normal text-gray-600">Temps prévu</th>
										{#each detail.columns as column (column.key)}
											<td class="pl-3 text-right whitespace-nowrap text-gray-900"
												>{column.planned}</td
											>
										{/each}
									</tr>
									<tr>
										<th class="py-0.5 text-left font-normal text-gray-600">Écart</th>
										{#each detail.columns as column (column.key)}
											<td
												class={[
													'pl-3 text-right whitespace-nowrap',
													column.late ? 'font-semibold text-red-700' : 'text-gray-900',
												]}
											>
												{column.gap}
											</td>
										{/each}
									</tr>
									<tr class="border-t border-gray-100">
										<th class="pt-1.5 pb-0.5 text-left font-normal text-gray-600">
											Retard à l'arrivée
										</th>
										{#each detail.columns as column (column.key)}
											<td class="pt-1.5 pl-3 text-right whitespace-nowrap text-gray-900">
												{column.arrival}
											</td>
										{/each}
									</tr>
									<tr>
										<th class="py-0.5 text-left font-normal text-gray-600">Trajets mesurés</th>
										{#each detail.columns as column (column.key)}
											<td class="pl-3 text-right whitespace-nowrap text-gray-600">
												{column.n.toLocaleString('fr-FR')}
											</td>
										{/each}
									</tr>
								</tbody>
							</table>
						{:else}
							<p class="mt-2 leading-relaxed text-gray-600">
								{detail.index === 0
									? 'Départ du terminus : non mesuré, les véhicules y attendent l’heure avant de partir.'
									: 'Pas assez de trajets mesurés sur ce tronçon.'}
							</p>
						{/if}
						{#if isPinned}
							<div class="mt-2.5 flex flex-wrap gap-2">
								{#if detail.measured && onSelect}
									<button
										type="button"
										class="inline-flex h-8 items-center rounded-md bg-brand-navy px-2.5 font-medium text-white hover:bg-brand-navy/90 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-1 focus-visible:outline-none"
										onclick={() => onSelect(detail.from.id, detail.to.id)}
									>
										Suivre jour par jour
									</button>
								{/if}
								{#if locate && onLocate}
									<button
										type="button"
										class="inline-flex h-8 items-center gap-1 rounded-md border border-gray-300 px-2.5 font-medium text-gray-800 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
										onclick={onLocate}
									>
										<MapPin class="size-3.5" />
										Voir sur la carte
									</button>
								{/if}
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/each}
		{#if width === 0}
			<div style:height="{routes.length * (HEIGHT + 40)}px"></div>
		{/if}
	</div>
</div>
