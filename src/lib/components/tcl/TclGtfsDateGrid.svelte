<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import Table from '@lucide/svelte/icons/table-2';
	import type { GtfsDateGrid } from '$lib/server/tcl/gtfsDiff';
	import { durationLabel, PERIOD_COLORS } from './delayMap';

	type Trip = GtfsDateGrid['before'][number];
	type Side = 'before' | 'after';

	interface Props {
		line: string;
		beforeDay: string;
		afterDay: string;
		direction?: GtfsDateGrid['direction'];
		from?: string;
		to?: string;
		label?: string;
	}

	let {
		line,
		beforeDay,
		afterDay,
		direction,
		from,
		to,
		label = 'Grille horaire',
	}: Props = $props();

	const CHANGED_S = 30;
	const DEFAULT_HOUR = 8;
	const STOP_PX = 144;
	const BUS_PX = 40;
	const SIDES: Side[] = ['before', 'after'];
	const SIDE_LABELS: Record<Side, string> = { before: 'Première date', after: 'Seconde date' };
	const dayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
	});

	let open = $state(false);
	let grid = $state<GtfsDateGrid | null>(null);
	let loading = $state(false);
	let failed = $state<string | null>(null);
	let pickedDays = $state<Partial<Record<Side, string>>>({});
	let pickedStops = $state<{ from?: string; to?: string }>({});
	let pickedHour = $state<number | 'all' | null>(null);
	let width = $state(0);

	const days = $derived({
		before: pickedDays.before ?? beforeDay,
		after: pickedDays.after ?? afterDay,
	});
	const labels = $derived({
		before: dayFormat.format(noonOf(days.before)),
		after: dayFormat.format(noonOf(days.after)),
	});
	const otherWeekday = $derived(noonOf(days.before).getDay() !== noonOf(days.after).getDay());

	$effect(() => {
		if (!open) {
			return;
		}
		const controller = new AbortController();
		loading = true;
		failed = null;
		const query = new URLSearchParams({ du: days.before, au: days.after, ligne: line });
		if (direction) {
			query.set('sens', direction);
		} else if (from && to) {
			query.set('de', from);
			query.set('a', to);
		}
		fetch(`/api/tcl/gtfs/comparaison/dates/grille?${query}`, { signal: controller.signal })
			.then(async (response) => {
				if (!response.ok) {
					throw new Error(
						response.status === 404
							? 'aucun fichier horaire archivé ne couvre ces dates'
							: `HTTP ${response.status}`,
					);
				}
				grid = (await response.json()) as GtfsDateGrid;
				loading = false;
			})
			.catch((error: unknown) => {
				if (!controller.signal.aborted) {
					failed = error instanceof Error ? error.message : String(error);
					loading = false;
				}
			});
		return () => controller.abort();
	});

	function noonOf(day: string): Date {
		return new Date(`${day}T12:00:00`);
	}

	function pickDay(side: Side, day: string) {
		if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
			pickedDays = { ...pickedDays, [side]: day };
		}
	}

	function clock(seconds: number): string {
		const total = Math.floor(seconds / 60);
		return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
	}

	function hourLabel(hour: number): string {
		return `entre ${hour % 24} h et ${(hour + 1) % 24} h`;
	}

	function count(trips: number): string {
		return trips === 0 ? 'aucun bus' : `${trips} bus`;
	}

	function gaps(trip: Trip): Trip {
		let previous: number | null = null;
		return trip.map((time) => {
			if (time === null) {
				return null;
			}
			const gap = previous === null ? null : time - previous;
			previous = time;
			return gap;
		});
	}

	function mean(values: (number | null)[]): number | null {
		const known = values.filter((value) => value !== null);
		return known.length > 0 ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
	}

	function signed(seconds: number): string {
		return `${seconds > 0 ? '+' : ''}${durationLabel(seconds)}`;
	}

	const stops = $derived(grid?.stops ?? []);
	const fromRow = $derived.by(() => {
		const picked = stops.indexOf(pickedStops.from ?? from ?? '');
		return picked >= 0 && picked < stops.length - 1 ? picked : 0;
	});
	const toRow = $derived.by(() => {
		const picked = stops.indexOf(pickedStops.to ?? to ?? '', fromRow + 1);
		return picked > fromRow ? picked : stops.length - 1;
	});
	const hours = $derived(
		[
			...new Set(
				[...(grid?.before ?? []), ...(grid?.after ?? [])]
					.map((trip) => trip[fromRow])
					.filter((time) => time !== null)
					.map((time) => Math.floor(time / 3600)),
			),
		].sort((a, b) => a - b),
	);
	const hour = $derived(
		pickedHour !== null && (pickedHour === 'all' || hours.includes(pickedHour))
			? pickedHour
			: hours.includes(DEFAULT_HOUR)
				? DEFAULT_HOUR
				: (hours[0] ?? 'all'),
	);
	const columns = $derived.by(() => {
		const pick = (trips: Trip[]) =>
			trips
				.filter((trip) => {
					const time = trip[fromRow];
					return time !== null && (hour === 'all' || Math.floor(time / 3600) === hour);
				})
				.map((times) => {
					const start = times[fromRow];
					const end = times[toRow];
					return {
						times,
						gaps: gaps(times),
						order: start ?? 0,
						travel: start !== null && end !== null ? end - start : null,
					};
				})
				.sort((a, b) => a.order - b.order);
		return { before: pick(grid?.before ?? []), after: pick(grid?.after ?? []) };
	});
	const rows = $derived(
		stops
			.map((name, index) => {
				const was = mean(columns.before.map((trip) => trip.gaps[index]));
				const is = mean(columns.after.map((trip) => trip.gaps[index]));
				const delta = index > fromRow && was !== null && is !== null ? is - was : null;
				return {
					index,
					name,
					end: index === fromRow || index === toRow,
					served: SIDES.some((side) => columns[side].some((trip) => trip.times[index] !== null)),
					delta: delta !== null && Math.abs(delta) >= CHANGED_S ? delta : null,
				};
			})
			.filter((row) => row.index >= fromRow && row.index <= toRow && (row.served || row.end)),
	);
	const travel = $derived.by(() => {
		const side = (trips: { travel: number | null }[]) => {
			const values = trips.map((trip) => trip.travel).filter((value) => value !== null);
			return values.length > 0
				? { min: Math.min(...values), max: Math.max(...values), mean: mean(values)! }
				: null;
		};
		const before = side(columns.before);
		const after = side(columns.after);
		return { before, after, delta: before && after ? after.mean - before.mean : null };
	});

	const stacked = $derived(
		STOP_PX + SIDES.reduce((sum, side) => sum + Math.max(1, columns[side].length), 0) * BUS_PX >
			width,
	);

	function span(side: { min: number; max: number } | null): string {
		if (!side) {
			return 'aucun bus';
		}
		return side.min === side.max
			? durationLabel(side.min)
			: `${durationLabel(side.min)} à ${durationLabel(side.max)}`;
	}
</script>

{#snippet timetable(sides: Side[])}
	<table class="border-separate border-spacing-0 text-xs tabular-nums">
		<thead>
			<tr>
				<th
					scope="col"
					class="sticky top-0 left-0 z-30 border-b border-gray-200 bg-gray-50 px-2 py-1.5 text-left font-medium text-gray-600"
				>
					Arrêt
				</th>
				{#each sides as side (side)}
					<th
						scope="colgroup"
						colspan={Math.max(1, columns[side].length)}
						class="sticky top-0 z-20 border-b border-l-2 border-gray-200 border-l-gray-300 bg-gray-50 px-2 py-1.5 text-left font-medium whitespace-nowrap text-gray-700"
					>
						<span class="sticky left-30 inline-flex items-center gap-1.5 sm:left-38">
							<span class="size-2 shrink-0 rounded-[2px]" style:background={PERIOD_COLORS[side]}
							></span>
							{labels[side]}
							<span class="font-normal text-gray-500">· {count(columns[side].length)}</span>
						</span>
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each rows as row (row.index)}
				<tr class={row.delta === null ? 'bg-white' : 'bg-amber-50'}>
					<th
						scope="row"
						class={[
							'sticky left-0 z-10 max-w-28 min-w-28 border-b border-gray-100 bg-inherit px-2 py-1 text-left text-gray-900 sm:max-w-36 sm:min-w-36',
							row.end ? 'font-semibold' : 'font-normal',
						]}
					>
						<span class="block truncate" title={row.name}>{row.name}</span>
						{#if row.delta !== null && sides.includes('after')}
							<span class="block font-medium text-amber-900">{signed(row.delta)}</span>
						{/if}
					</th>
					{#each sides as side (side)}
						{#each columns[side] as trip, position (position)}
							{@const time = trip.times[row.index]}
							<td
								class={[
									'border-b border-gray-100 px-1.5 py-1 text-center whitespace-nowrap',
									position === 0 && 'border-l-2 border-l-gray-300',
									row.end && 'font-semibold text-gray-900',
								]}
							>
								{#if time === null}
									<span class="text-gray-300">–</span>
								{:else}
									{clock(time)}
								{/if}
							</td>
						{:else}
							<td class="border-b border-l-2 border-gray-100 border-l-gray-300 px-1.5 py-1"></td>
						{/each}
					{/each}
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				<th
					scope="row"
					class={[
						'sticky left-0 z-30 border-t border-gray-200 bg-gray-50 px-2 py-1.5 text-left font-medium text-gray-700',
						sides.length > 1 && 'bottom-0',
					]}
				>
					Temps de trajet
				</th>
				{#each sides as side (side)}
					{#each columns[side] as trip, position (position)}
						<td
							class={[
								'border-t border-gray-200 bg-gray-50 px-1.5 py-1.5 text-center font-semibold whitespace-nowrap text-gray-900',
								position === 0 && 'border-l-2 border-l-gray-300',
								sides.length > 1 && 'sticky bottom-0 z-20',
							]}
						>
							{trip.travel === null ? '–' : durationLabel(trip.travel)}
						</td>
					{:else}
						<td
							class={[
								'border-t border-l-2 border-gray-200 border-l-gray-300 bg-gray-50',
								sides.length > 1 && 'sticky bottom-0 z-20',
							]}
						></td>
					{/each}
				{/each}
			</tr>
		</tfoot>
	</table>
{/snippet}

<button
	type="button"
	class="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs font-medium whitespace-nowrap text-gray-800 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
	onclick={() => (open = true)}
>
	<Table class="size-3.5" />
	{label}
</button>

<Dialog.Root bind:open>
	<Dialog.Content
		class="flex max-h-[92dvh] flex-col gap-3 overflow-y-auto p-3 sm:max-w-[min(76rem,calc(100%-2rem))] sm:overflow-y-visible sm:p-5"
	>
		<Dialog.Header class="pr-8 text-left">
			<Dialog.Title>
				Horaires prévus · {line}{grid?.terminus ? ` vers ${grid.terminus}` : ''}
			</Dialog.Title>
			<Dialog.Description>
				Choisissez deux dates et deux arrêts pour comparer les heures de passage inscrites à
				l'horaire.
			</Dialog.Description>
		</Dialog.Header>

		<div
			class="grid grid-cols-2 gap-x-3 gap-y-2 text-sm text-gray-700 sm:flex sm:flex-wrap sm:items-end"
		>
			{#each SIDES as side (side)}
				<label class="flex min-w-0 flex-col gap-1">
					<span class="inline-flex items-center gap-1.5">
						<span class="size-2 shrink-0 rounded-[2px]" style:background={PERIOD_COLORS[side]}
						></span>
						{SIDE_LABELS[side]}
					</span>
					<input
						type="date"
						class="w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900"
						value={days[side]}
						min={grid?.range.from}
						max={grid?.range.to}
						onchange={(event) => pickDay(side, event.currentTarget.value)}
					/>
				</label>
			{/each}
			{#if grid && stops.length > 1}
				<label class="flex min-w-0 flex-col gap-1">
					De l'arrêt
					<select
						class="w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900 sm:w-auto sm:max-w-48"
						value={String(fromRow)}
						onchange={(event) =>
							(pickedStops = { ...pickedStops, from: stops[Number(event.currentTarget.value)] })}
					>
						{#each stops.slice(0, -1) as name, index (index)}
							<option value={String(index)}>{name}</option>
						{/each}
					</select>
				</label>
				<label class="flex min-w-0 flex-col gap-1">
					à l'arrêt
					<select
						class="w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900 sm:w-auto sm:max-w-48"
						value={String(toRow)}
						onchange={(event) =>
							(pickedStops = { ...pickedStops, to: stops[Number(event.currentTarget.value)] })}
					>
						{#each stops as name, index (index)}
							{#if index > fromRow}
								<option value={String(index)}>{name}</option>
							{/if}
						{/each}
					</select>
				</label>
				<label class="col-span-2 flex min-w-0 flex-col gap-1 sm:col-span-1">
					Départ de {stops[fromRow]}
					<select
						class="w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900 sm:w-auto"
						value={String(hour)}
						onchange={(event) => {
							const value = event.currentTarget.value;
							pickedHour = value === 'all' ? 'all' : Number(value);
						}}
					>
						{#each hours as option (option)}
							<option value={String(option)}>{hourLabel(option)}</option>
						{/each}
						<option value="all">toute la journée</option>
					</select>
				</label>
			{/if}
		</div>

		{#if failed}
			<p class="text-sm text-red-700">Horaires indisponibles : {failed}.</p>
		{:else if !grid}
			<p class="text-sm text-gray-500">Chargement des horaires…</p>
		{:else if stops.length < 2}
			<p class="text-sm text-gray-600">Aucune course prévue à ces dates dans ce sens.</p>
		{:else}
			<div
				class={[
					'rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800',
					loading && 'opacity-60',
				]}
				aria-live="polite"
			>
				<p>
					De <span class="font-semibold">{stops[fromRow]}</span> à
					<span class="font-semibold">{stops[toRow]}</span> :
					<span class="font-semibold whitespace-nowrap">{span(travel.before)}</span>
					le {labels.before},
					<span class="font-semibold whitespace-nowrap">{span(travel.after)}</span>
					le {labels.after}{#if travel.delta !== null}{#if Math.abs(travel.delta) >= CHANGED_S},
							soit
							<span
								class="rounded bg-amber-100 px-1 py-0.5 font-semibold whitespace-nowrap text-amber-900"
							>
								{signed(travel.delta)}
							</span>
							en moyenne{:else}, sans changement notable{/if}{/if}.
				</p>
				{#if otherWeekday}
					<p class="mt-1 text-xs text-amber-800">
						Les deux dates ne tombent pas le même jour de la semaine : l'écart peut venir du jour
						plutôt que d'un changement d'horaire.
					</p>
				{/if}
			</div>

			<div
				bind:clientWidth={width}
				class={[
					'shrink-0 overflow-x-auto rounded-lg border border-gray-200 sm:min-h-0 sm:flex-1 sm:shrink sm:overflow-auto',
					loading && 'opacity-60',
				]}
			>
				{#if stacked}
					<div class="flex w-max flex-col gap-3">
						{@render timetable(['before'])}
						{@render timetable(['after'])}
					</div>
				{:else}
					{@render timetable(SIDES)}
				{/if}
			</div>
			<p class="text-xs text-gray-600">
				Une colonne par bus, dans l'ordre des passages à {stops[fromRow]}. En jaune : les arrêts où
				le temps prévu depuis l'arrêt précédent change d'au moins 30 secondes entre les deux dates.
			</p>
		{/if}
	</Dialog.Content>
</Dialog.Root>
