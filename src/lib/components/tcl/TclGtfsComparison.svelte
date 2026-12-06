<script lang="ts">
	import type { GtfsVersion } from '$lib/server/tcl/gtfs';
	import type { GtfsComparison } from '$lib/server/tcl/gtfsDiff';
	import TclLineBadge from './TclLineBadge.svelte';
	import TclLineChart from './TclLineChart.svelte';
	import { PERIOD_COLORS } from './delayMap';

	interface Props {
		versions: GtfsVersion[];
		colors: Record<string, { color: string; text: string }>;
	}

	let { versions, colors }: Props = $props();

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
	const numberFormat = new Intl.NumberFormat('fr-FR');
	const signedFormat = new Intl.NumberFormat('fr-FR', { signDisplay: 'exceptZero' });

	const archived = $derived(versions.filter((version) => version.archived));
	let picked = $state<{ before: number | null; after: number | null }>({
		before: null,
		after: null,
	});
	const beforeId = $derived(picked.before ?? archived[1]?.id ?? null);
	const afterId = $derived(picked.after ?? archived[0]?.id ?? null);

	let comparison = $state<GtfsComparison | null>(null);
	let loading = $state(false);
	let failed = $state<string | null>(null);
	let showAll = $state(false);

	$effect(() => {
		if (beforeId === null || afterId === null) {
			return;
		}
		const controller = new AbortController();
		loading = true;
		failed = null;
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

	const visibleLines = $derived(
		comparison ? (showAll ? comparison.lines : comparison.lines.slice(0, VISIBLE_LINES)) : [],
	);

	function noonOf(day: string): Date {
		return new Date(`${day}T12:00:00`);
	}

	function formatDay(value: unknown): string {
		return value instanceof Date ? dayFormat.format(value) : String(value);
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

	function versionLabel(version: GtfsVersion): string {
		return timeFormat.format(new Date(version.importedAt));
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

	function plural(count: number, word: string): string {
		return `${numberFormat.format(count)} ${word}${count > 1 ? 's' : ''}`;
	}
</script>

{#if archived.length >= 2}
	<h3 class="mt-8 font-semibold text-gray-900">Comparer deux versions</h3>
	<p class="mt-1 mb-3 max-w-3xl text-sm text-gray-600">
		Chaque fichier publié retire les courses des jours déjà passés : la colonne Changements du
		tableau ci-dessus compte aussi ces courses retirées. Ici, les lignes sont comparées seulement
		sur les quatre semaines à venir que les deux versions couvrent.
	</p>
	<div class="flex flex-wrap items-end gap-3 text-sm">
		<label class="flex flex-col gap-1 text-gray-700">
			Version de référence
			<select
				class="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-gray-900"
				value={beforeId}
				onchange={(event) => (picked.before = Number(event.currentTarget.value))}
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
				onchange={(event) => (picked.after = Number(event.currentTarget.value))}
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
				<h4 class="text-sm font-semibold text-gray-900">Courses prévues par jour</h4>
				<p class="mt-0.5 mb-2 text-xs text-gray-600">
					Les jours passés au moment du chargement sont presque vides : le fichier ne les garde pas.
				</p>
				<TclLineChart
					data={comparison.coverage.map((row) => ({
						date: noonOf(row.day),
						before: row.before,
						after: row.after,
					}))}
					x="date"
					series={[
						{
							key: 'before',
							label: `Référence (${timeFormat.format(new Date(comparison.before.importedAt))})`,
							color: PERIOD_COLORS.before,
						},
						{
							key: 'after',
							label: `Comparée (${timeFormat.format(new Date(comparison.after.importedAt))})`,
							color: PERIOD_COLORS.after,
						},
					]}
					yFormat={(value) => numberFormat.format(value)}
					xFormat={formatDay}
					xTicks={6}
					pointRadius={1.5}
					leftPadding={52}
				/>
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
						{plural(comparison.unchanged, 'autre')} restent identiques (même nombre de courses chaque
						jour, même temps de parcours prévu à la minute près).
					{/if}
				</p>
				{#if comparison.lines.length > 0}
					<div class="mt-2 overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs">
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
									<tr>
										<td class="px-3 py-2">
											<TclLineBadge
												line={line.line}
												color={colors[line.line]?.color ?? '#e5e7eb'}
												text={colors[line.line]?.text ?? '#111827'}
											/>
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
								{/each}
							</tbody>
						</table>
					</div>
					{#if comparison.lines.length > VISIBLE_LINES}
						<button
							type="button"
							class="mt-2 text-sm font-medium text-brand-navy hover:underline"
							onclick={() => (showAll = !showAll)}
						>
							{showAll ? 'Réduire la liste' : `Afficher les ${comparison.lines.length} lignes`}
						</button>
					{/if}
					<p class="mt-2 text-xs text-gray-500">
						Courses : total sur la période, référence → comparée. Temps de parcours : médiane des
						courses du trajet le plus fréquent de chaque sens, de terminus à terminus, affiché
						seulement s'il change d'au moins 30 s.
					</p>
				{/if}
			{/if}

			<p class="mt-4 text-sm text-gray-700">
				Arrêts : {plural(comparison.stops.counts.added, 'ajouté')}, {plural(
					comparison.stops.counts.removed,
					'supprimé',
				)},
				{plural(comparison.stops.counts.renamed, 'renommé')}, {plural(
					comparison.stops.counts.moved,
					'déplacé',
				)} de plus de 25 m.
			</p>
			{#if comparison.stops.counts.added + comparison.stops.counts.removed + comparison.stops.counts.renamed + comparison.stops.counts.moved > 0}
				<details class="mt-1 text-sm text-gray-700">
					<summary class="cursor-pointer text-gray-600">Détail des arrêts</summary>
					<ul class="mt-2 space-y-1">
						{#each comparison.stops.added as stop (stop.id)}
							<li>Ajouté : {stop.name} ({stop.id})</li>
						{/each}
						{#each comparison.stops.removed as stop (stop.id)}
							<li>Supprimé : {stop.name} ({stop.id})</li>
						{/each}
						{#each comparison.stops.renamed as stop (stop.id)}
							<li>Renommé : {stop.before} → {stop.after} ({stop.id})</li>
						{/each}
						{#each comparison.stops.moved as stop (stop.id)}
							<li>Déplacé de {numberFormat.format(stop.meters)} m : {stop.name} ({stop.id})</li>
						{/each}
					</ul>
				</details>
			{/if}
		</div>
	{/if}
{/if}
