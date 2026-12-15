<script lang="ts">
	import type { ChartGroup, FlowSelection } from './chartGroups';
	import type { ChartReference } from './benchmark';
	import MapIcon from '@lucide/svelte/icons/map';
	import X from '@lucide/svelte/icons/x';

	type Column = { title: string; groups: readonly ChartGroup[] };
	type Path = { keys: string[]; value: number };
	type Node = ChartGroup & { id: string; column: number; value: number; y: number; h: number };
	type Link = {
		id: string;
		column: number;
		source: Node;
		target: Node;
		value: number;
		y0: number;
		y1: number;
		color: string;
	};
	type Active = FlowSelection;

	let {
		columns,
		paths,
		fixedWidth,
		subject,
		reference = null,
		selection: pinned = $bindable(null),
		onShow,
		onMore,
	}: {
		columns: Column[];
		paths: Path[];
		fixedWidth?: number;
		subject?: readonly [one: string, many: string];
		reference?: (ChartReference & { column: number; links?: Map<string, number> }) | null;
		selection?: FlowSelection | null;
		onShow?: () => void;
		onMore?: () => void;
	} = $props();

	const HEIGHT = 440;
	const BAR = 10;
	const GAP = 2;
	const PAD = 14;
	const LABEL_GAP = 8;
	const LABEL_LINE = 13;
	const LABEL_REACH = 24;
	const INNER_COLOR = '#6b7280';
	const numFmt = new Intl.NumberFormat('fr-FR');
	const pctFmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

	let measured = $state(640);
	const width = $derived(fixedWidth ?? measured);
	let hovered = $state<Active | null>(null);
	let chartElement = $state<HTMLElement>();
	const locked = $derived.by(() => {
		if (!pinned || !layout) return null;
		const target = pinned;
		const found =
			target.kind === 'link'
				? layout.links.some((l) => l.id === linkId(target.column, target.source, target.target))
				: layout.nodes[target.column]?.some((n) => n.key === target.key);
		return found ? target : null;
	});
	const active = $derived(locked ?? hovered);

	const last = $derived(columns.length - 1);
	const columnX = (column: number) => (column * (width - BAR)) / Math.max(1, last);
	const nodeId = (column: number, key: string) => `${column}\n${key}`;
	const linkId = (column: number, source: string, target: string) =>
		`${column}\n${source}\n${target}`;

	const layout = $derived.by(() => {
		const known = columns.map((c) => new Set(c.groups.map((g) => g.key)));
		const valid = paths.filter((p) => p.value > 0 && p.keys.every((key, i) => known[i]?.has(key)));
		const total = valid.reduce((sum, p) => sum + p.value, 0);
		if (total <= 0) return null;

		const totals = columns.map(() => new Map<string, number>());
		for (const p of valid) {
			p.keys.forEach((key, i) => totals[i].set(key, (totals[i].get(key) ?? 0) + p.value));
		}
		const present = columns.map((c, i) => c.groups.filter((g) => totals[i].has(g.key)));
		const scale = (HEIGHT - PAD * (Math.max(...present.map((g) => g.length)) - 1)) / total;
		const nodes: Node[][] = present.map((groups, column) => {
			const inner = column > 0 && column < columns.length - 1;
			let y = (HEIGHT - total * scale - PAD * (groups.length - 1)) / 2;
			return groups.map((g) => {
				const value = totals[column].get(g.key) ?? 0;
				const node = {
					...g,
					color: inner ? INNER_COLOR : g.color,
					id: nodeId(column, g.key),
					column,
					value,
					y,
					h: value * scale,
				};
				y += node.h + PAD;
				return node;
			});
		});

		const links: Link[] = [];
		for (let column = 0; column < columns.length - 1; column++) {
			const values = new Map<string, number>();
			for (const p of valid) {
				const id = linkId(column, p.keys[column], p.keys[column + 1]);
				values.set(id, (values.get(id) ?? 0) + p.value);
			}
			const colorBySource = column < (columns.length - 1) / 2;
			const offsets = new Map(nodes[column + 1].map((n) => [n.key, n.y]));
			for (const source of nodes[column]) {
				let y0 = source.y;
				for (const target of nodes[column + 1]) {
					const id = linkId(column, source.key, target.key);
					const value = values.get(id) ?? 0;
					if (value <= 0) continue;
					const y1 = offsets.get(target.key) ?? target.y;
					const color = (colorBySource ? source : target).color;
					links.push({ id, column, source, target, value, y0, y1, color });
					y0 += value * scale;
					offsets.set(target.key, y1 + value * scale);
				}
			}
		}
		return { paths: valid, nodes, links, total, scale };
	});

	function matches(path: Path, a: Active): boolean {
		if (a.kind === 'node') return path.keys[a.column] === a.key;
		return path.keys[a.column] === a.source && path.keys[a.column + 1] === a.target;
	}

	const highlight = $derived.by(() => {
		if (!layout || !active) return null;
		const nodes = new Map<string, number>();
		const links = new Map<string, number>();
		for (const p of layout.paths) {
			if (!matches(p, active)) continue;
			p.keys.forEach((key, column) => {
				const id = nodeId(column, key);
				nodes.set(id, (nodes.get(id) ?? 0) + p.value);
				if (column >= p.keys.length - 1) return;
				const link = linkId(column, key, p.keys[column + 1]);
				links.set(link, (links.get(link) ?? 0) + p.value);
			});
		}
		return { nodes, links };
	});

	function ribbon(link: Link, value: number, scale: number): string {
		const x0 = columnX(link.column) + BAR + GAP;
		const x1 = columnX(link.column + 1) - GAP;
		const xm = (x0 + x1) / 2;
		const h = Math.max(value * scale, 0.75);
		return `M${x0},${link.y0}C${xm},${link.y0} ${xm},${link.y1} ${x1},${link.y1}V${link.y1 + h}C${xm},${link.y1 + h} ${xm},${link.y0 + h} ${x0},${link.y0 + h}Z`;
	}

	function segments(node: Node, links: Link[], scale: number) {
		if (!highlight) return [];
		const inner = node.column > 0 && node.column < last;
		const x = columnX(node.column);
		const w = inner ? BAR / 2 : BAR;
		const out: { id: string; x: number; y: number; w: number; h: number }[] = [];
		for (const link of links) {
			const value = highlight.links.get(link.id) ?? 0;
			if (value <= 0) continue;
			const h = Math.max(value * scale, 0.75);
			if (link.target.id === node.id) out.push({ id: `in ${link.id}`, x, y: link.y1, w, h });
			if (link.source.id === node.id) {
				out.push({ id: `out ${link.id}`, x: inner ? x + w : x, y: link.y0, w, h });
			}
		}
		return out;
	}

	let context: CanvasRenderingContext2D | null | undefined;
	function textWidth(text: string, weight: number): number {
		if (typeof document === 'undefined') return text.length * 7;
		context ??= document.createElement('canvas').getContext('2d');
		if (!context) return text.length * 7;
		context.font = `${weight} 12px ${getComputedStyle(document.body).fontFamily}`;
		return context.measureText(text).width;
	}
	const labelWidth = (node: Node) =>
		textWidth(node.label, 600) + 4 + textWidth(numFmt.format(node.value), 400);

	const labelY = $derived.by(() => {
		const ys = new Map<string, number>();
		if (!layout || last < 2) return ys;
		const blockers = layout.nodes[last - 1].map((n) => ({
			y: n.y + n.h / 2,
			right: columnX(last - 1) + BAR + LABEL_GAP + labelWidth(n),
		}));
		const placed: number[] = [];
		for (const node of layout.nodes[last]) {
			const left = columnX(last) - LABEL_GAP - labelWidth(node);
			const taken = blockers.filter((b) => b.right + 4 > left).map((b) => b.y);
			const free = (y: number) =>
				y >= LABEL_LINE / 2 &&
				y <= HEIGHT - LABEL_LINE / 2 &&
				[...taken, ...placed].every((t) => Math.abs(t - y) >= LABEL_LINE);
			const center = node.y + node.h / 2;
			const reach = Math.max(node.h / 2 - LABEL_LINE / 2, LABEL_REACH);
			let best = center;
			if (!free(center)) {
				for (let d = 1; d <= reach; d += 1) {
					if (free(center - d)) {
						best = center - d;
						break;
					}
					if (free(center + d)) {
						best = center + d;
						break;
					}
				}
			}
			placed.push(best);
			ys.set(node.id, best);
		}
		return ys;
	});

	const victims = (n: number) => `${numFmt.format(n)} victime${n > 1 ? 's' : ''}`;
	const share = (n: number, of: number) => `${pctFmt.format((n / of) * 100)}\u00a0%`;

	const elsewhere = (value: number | undefined) => `${pctFmt.format((value ?? 0) * 100)}\u00a0%`;
	const nodeElsewhere = (node: Node) =>
		reference && node.column === reference.column
			? elsewhere(reference.shares.get(node.key))
			: null;
	const linkElsewhere = (link: Link) =>
		reference?.links && link.column === reference.column - 1
			? elsewhere(reference.links.get(`${link.source.key}\n${link.target.key}`))
			: null;

	function linkText(link: Link): string {
		return `${link.source.label} → ${link.target.label} : ${victims(link.value)}, ${share(link.value, link.source.value)} de «\u00a0${link.source.label}\u00a0»`;
	}

	const readout = $derived.by(() => {
		if (!layout) return null;
		if (!active) return { value: layout.total, detail: 'au total' };
		if (active.kind === 'link') {
			const id = linkId(active.column, active.source, active.target);
			const link = layout.links.find((l) => l.id === id);
			if (!link) return null;
			const there = linkElsewhere(link);
			return {
				value: link.value,
				detail: `${link.source.label} → ${link.target.label} · ${share(link.value, link.source.value)} de «\u00a0${link.source.label}\u00a0»${there ? ` · ${reference?.label}\u00a0: ${there}` : ''}`,
			};
		}
		const node = layout.nodes[active.column]?.find((n) => n.key === active.key);
		if (!node) return null;
		const there = nodeElsewhere(node);
		return {
			value: node.value,
			detail: `${node.label} · ${share(node.value, layout.total)} du total${there ? ` · ${reference?.label}\u00a0: ${there}` : ''}`,
		};
	});

	const trait = (node: Node) => node.qualifier ?? `dans «\u00a0${node.label}\u00a0»`;
	const form = (pair: readonly [string, string], value: number) => (value > 1 ? pair[1] : pair[0]);
	const part = (node: Node, value: number) =>
		`${numFmt.format(value)} ${node.noun ? form(node.noun, value) : trait(node)}`;
	const everyone = $derived(subject?.[1] ?? 'victimes');
	const whole = (node: Node, group: Node[]) => {
		if (!node.noun) {
			return node.phrase ? `des ${everyone} de ces accidents` : `des ${everyone} ${trait(node)}`;
		}
		if (node.feminineForms) return `des ${subject ? `${subject[1]} ` : ''}${node.noun[1]}`;
		const state = group.find((n) => n.feminineForms);
		const forms = node.feminine ? state?.feminineForms : state?.noun;
		return `des ${node.noun[1]}${forms ? ` ${forms[1]}` : ''}`;
	};
	const largest = (links: Link[]) =>
		links.reduce<Link | null>((a, l) => (!a || l.value > a.value ? l : a), null);

	function describe(value: number, group: Node[], short = false): string {
		const person = group.find((n) => n.noun && !n.feminineForms);
		const state = group.find((n) => n.noun && n.feminineForms);
		const repeated = short && person?.noun?.[1] === subject?.[1];
		const who = repeated ? undefined : (person?.noun ?? (short ? undefined : subject));
		const words = [numFmt.format(value)];
		if (who) words.push(form(who, value));
		if (state?.noun && state.feminineForms) {
			words.push(form(who && person?.feminine ? state.feminineForms : state.noun, value));
		} else if (!who && !short) {
			words.push(form(['victime', 'victimes'], value));
		}
		let text = words.join(' ');
		const traits = group
			.filter((n) => n !== person && n !== state)
			.map(trait)
			.filter(Boolean);
		traits.forEach((t, i) => {
			text += `${i > 0 && !t.startsWith('dans') ? ',' : ''} ${t}`;
		});
		return text;
	}

	const reading = $derived.by(() => {
		if (!layout) return null;
		const { nodes, links, paths: valid } = layout;
		const nodeOf = (column: number, key: string) => nodes[column]?.find((n) => n.key === key);

		const sentence = (a: Active, sides: number[], short = false) => {
			const sums = columns.map(() => new Map<string, number>());
			let total = 0;
			for (const p of valid) {
				if (!matches(p, a)) continue;
				total += p.value;
				p.keys.forEach((key, column) => {
					sums[column].set(key, (sums[column].get(key) ?? 0) + p.value);
				});
			}
			const group: Node[] = [];
			const details: string[] = [];
			sums.forEach((sum, column) => {
				let top: [string, number] | null = null;
				for (const entry of sum) if (!top || entry[1] > top[1]) top = entry;
				const node = top && nodeOf(column, top[0]);
				if (!top || !node) return;
				if (top[1] === total) group.push(node);
				else if (sides.includes(column) && (node.noun || trait(node))) {
					details.push(part(node, top[1]));
				}
			});
			return { text: describe(total, group, short), details, group };
		};

		if (locked?.kind === 'node') {
			const { text, details } = sentence(locked, [locked.column - 1, locked.column + 1]);
			return `Lecture\u00a0: ${text}${details.length ? `, dont ${details.join(' et ')}` : ''}.`;
		}
		if (locked?.kind === 'link') {
			const id = linkId(locked.column, locked.source, locked.target);
			const link = links.find((l) => l.id === id);
			if (!link) return null;
			const { text } = sentence(locked, []);
			const from = sentence({ kind: 'node', column: locked.column, key: locked.source }, []);
			const there = linkElsewhere(link);
			const compared = there ? `, contre ${there} ${reference?.place}` : '';
			return `Lecture\u00a0: ${text}, soit ${share(link.value, link.source.value)} ${whole(link.source, from.group)}${compared}.`;
		}
		const sentences = [
			"Lecture\u00a0: l'épaisseur d'un ruban est proportionnelle au nombre de victimes.",
		];
		let node: Node | undefined = nodes[0][0];
		for (let column = 0; column < last && node; column++) {
			const from: Node = node;
			const { text, details } = sentence(
				{ kind: 'node', column, key: from.key },
				[column + 1],
				column > 0 && !!subject,
			);
			if (column === 0) {
				sentences.push(`On compte ${text}${details.length ? `, dont ${details[0]}` : ''}.`);
			} else if (details.length) {
				sentences.push(`Au total, ${text}, dont ${details[0]}.`);
			}
			node = largest(links.filter((l) => l.column === column && l.source.id === from.id))?.target;
		}
		return sentences.join(' ');
	});

	const same = (a: Active | null, b: Active) => JSON.stringify(a) === JSON.stringify(b);

	function toggle(next: Active) {
		pinned = same(pinned, next) ? null : next;
	}

	function releaseOutside(event: MouseEvent) {
		if (!pinned) return;
		const target = event.target instanceof Element ? event.target : null;
		if (!target || !chartElement?.contains(target)) return;
		if (!target.closest('[data-flow-item]')) pinned = null;
	}

	function onKey(event: KeyboardEvent, next: Active) {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		event.preventDefault();
		toggle(next);
	}
</script>

<svelte:document
	onclick={releaseOutside}
	onkeydown={(event) => {
		if (event.key === 'Escape') pinned = null;
	}}
/>

<div class="mb-1 flex min-h-14 items-center text-xs text-gray-600 sm:min-h-10" aria-live="polite">
	{#if readout}
		<p data-export="readout">
			<span class="text-base font-semibold text-gray-900">{numFmt.format(readout.value)}</span>
			victime{readout.value > 1 ? 's' : ''}
			<span class="text-gray-500">· {readout.detail}</span>
		</p>
		{#if locked}
			<span class="ml-2 flex shrink-0 items-center gap-1">
				{#if onShow}
					<button
						type="button"
						class="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-1 font-medium text-brand-navy hover:bg-gray-200"
						onclick={onShow}
					>
						<MapIcon size={12} />
						<span class="max-sm:hidden">Voir sur la carte</span>
						<span class="sm:hidden">Carte</span>
					</button>
				{/if}
				<button
					type="button"
					class="inline-flex size-6 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900"
					aria-label="Désélectionner"
					title="Désélectionner"
					onclick={() => (pinned = null)}
				>
					<X size={14} />
				</button>
			</span>
		{/if}
	{/if}
</div>

<div class="-my-2 overflow-x-auto py-2">
	<div class={last > 1 ? 'min-w-[520px]' : ''}>
		<div
			class="relative flex items-baseline justify-between text-[10px] font-medium whitespace-nowrap text-gray-500 uppercase"
			data-export="columns"
		>
			{#each columns as column, i (i)}
				{#if i === 0 || i === last}
					<span>{column.title}</span>
				{:else}
					<span class="absolute -translate-x-1/2" style:left="{(i / last) * 100}%">
						{column.title}
					</span>
				{/if}
			{/each}
		</div>

		<div
			class="relative mt-1"
			style:height="{HEIGHT}px"
			bind:clientWidth={measured}
			bind:this={chartElement}
		>
			{#if layout}
				<svg
					{width}
					height={HEIGHT}
					viewBox="0 0 {width} {HEIGHT}"
					class="block overflow-visible"
					role="group"
					aria-label="Flux de victimes : {columns.map((c) => c.title.toLowerCase()).join(', ')}"
					onpointerleave={() => (hovered = null)}
				>
					{#each layout.links as link (link.id)}
						{@const self = {
							kind: 'link' as const,
							column: link.column,
							source: link.source.key,
							target: link.target.key,
						}}
						{@const lit = highlight?.links.get(link.id) ?? 0}
						<path
							d={ribbon(link, link.value, layout.scale)}
							fill={link.color}
							opacity={highlight ? 0.1 : 0.45}
							class="cursor-pointer transition-opacity duration-150 outline-none focus-visible:stroke-gray-900"
							role="button"
							tabindex="0"
							data-flow-item
							aria-label={linkText(link)}
							aria-pressed={same(pinned, self)}
							onpointerenter={(e) => {
								if (e.pointerType === 'mouse') hovered = self;
							}}
							onfocus={() => (hovered = self)}
							onblur={() => (hovered = null)}
							onclick={() => toggle(self)}
							onkeydown={(e) => onKey(e, self)}
						/>
						{#if lit > 0}
							<path
								d={ribbon(link, lit, layout.scale)}
								fill={link.color}
								opacity="0.8"
								class="pointer-events-none"
							/>
						{/if}
					{/each}

					{#each layout.nodes as nodes, column (column)}
						{@const x = columnX(column)}
						{#each nodes as node (node.id)}
							{@const self = { kind: 'node' as const, column, key: node.key }}
							{@const lit = highlight ? (highlight.nodes.get(node.id) ?? 0) : node.value}
							{@const full = lit === node.value}
							<g
								class="cursor-pointer outline-none"
								role="button"
								tabindex="0"
								data-flow-item
								aria-label="{node.label} : {victims(node.value)}"
								aria-pressed={same(pinned, self)}
								onpointerenter={(e) => {
									if (e.pointerType === 'mouse') hovered = self;
								}}
								onfocus={() => (hovered = self)}
								onblur={() => (hovered = null)}
								onclick={() => toggle(self)}
								onkeydown={(e) => onKey(e, self)}
							>
								<rect
									{x}
									y={node.y}
									width={BAR}
									height={Math.max(node.h, 1)}
									rx="2"
									fill={node.color}
									opacity={full ? 1 : 0.25}
									class="transition-opacity duration-150"
								/>
								{#if !full}
									{#each segments(node, layout.links, layout.scale) as segment (segment.id)}
										<rect
											x={segment.x}
											y={segment.y}
											width={segment.w}
											height={segment.h}
											fill={node.color}
										/>
									{/each}
								{/if}
								<text
									x={column === last ? x - LABEL_GAP : x + BAR + LABEL_GAP}
									y={labelY.get(node.id) ?? node.y + node.h / 2}
									text-anchor={column === last ? 'end' : 'start'}
									dominant-baseline="central"
									opacity={lit > 0 ? 1 : 0.3}
									class="label transition-opacity duration-150"
								>
									<tspan class="name">{node.label}</tspan>
									{#if lit > 0}
										<tspan dx="4" class="count">{numFmt.format(lit)}</tspan>
									{/if}
								</text>
							</g>
						{/each}
					{/each}
				</svg>

				<div class="sr-only">
					{#each columns.slice(0, -1) as column, i (i)}
						<table>
							<caption>
								Victimes par {column.title.toLowerCase()} et {columns[i + 1].title.toLowerCase()}
							</caption>
							<thead>
								<tr><th>{column.title}</th><th>{columns[i + 1].title}</th><th>Victimes</th></tr>
							</thead>
							<tbody>
								{#each layout.links.filter((l) => l.column === i) as link (link.id)}
									<tr>
										<td>{link.source.label}</td>
										<td>{link.target.label}</td>
										<td>{link.value}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					{/each}
				</div>
			{:else}
				<p class="flex h-full items-center justify-center text-sm text-gray-400">
					Aucune victime ne correspond aux filtres.
				</p>
			{/if}
		</div>
	</div>
</div>

<p class="mt-3 min-h-20 text-xs text-gray-500 italic sm:min-h-12">
	<span data-export="note">{reading}</span>
	{#if onMore && !locked}
		<button
			type="button"
			class="font-medium text-brand-navy not-italic underline underline-offset-2 hover:no-underline"
			onclick={onMore}
		>
			Plus d'infos
		</button>
	{/if}
</p>

<style>
	.label {
		font-size: 12px;
		paint-order: stroke;
		stroke: #fff;
		stroke-width: 3px;
		stroke-linejoin: round;
	}
	.name {
		font-weight: 600;
		fill: #111827;
	}
	.count {
		fill: #4b5563;
		font-variant-numeric: tabular-nums;
	}
</style>
