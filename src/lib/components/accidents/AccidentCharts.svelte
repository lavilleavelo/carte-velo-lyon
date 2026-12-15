<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Feature, Point } from 'geojson';
	import { SCOPE_VICTIM_VEHICLES, type AccidentProps, type AccidentScope } from './types';
	import {
		COLLISION_GROUPS,
		DRIVER_GROUPS,
		FLOW_DIMENSIONS,
		FLOW_EXTRAS,
		GRAVITY_GROUPS,
		SEVERITY_LEVELS,
		VICTIM_FOCUS,
		victimGroupOf,
		victimGroupOfVehicle,
		type FlowDimensionId,
		type FlowExtraId,
		type FlowSelection,
		type VictimFocusId,
		type VictimSelection,
	} from './chartGroups';
	import FlowChart from './FlowChart.svelte';
	import DotChart from './DotChart.svelte';
	import ChartExport from './ChartExport.svelte';
	import { chartDataFilename, chartImageFilename, renderChartImage } from './chartImage';
	import { accidentsCsv } from './accidentsCsv';
	import type { Benchmark } from './benchmark';
	import TclInfo from '$lib/components/tcl/TclInfo.svelte';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';

	let {
		chart,
		features,
		filters = [],
		scope = 'velo',
		benchmark = null,
		dimension = $bindable('victime'),
		extra = $bindable('aucune'),
		focus = $bindable('toutes'),
		severity = $bindable(true),
		selection = $bindable(null),
		onEditFilters,
		onShowOnMap,
	}: {
		chart: 'flow' | 'dots';
		features: Feature<Point, AccidentProps>[];
		filters?: string[];
		scope?: AccidentScope;
		benchmark?: Benchmark | null;
		dimension?: FlowDimensionId;
		extra?: FlowExtraId;
		focus?: VictimFocusId;
		severity?: boolean;
		selection?: FlowSelection | null;
		onEditFilters?: () => void;
		onShowOnMap?: (selection: VictimSelection) => void;
	} = $props();

	const FLOW_TITLE = 'Victimes selon le type de collision';
	const DOT_TITLE = 'Répartition des victimes par type de collision';
	const HELP_TITLE = 'Comment lire ce graphique';
	const SOURCE = "fichier BAAC, ministère de l'Intérieur";

	const current = $derived(FLOW_DIMENSIONS.find((d) => d.id === dimension) ?? FLOW_DIMENSIONS[0]);

	const extraColumn = $derived.by(() => {
		if (extra === 'gravite' && dimension !== 'gravite') {
			return {
				title: 'Gravité',
				groups: GRAVITY_GROUPS,
				of: (p: AccidentProps): string => p.gravite,
			};
		}
		if (extra === 'conducteur') {
			return {
				title: 'Conducteur adverse',
				groups: DRIVER_GROUPS,
				of: (p: AccidentProps): string => p.opposing_driver ?? 'Non renseigné',
			};
		}
		return null;
	});

	const columns = $derived([
		{ title: current.label, groups: current.groups },
		{ title: 'Type de collision', groups: COLLISION_GROUPS },
		...(extraColumn ? [{ title: extraColumn.title, groups: extraColumn.groups }] : []),
	]);

	const accessors = $derived<((p: AccidentProps) => string)[]>([
		current.of,
		(p) => p.collision_type,
		...(extraColumn ? [extraColumn.of] : []),
	]);

	const focusOptions = $derived.by(() => {
		const keys = new Set(SCOPE_VICTIM_VEHICLES[scope].map(victimGroupOfVehicle));
		return VICTIM_FOCUS.filter((o) => o.key === null || keys.has(o.key));
	});
	const currentFocus = $derived(focusOptions.find((o) => o.id === focus) ?? focusOptions[0]);
	let help = $state(false);

	function keepVisible(strip: HTMLElement) {
		const chip = strip.querySelector(`[data-focus="${currentFocus.id}"]`)?.getBoundingClientRect();
		if (!chip) return;
		const box = strip.getBoundingClientRect();
		const margin = 16;
		if (chip.left < box.left + margin) strip.scrollLeft += chip.left - box.left - margin;
		else if (chip.right > box.right - margin) strip.scrollLeft += chip.right - box.right + margin;
	}
	const focused = $derived(
		currentFocus.key === null
			? features
			: features.filter((f) => victimGroupOf(f.properties) === currentFocus.key),
	);
	const subject = $derived(
		currentFocus.key === null ? undefined : ([currentFocus.one, currentFocus.many] as const),
	);
	const flowTitle = $derived(
		subject
			? `${subject[1].charAt(0).toUpperCase()}${subject[1].slice(1)} selon le type de collision`
			: FLOW_TITLE,
	);

	const national = $derived.by(() => {
		if (!benchmark) return null;
		const counts = new Map<string, number>();
		const links = new Map<string, number>();
		let total = 0;
		for (const [victim, row] of benchmark) {
			if (currentFocus.key !== null && victim !== currentFocus.key) continue;
			let sum = 0;
			for (const count of row.values()) sum += count;
			for (const [collision, count] of row) {
				counts.set(collision, (counts.get(collision) ?? 0) + count);
				links.set(`${victim}\n${collision}`, count / sum);
			}
			total += sum;
		}
		if (total === 0) return null;
		const shares = new Map([...counts].map(([key, count]) => [key, count / total]));
		return { label: 'France', place: 'en France', shares, links };
	});
	const flowReference = $derived(
		national && {
			label: national.label,
			place: national.place,
			column: 1,
			shares: national.shares,
			links: dimension === 'victime' ? national.links : undefined,
		},
	);

	const paths = $derived.by(() => {
		const m = new Map<string, { keys: string[]; value: number }>();
		for (const f of focused) {
			const keys = accessors.map((of) => of(f.properties));
			const id = keys.join('\n');
			const path = m.get(id);
			if (path) path.value += 1;
			else m.set(id, { keys, value: 1 });
		}
		return [...m.values()];
	});

	const selected = $derived.by(() => {
		if (!selection) return null;
		const parts =
			selection.kind === 'node'
				? [{ column: selection.column, key: selection.key }]
				: [
						{ column: selection.column, key: selection.source },
						{ column: selection.column + 1, key: selection.target },
					];
		const labels: string[] = [];
		const tests: ((p: AccidentProps) => boolean)[] = [];
		const focusKey = currentFocus.key;
		if (focusKey !== null) {
			tests.push((p) => victimGroupOf(p) === focusKey);
			if (dimension !== 'victime' || parts[0].column > 0) {
				labels.push(`${FLOW_DIMENSIONS[0].label}\u00a0: ${focusKey}`);
			}
		}
		for (const { column, key } of parts) {
			const of = accessors[column];
			const group = columns[column]?.groups.find((g) => g.key === key);
			if (!of || !group) return null;
			labels.push(`${columns[column].title}\u00a0: ${group.label}`);
			tests.push((p) => of(p) === key);
		}
		const test = (p: AccidentProps) => tests.every((matches) => matches(p));
		const victims = focused.filter((f) => test(f.properties));
		return victims.length > 0 ? { label: labels.join(' · '), test, victims } : null;
	});

	const noun = $derived.by(() => {
		let killed = false;
		let injured = false;
		let unharmed = false;
		for (const f of focused) {
			const gravity = f.properties.gravite;
			if (gravity === 'Tué') killed = true;
			else if (gravity === 'Indemne') unharmed = true;
			else injured = true;
		}
		const e = currentFocus.feminine ? 'e' : '';
		const form = (base: string, s: string) => {
			if (unharmed) return base;
			const words = [killed && `tué${e}${s}`, injured && `blessé${e}${s}`].filter(Boolean);
			return [base, words.join(' ou ')].filter(Boolean).join(' ');
		};
		return { one: form(currentFocus.one, ''), many: form(currentFocus.many, 's') };
	});

	const levels = $derived(
		severity
			? SEVERITY_LEVELS.filter((level) => focused.some((f) => f.properties.gravite === level.key))
			: [],
	);

	const collisions = $derived.by(() => {
		const counts = new Map<string, number[]>();
		for (const f of focused) {
			const key = f.properties.collision_type;
			let parts = counts.get(key);
			if (!parts) {
				parts = levels.map(() => 0);
				counts.set(key, parts);
			}
			const level = levels.findIndex((l) => l.key === f.properties.gravite);
			if (level >= 0) parts[level] += 1;
			parts[levels.length] = (parts[levels.length] ?? 0) + 1;
		}
		return COLLISION_GROUPS.map((g) => {
			const parts = counts.get(g.key) ?? [];
			return { ...g, value: parts[levels.length] ?? 0, parts: parts.slice(0, levels.length) };
		})
			.filter((g) => g.value > 0)
			.sort((a, b) => b.value - a.value);
	});
</script>

{#snippet heading(title: string)}
	<h2 class="text-base leading-snug font-bold text-brand-navy lg:text-lg">{title}</h2>
	<p class="mt-1 text-xs text-gray-500">
		{filters.slice(1).join(' · ')}
		{#if onEditFilters}
			<button
				type="button"
				class="ml-1 inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 align-baseline font-medium text-brand-navy lg:hidden"
				aria-label="Modifier les filtres"
				onclick={onEditFilters}
			>
				<SlidersHorizontal size={11} />
				<span class="max-sm:hidden">Modifier</span>
			</button>
		{/if}
	</p>
{/snippet}

{#snippet setting(label: string, control: Snippet, trailing = false)}
	<div class="flex min-w-0 flex-col gap-1 sm:contents">
		<span class={['font-medium text-gray-500', trailing && 'xl:pl-3']}>{label}</span>
		{@render control()}
	</div>
{/snippet}

{#snippet choice(label: string, selected: boolean, select: () => void, unavailable?: string)}
	<button
		type="button"
		class={[
			'grow rounded px-2 py-1.5 font-medium whitespace-nowrap sm:py-1',
			selected ? 'bg-white text-brand-navy shadow-sm' : 'text-gray-500 hover:text-gray-800',
			unavailable && 'cursor-not-allowed opacity-40',
		]}
		aria-pressed={selected}
		disabled={!!unavailable}
		title={unavailable}
		onclick={select}
	>
		{label}
	</button>
{/snippet}

{#snippet collisionHelp(flow: boolean)}
	<p>
		Le fichier BAAC ne précise pas qui est responsable de l'accident. Le type de collision indique
		seulement l'autre usager impliqué. «&nbsp;Plusieurs véhicules&nbsp;» signifie qu'au moins deux
		autres véhicules sont en cause, et «&nbsp;Seul&nbsp;» qu'il n'y a ni autre véhicule ni piéton
		(une chute, par exemple).
		{#if flow}
			«&nbsp;Piéton&nbsp;» peut apparaître dans les deux colonnes, à gauche pour les piétons
			renversés{scope === 'velo' ? ' par un vélo ou un EDP' : ''} et à droite pour les usagers blessés
			lors d'une collision avec un piéton.
		{/if}
	</p>
{/snippet}

{#snippet franceHelp()}
	<p>
		La part «&nbsp;France&nbsp;» porte sur l'ensemble du pays, pour la même période et les mêmes
		filtres de gravité et d'usagers. Elle n'est pas disponible quand on filtre par heure, âge ou
		sexe.
	</p>
{/snippet}

{#snippet focusControl()}
	<div
		class="flex gap-1.5 max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 max-sm:[scrollbar-width:none] sm:flex-wrap xl:col-span-3"
		role="group"
		aria-label="Victimes"
		{@attach keepVisible}
	>
		{#each focusOptions as option (option.id)}
			<button
				type="button"
				class={[
					'shrink-0 rounded-full px-2.5 py-1.5 font-medium whitespace-nowrap transition-colors sm:py-1',
					option.id === currentFocus.id
						? 'bg-brand-navy text-white'
						: 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900',
				]}
				aria-pressed={option.id === currentFocus.id}
				data-focus={option.id}
				title={option.id === 'pieton' && scope === 'velo'
					? 'Piétons heurtés par un vélo, une trottinette ou un autre EDP'
					: undefined}
				onclick={() => (focus = option.id)}
			>
				{option.label}
			</button>
		{/each}
	</div>
{/snippet}

{#snippet dimensionControl()}
	<div
		class="flex w-full rounded-md bg-gray-100 p-0.5 sm:w-fit"
		role="group"
		aria-label="Regrouper par"
	>
		{#each FLOW_DIMENSIONS as d (d.id)}
			{@render choice(d.label, d.id === dimension, () => (dimension = d.id))}
		{/each}
	</div>
{/snippet}

{#snippet extraControl()}
	<div
		class="flex w-full rounded-md bg-gray-100 p-0.5 sm:w-fit"
		role="group"
		aria-label="Troisième colonne"
	>
		{#each FLOW_EXTRAS as option (option.id)}
			{@render choice(
				option.label,
				option.id === (extraColumn ? extra : 'aucune'),
				() => (extra = option.id),
				option.id === 'gravite' && dimension === 'gravite'
					? 'La gravité est déjà dans la première colonne'
					: undefined,
			)}
		{/each}
	</div>
{/snippet}

{#snippet settings(flow: boolean)}
	<div
		class="mt-3 mb-3 grid grid-cols-[minmax(0,1fr)] gap-y-3 border-b border-gray-100 pb-3 text-xs sm:grid-cols-[auto_minmax(0,1fr)] sm:items-baseline sm:gap-x-3 sm:gap-y-2 xl:grid-cols-[auto_auto_auto_minmax(0,1fr)]"
	>
		{@render setting('Victimes', focusControl)}
		{#if flow}
			{@render setting('Regrouper par', dimensionControl)}
			{@render setting('3ᵉ colonne', extraControl, true)}
		{/if}
	</div>
{/snippet}

<div class="h-full overflow-y-auto bg-white p-4 max-lg:pb-28 lg:p-6">
	<div class="mx-auto max-w-3xl">
		{#if chart === 'flow'}
			<section>
				{@render heading(FLOW_TITLE)}
				{@render settings(true)}
				<FlowChart
					{columns}
					{paths}
					{subject}
					reference={flowReference}
					bind:selection
					onShow={onShowOnMap && selected
						? () => onShowOnMap({ label: selected.label, test: selected.test })
						: undefined}
					onMore={() => (help = true)}
				/>
				<TclInfo title={HELP_TITLE} bind:open={help} trigger={false}>
					<p>
						Les rubans relient les victimes (classées à gauche selon «&nbsp;Regrouper par&nbsp;») au
						type de collision à droite. Leur épaisseur est proportionnelle au nombre de victimes. On
						compte des personnes, donc un accident qui fait trois victimes compte pour trois.
					</p>
					{@render collisionHelp(true)}
					<p>
						Les boutons «&nbsp;Victimes&nbsp;» filtrent le graphique sur un seul type d'usager. En
						choisissant «&nbsp;Piétons&nbsp;», on voit par exemple quels véhicules les ont heurtés.
						La 3ᵉ colonne «&nbsp;Conducteur adverse&nbsp;» indique le sexe du conducteur de l'autre
						véhicule («&nbsp;Aucun&nbsp;» s'il n'y en a pas, «&nbsp;Plusieurs&nbsp;» s'il y en a au
						moins deux). Un clic sur une catégorie ou un ruban bloque la sélection, et «&nbsp;Voir
						sur la carte&nbsp;» affiche alors uniquement ces victimes.
					</p>
					{@render franceHelp()}
				</TclInfo>
				<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
					<ChartExport
						filename={chartImageFilename(flowTitle)}
						data={{
							label: selected ? 'Données de la sélection (CSV)' : 'Données du graphique (CSV)',
							filename: chartDataFilename(flowTitle),
							create: () => accidentsCsv(selected?.victims ?? focused),
						}}
						render={() =>
							renderChartImage({
								component: FlowChart,
								props: { columns, paths, subject },
								title: flowTitle,
								subtitle: filters.join(' · '),
								source: SOURCE,
							})}
					/>
				</div>
			</section>
		{:else}
			<section>
				{@render heading(DOT_TITLE)}
				{@render settings(false)}
				<DotChart
					groups={collisions}
					total={focused.length}
					{noun}
					{levels}
					reference={national}
					groupTitle="type de collision"
					onMore={() => (help = true)}
				/>
				<TclInfo title={HELP_TITLE} bind:open={help} trigger={false}>
					<p>
						Les points sont regroupés par type de collision, et chacun représente le même nombre de
						victimes (indiqué au-dessus du graphique). On compte des personnes, donc un accident qui
						fait trois victimes compte pour trois.
					</p>
					{@render collisionHelp(false)}
					<p>
						Quand un point vaut plusieurs victimes, le nombre de points est arrondi, mais une
						catégorie très rare garde au moins un point. Si la case «&nbsp;Détailler la
						gravité&nbsp;» est cochée, les points de chaque groupe sont classés du plus grave au
						moins grave. Les boutons «&nbsp;Victimes&nbsp;» filtrent le graphique sur un seul type
						d'usager. En choisissant «&nbsp;Piétons&nbsp;», on voit par exemple quels véhicules les
						ont heurtés.
					</p>
					{@render franceHelp()}
				</TclInfo>
				<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
					<ChartExport
						filename={chartImageFilename(DOT_TITLE)}
						data={{
							label: 'Données du graphique (CSV)',
							filename: chartDataFilename(DOT_TITLE),
							create: () => accidentsCsv(focused),
						}}
						render={() =>
							renderChartImage({
								component: DotChart,
								props: {
									groups: collisions,
									total: focused.length,
									noun,
									levels,
									reference: national,
									groupTitle: 'type de collision',
								},
								title: DOT_TITLE,
								subtitle: filters.join(' · '),
								source: SOURCE,
							})}
					/>
					<label class="flex cursor-pointer items-center gap-1.5 text-xs text-gray-600">
						<input type="checkbox" class="size-3.5 accent-brand-navy" bind:checked={severity} />
						Détailler la gravité
					</label>
				</div>
			</section>
		{/if}
	</div>
</div>
