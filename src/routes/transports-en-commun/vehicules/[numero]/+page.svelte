<script lang="ts">
	import TclLineBadge from '$lib/components/tcl/TclLineBadge.svelte';
	import TclStat from '$lib/components/tcl/TclStat.svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const FALLBACK = { color: '#6b7280', text: '#ffffff' };

	const numberFormat = new Intl.NumberFormat('fr-FR');
	const dayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		timeZone: 'Europe/Paris',
	});
	const sinceFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'long',
		timeZone: 'Europe/Paris',
	});
	const clockFormat = new Intl.DateTimeFormat('fr-FR', {
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Paris',
	});

	const history = $derived(data.history);
	const trips = $derived(
		history.days.reduce(
			(sum, day) => sum + day.lines.reduce((count, item) => count + item.trips, 0),
			0,
		),
	);
	const lines = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const day of history.days) {
			for (const item of day.lines) {
				counts.set(item.line, (counts.get(item.line) ?? 0) + item.trips);
			}
		}
		return [...counts].sort((a, b) => b[1] - a[1]).map(([line, count]) => ({ line, count }));
	});

	function label(code: string): string {
		return code.startsWith('NAVI') || code === '7601' ? 'Navigône' : code;
	}

	function colorsOf(code: string) {
		return data.colors[code] ?? FALLBACK;
	}

	function clock(seconds: number): string {
		return clockFormat.format(seconds * 1000).replace(':', ' h ');
	}

	function delayLabel(seconds: number | null): string {
		if (seconds === null) {
			return '—';
		}
		if (Math.abs(seconds) < 60) {
			return 'à l’heure';
		}
		const minutes = Math.round(Math.abs(seconds) / 60);
		return seconds > 0 ? `+${minutes} min` : `−${minutes} min`;
	}

	function liveHref(line: string): string {
		const params = new URLSearchParams({ ligne: line, vehicule: `${line}.${history.vehicle}` });
		return `${resolve('/transports-en-commun')}?${params}`;
	}
</script>

<div class="py-4 md:py-6">
	<nav class="mb-3 text-sm text-gray-600" aria-label="Fil d’Ariane">
		<a href={resolve('/transports-en-commun/vehicules')} class="hover:text-gray-900 hover:underline"
			>Véhicules TCL</a
		>
		<span aria-hidden="true"> › </span>
		<span class="text-gray-900">n° {history.vehicle}</span>
	</nav>

	<header
		class="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 rounded-2xl bg-brand-navy px-5 py-4 text-white shadow-lg md:px-8 md:py-5"
	>
		<div class="min-w-0">
			<h1 class="text-2xl font-bold md:text-3xl">Véhicule n° {history.vehicle}</h1>
			<p class="mt-1 text-sm text-white/90">
				Lignes et courses relevées dans le flux temps réel depuis le {sinceFormat.format(
					new Date(`${history.since}T12:00:00`),
				)}.
			</p>
		</div>
		{#if history.live}
			<a
				href={liveHref(history.live.line)}
				class="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium text-brand-navy hover:bg-white/90"
			>
				<span class="size-2 rounded-full bg-emerald-500"></span>
				En circulation sur la ligne {label(history.live.line)} · voir sur la carte →
			</a>
		{/if}
	</header>

	<div class="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
		<TclStat label="Jours en service" value={String(history.days.length)} note="sur 30 jours" />
		<TclStat label="Courses" value={numberFormat.format(trips)} />
		<TclStat
			label="Lignes"
			value={String(lines.length)}
			note={lines.length > 0 ? `surtout la ${label(lines[0].line)}` : null}
		/>
		<TclStat
			label="Dernier passage"
			value={history.live
				? 'En ce moment'
				: history.days.length > 0
					? clock(history.days[0].last)
					: '—'}
			note={history.live || history.days.length === 0
				? null
				: dayFormat.format(history.days[0].last * 1000)}
		/>
	</div>

	{#if lines.length > 0}
		<section class="mb-8">
			<h2 class="mb-3 text-lg font-bold text-gray-900 md:text-xl">Lignes parcourues</h2>
			<div class="flex flex-wrap gap-2">
				{#each lines as item (item.line)}
					{@const colors = colorsOf(item.line)}
					<a
						href={resolve('/transports-en-commun/lignes/[ligne]', { ligne: item.line })}
						class="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white py-1 pr-3 pl-1 text-sm text-gray-700 shadow-xs hover:bg-gray-50"
					>
						<TclLineBadge
							line={item.line}
							label={label(item.line)}
							color={colors.color}
							text={colors.text}
							class="min-w-10 px-1.5 py-0.5 text-xs"
						/>
						{item.count} course{item.count > 1 ? 's' : ''}
					</a>
				{/each}
			</div>
		</section>
	{/if}

	<section class="mb-8">
		<h2 class="mb-3 text-lg font-bold text-gray-900 md:text-xl">Jour par jour</h2>
		{#if history.days.length === 0}
			<p class="text-sm text-gray-600">Pas encore de course relevée pour ce véhicule.</p>
		{:else}
			<ul class="space-y-2">
				{#each history.days as day (day.day)}
					<li class="rounded-xl border border-gray-200 bg-white shadow-xs">
						<details class="group">
							<summary
								class="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm marker:hidden"
							>
								<span class="w-48 font-medium text-gray-900 first-letter:uppercase"
									>{dayFormat.format(new Date(`${day.day}T12:00:00`))}</span
								>
								<span class="text-gray-600 tabular-nums"
									>{clock(day.first)} – {clock(day.last)}</span
								>
								<span class="flex flex-wrap gap-1">
									{#each day.lines as item (item.line)}
										{@const colors = colorsOf(item.line)}
										<span class="inline-flex items-center gap-1 text-xs text-gray-600">
											<TclLineBadge
												line={item.line}
												label={label(item.line)}
												color={colors.color}
												text={colors.text}
												class="min-w-9 px-1 py-0.5 text-xs"
											/>
											×{item.trips}
										</span>
									{/each}
								</span>
								<ChevronDown
									class="ml-auto size-4 shrink-0 text-gray-400 transition-transform group-open:rotate-180"
								/>
							</summary>
							<table class="w-full border-t border-gray-100 text-sm">
								<thead class="text-left text-xs text-gray-500">
									<tr>
										<th class="px-4 py-1.5 font-medium">Ligne</th>
										<th class="px-4 py-1.5 font-medium">Sens</th>
										<th class="px-4 py-1.5 font-medium">Vu de</th>
										<th class="px-4 py-1.5 text-right font-medium">Retard habituel</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-gray-50">
									{#each day.journeys as journey, index (index)}
										{@const colors = colorsOf(journey.line)}
										<tr class={journey.cancelled ? 'text-gray-400' : 'text-gray-700'}>
											<td class="px-4 py-1">
												<TclLineBadge
													line={journey.line}
													label={label(journey.line)}
													color={colors.color}
													text={colors.text}
													class="min-w-9 px-1 py-0.5 text-xs"
												/>
											</td>
											<td class="px-4 py-1">
												{journey.direction === 'inbound' ? 'retour' : 'aller'}
												{#if journey.cancelled}
													<span class="ml-1 text-xs">(annoncée supprimée)</span>
												{/if}
											</td>
											<td class="px-4 py-1 tabular-nums"
												>{clock(journey.first)} – {clock(journey.last)}</td
											>
											<td class="px-4 py-1 text-right tabular-nums">{delayLabel(journey.delay)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</details>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>
