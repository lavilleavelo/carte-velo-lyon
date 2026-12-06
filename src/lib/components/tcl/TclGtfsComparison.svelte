<script lang="ts">
	import type { GtfsVersion } from '$lib/server/tcl/gtfs';
	import type { GtfsComparison } from '$lib/server/tcl/gtfsDiff';
	import TclGtfsLineDetail from './TclGtfsLineDetail.svelte';
	import TclLineBadge from './TclLineBadge.svelte';

	type Colors = Record<string, { color: string; text: string }>;
	type LineChange = GtfsComparison['lines'][number];

	interface Props {
		archived: GtfsVersion[];
		beforeId: number;
		afterId: number;
		onpick: (side: 'before' | 'after', id: number) => void;
		colors: Colors;
		followed: string[];
	}

	let { archived, beforeId, afterId, onpick, colors, followed }: Props = $props();

	const VISIBLE_LINES = 15;

	const timeFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Paris',
	});
	const dayFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		timeZone: 'Europe/Paris',
	});
	const longDayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'Europe/Paris',
	});
	const numberFormat = new Intl.NumberFormat('fr-FR');
	const signedFormat = new Intl.NumberFormat('fr-FR', { signDisplay: 'exceptZero' });

	let comparison = $state<GtfsComparison | null>(null);
	let loading = $state(false);
	let failed = $state<string | null>(null);
	let showAll = $state(false);
	let openLine = $state<string | null>(null);

	$effect(() => {
		const controller = new AbortController();
		loading = true;
		failed = null;
		openLine = null;
		fetch(`/api/tcl/gtfs/comparaison?avant=${beforeId}&apres=${afterId}`, {
			signal: controller.signal,
		})
			.then(async (response) => {
				if (!response.ok) {
					throw new Error(`HTTP ${response.status}`);
				}
				comparison = (await response.json()) as GtfsComparison;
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

	const followedSet = $derived(new Set(followed));
	const orderedLines = $derived(
		comparison
			? [
					...comparison.lines.filter((line) => followedSet.has(line.line)),
					...comparison.lines.filter((line) => !followedSet.has(line.line)),
				]
			: [],
	);
	const visibleLines = $derived(showAll ? orderedLines : orderedLines.slice(0, VISIBLE_LINES));
	const changeOf = $derived(new Map(comparison?.lines.map((line) => [line.line, line]) ?? []));

	const bars = $derived.by(() => {
		if (!comparison) {
			return { rows: [], max: 0 };
		}
		const from = comparison.common?.from ?? '9999-12-31';
		const rows = comparison.coverage.map((row, index) => ({
			...row,
			index,
			delta: row.after - row.before,
			comparable: row.day >= from,
			monday: noonOf(row.day).getDay() === 1,
		}));
		const max = Math.max(
			0,
			...rows.filter((row) => row.comparable).map((row) => Math.abs(row.delta)),
		);
		return { rows, max };
	});

	function noonOf(day: string): Date {
		return new Date(`${day}T12:00:00`);
	}

	function versionLabel(version: { importedAt: string }): string {
		return timeFormat.format(new Date(version.importedAt));
	}

	function plural(count: number, word: string): string {
		return `${numberFormat.format(count)} ${word}${count > 1 ? 's' : ''}`;
	}

	function formatMinutes(seconds: number | null): string {
		if (seconds === null) {
			return '—';
		}
		const minutes = Math.round(seconds / 60);
		return minutes >= 60
			? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`
			: `${minutes} min`;
	}

	function changedDays(days: string[]): string {
		if (days.length === 0) {
			return '—';
		}
		if (days.length > 4) {
			return `${days.length} jours, dès le ${dayFormat.format(noonOf(days[0]))}`;
		}
		return days.map((day) => dayFormat.format(noonOf(day))).join(', ');
	}

	function barTitle(row: (typeof bars.rows)[number]): string {
		const day = longDayFormat.format(noonOf(row.day));
		if (!row.comparable) {
			return `${day} : déjà commencé ou passé au chargement de la version la plus récente, non comparable`;
		}
		return row.delta === 0
			? `${day} : ${numberFormat.format(row.after)} courses dans les deux versions`
			: `${day} : ${numberFormat.format(row.after)} courses au lieu de ${numberFormat.format(row.before)} (${signedFormat.format(row.delta)})`;
	}

	function lineSummary(change: LineChange | undefined): string {
		if (!change) {
			return 'inchangée';
		}
		const parts: string[] = [];
		if (change.after !== change.before) {
			parts.push(
				`${signedFormat.format(change.after - change.before)} courses (${changedDays(change.days)})`,
			);
		} else if (change.days.length > 0) {
			parts.push(`courses déplacées (${changedDays(change.days)})`);
		}
		if (change.durations.length > 0) {
			parts.push('temps de parcours modifié');
		}
		return parts.join(', ');
	}

	function stopsSummary(counts: GtfsComparison['stops']['counts']): string {
		const agree = (count: number, word: string) => `${word}${count > 1 ? 's' : ''}`;
		return (
			[
				`${plural(counts.removed, 'arrêt')} ${agree(counts.removed, 'supprimé')}`,
				`${plural(counts.added, 'arrêt')} ${agree(counts.added, 'ajouté')}`,
				`${plural(counts.renamed, 'quai')} ${agree(counts.renamed, 'renommé')}`,
				`${plural(counts.moved, 'quai')} ${agree(counts.moved, 'déplacé')} de plus de 25 m`,
			].join(', ') + '.'
		);
	}

	function badge(line: string) {
		return { color: colors[line]?.color ?? '#e5e7eb', text: colors[line]?.text ?? '#111827' };
	}

	function toggle(line: string) {
		openLine = openLine === line ? null : line;
		if (openLine && !showAll && !visibleLines.some((change) => change.line === line)) {
			showAll = true;
		}
	}
</script>

<div class="flex flex-wrap items-end gap-3 text-sm">
	<label class="flex flex-col gap-1 text-gray-700">
		Version de référence
		<select
			class="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900"
			value={beforeId}
			onchange={(event) => onpick('before', Number(event.currentTarget.value))}
		>
			{#each archived as version (version.id)}
				<option value={version.id}>{versionLabel(version)}</option>
			{/each}
		</select>
	</label>
	<label class="flex flex-col gap-1 text-gray-700">
		Version comparée
		<select
			class="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900"
			value={afterId}
			onchange={(event) => onpick('after', Number(event.currentTarget.value))}
		>
			{#each archived as version (version.id)}
				<option value={version.id}>{versionLabel(version)}</option>
			{/each}
		</select>
	</label>
	{#if loading}
		<span class="pb-2 text-gray-500">Lecture des deux fichiers horaires…</span>
	{:else if failed}
		<span class="pb-2 text-red-700">Comparaison impossible : {failed}</span>
	{/if}
</div>

{#if comparison}
	<div class={['mt-4 transition-opacity', loading && 'opacity-50']}>
		<div class="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
			<h4 class="text-sm font-semibold text-gray-900">Écart de courses prévues, jour par jour</h4>
			<p class="mt-0.5 mb-3 text-xs text-gray-600">
				Courses de la version comparée moins celles de la version de référence. Les jours grisés
				étaient déjà commencés ou passés au chargement de la version la plus récente : le fichier ne
				les garde pas.
			</p>
			{#if bars.max === 0}
				<p class="mb-2 text-sm text-gray-700">Aucun écart sur les jours comparables.</p>
			{/if}
			<div class="flex gap-2">
				<div
					class="flex h-32 w-12 shrink-0 flex-col justify-between text-right text-[11px] text-gray-500 tabular-nums"
				>
					<span>{bars.max > 0 ? signedFormat.format(bars.max) : ''}</span>
					<span>0</span>
					<span>{bars.max > 0 ? signedFormat.format(-bars.max) : ''}</span>
				</div>
				<div class="min-w-0 flex-1">
					<div class="flex h-32 gap-px" aria-hidden="true">
						{#each bars.rows as row (row.day)}
							<div
								class={[
									'flex flex-1 flex-col',
									row.comparable ? 'hover:bg-gray-100' : 'hatched bg-gray-50',
								]}
								title={barTitle(row)}
							>
								<div class="flex flex-1 items-end">
									{#if row.comparable && row.delta > 0}
										<div
											class="w-full bg-emerald-600"
											style:height="{(row.delta / bars.max) * 100}%"
										></div>
									{/if}
								</div>
								<div class="h-px bg-gray-300"></div>
								<div class="flex flex-1 items-start">
									{#if row.comparable && row.delta < 0}
										<div
											class="w-full bg-red-600"
											style:height="{(-row.delta / bars.max) * 100}%"
										></div>
									{/if}
								</div>
							</div>
						{/each}
					</div>
					<div class="relative h-4 text-[11px] text-gray-500" aria-hidden="true">
						{#each bars.rows.filter((row) => row.monday) as row (row.day)}
							<span
								class="absolute whitespace-nowrap"
								style:left="{(row.index / bars.rows.length) * 100}%"
							>
								{dayFormat.format(noonOf(row.day))}
							</span>
						{/each}
					</div>
				</div>
			</div>
			<p class="sr-only">
				{bars.rows
					.filter((row) => row.comparable && row.delta !== 0)
					.map((row) => barTitle(row))
					.join(' ; ') || 'Aucun écart sur les jours comparables.'}
			</p>
		</div>

		{#if comparison.common}
			<p class="mt-4 text-sm text-gray-700">
				Du {dayFormat.format(noonOf(comparison.common.from))} au
				{dayFormat.format(noonOf(comparison.common.to))} :
				{#if comparison.lines.length === 0}
					aucune ligne ne change.
				{:else}
					{plural(comparison.lines.length, 'ligne')}
					{comparison.lines.length > 1 ? 'changent' : 'change'},
					{plural(comparison.unchanged, 'autre')} restent identiques (même nombre de courses chaque jour,
					même temps de parcours prévu à la minute près).
				{/if}
			</p>

			{#if followed.length > 0}
				<div class="mt-3 rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-xs">
					<p class="font-medium text-gray-900">Lignes sélectionnées en haut de page</p>
					<ul class="mt-2 space-y-1.5">
						{#each followed as line (line)}
							{@const change = changeOf.get(line)}
							<li class="flex flex-wrap items-center gap-2">
								<TclLineBadge {line} {...badge(line)} />
								{#if change}
									<button
										type="button"
										class="text-left text-gray-700 underline decoration-gray-300 underline-offset-2 hover:decoration-gray-600"
										onclick={() => toggle(line)}
									>
										{lineSummary(change)}
									</button>
								{:else}
									<span class="text-gray-500">{lineSummary(change)}</span>
								{/if}
							</li>
						{/each}
					</ul>
				</div>
			{/if}

			{#if comparison.lines.length > 0}
				<div class="mt-3 overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs">
					<table class="min-w-full text-sm">
						<thead class="bg-gray-50 text-left text-gray-600">
							<tr>
								<th class="px-3 py-2 font-medium">Ligne</th>
								<th class="px-3 py-2 text-right font-medium">Courses</th>
								<th class="px-3 py-2 font-medium">Jours touchés</th>
								<th class="px-3 py-2 font-medium">Temps de parcours prévu</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-gray-100">
							{#each visibleLines as line (line.line)}
								{@const delta = line.after - line.before}
								<tr class={[followedSet.has(line.line) && 'bg-amber-50/60']}>
									<td class="px-3 py-2 whitespace-nowrap">
										<button
											type="button"
											class="inline-flex items-center gap-1.5 rounded focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
											aria-expanded={openLine === line.line}
											onclick={() => toggle(line.line)}
										>
											<TclLineBadge line={line.line} {...badge(line.line)} />
											<span class="text-xs text-gray-500" aria-hidden="true">
												{openLine === line.line ? '▾' : '▸'}
											</span>
											<span class="sr-only">Détail de la ligne {line.line}</span>
										</button>
									</td>
									<td class="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
										{numberFormat.format(line.before)} → {numberFormat.format(line.after)}
										{#if delta !== 0}
											<span
												class={[
													'ml-1 font-medium',
													delta > 0 ? 'text-emerald-700' : 'text-red-700',
												]}
											>
												{signedFormat.format(delta)}
											</span>
										{/if}
									</td>
									<td class="px-3 py-2 whitespace-nowrap text-gray-700">
										{changedDays(line.days)}
									</td>
									<td class="px-3 py-2 text-gray-700">
										{#each line.durations as duration (duration.direction)}
											<div>
												{duration.from} → {duration.to} :
												<span class="whitespace-nowrap tabular-nums">
													{formatMinutes(duration.before)} → {formatMinutes(duration.after)}
												</span>
											</div>
										{:else}
											inchangé
										{/each}
									</td>
								</tr>
								{#if openLine === line.line}
									<tr>
										<td colspan="4" class="bg-gray-50 px-3">
											<TclGtfsLineDetail {beforeId} {afterId} line={line.line} />
										</td>
									</tr>
								{/if}
							{/each}
						</tbody>
					</table>
				</div>
				{#if orderedLines.length > VISIBLE_LINES}
					<button
						type="button"
						class="mt-2 text-sm font-medium text-brand-navy hover:underline"
						onclick={() => (showAll = !showAll)}
					>
						{showAll ? 'Réduire la liste' : `Afficher les ${orderedLines.length} lignes`}
					</button>
				{/if}
				<p class="mt-2 text-xs text-gray-500">
					Cliquez sur une ligne pour le détail par jour, par heure et par arrêt. Courses : total sur
					la période, référence → comparée. Temps de parcours : médiane des courses du trajet le
					plus fréquent de chaque sens, de terminus à terminus, affiché seulement s'il change d'au
					moins une minute.
				</p>
			{/if}
		{/if}

		{#snippet stopLines(lines: string[])}
			<span class="inline-flex flex-wrap gap-1">
				{#each lines as line (line)}
					<TclLineBadge {line} {...badge(line)} class="px-1 py-px text-[11px]" />
				{:else}
					<span class="text-xs text-gray-500">aucune ligne</span>
				{/each}
			</span>
		{/snippet}

		<h4 class="mt-5 text-sm font-semibold text-gray-900">Arrêts</h4>
		<p class="mt-1 text-sm text-gray-700">{stopsSummary(comparison.stops.counts)}</p>
		{#each [{ title: 'Supprimés', stops: comparison.stops.removed }, { title: 'Ajoutés', stops: comparison.stops.added }] as group (group.title)}
			{#if group.stops.length > 0}
				<p class="mt-3 text-xs font-medium tracking-wide text-gray-500 uppercase">{group.title}</p>
				<ul class="mt-1 divide-y divide-gray-100 text-sm">
					{#each group.stops as stop (stop.name)}
						<li class="flex flex-wrap items-center justify-between gap-2 py-1">
							<span class="text-gray-800">
								{stop.name}
								{#if stop.ids.length > 1}
									<span class="text-xs text-gray-500">({stop.ids.length} quais)</span>
								{/if}
							</span>
							{@render stopLines(stop.lines)}
						</li>
					{/each}
				</ul>
			{/if}
		{/each}
		{#if comparison.stops.renamed.length > 0}
			<p class="mt-3 text-xs font-medium tracking-wide text-gray-500 uppercase">Renommés</p>
			<ul class="mt-1 divide-y divide-gray-100 text-sm">
				{#each comparison.stops.renamed as stop (stop.id)}
					<li class="flex flex-wrap items-center justify-between gap-2 py-1">
						<span class="text-gray-800">{stop.before} → {stop.after}</span>
						{@render stopLines(stop.lines)}
					</li>
				{/each}
			</ul>
		{/if}
		{#if comparison.stops.moved.length > 0}
			<p class="mt-3 text-xs font-medium tracking-wide text-gray-500 uppercase">Déplacés</p>
			<ul class="mt-1 divide-y divide-gray-100 text-sm">
				{#each comparison.stops.moved as stop (stop.id)}
					<li class="flex flex-wrap items-center justify-between gap-2 py-1">
						<span class="text-gray-800">
							{stop.name}
							<span class="text-xs text-gray-500">de {numberFormat.format(stop.meters)} m</span>
						</span>
						{@render stopLines(stop.lines)}
					</li>
				{/each}
			</ul>
		{/if}
		{#if comparison.stops.counts.added + comparison.stops.counts.removed + comparison.stops.counts.renamed + comparison.stops.counts.moved > 0}
			<p class="mt-2 text-xs text-gray-500">
				Lignes : celles qui desservent l'arrêt dans la version où il existe.
			</p>
		{/if}
	</div>
{/if}

<style>
	.hatched {
		background-image: repeating-linear-gradient(135deg, #e5e7eb 0 3px, transparent 3px 6px);
	}
</style>
