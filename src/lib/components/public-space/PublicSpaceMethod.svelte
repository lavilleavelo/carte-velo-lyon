<script lang="ts">
	import BookOpen from '@lucide/svelte/icons/book-open';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Tabs from '$lib/components/ui/tabs';
	import PublicSpaceAverageStreet from './PublicSpaceAverageStreet.svelte';
	import PublicSpaceSymbol from './PublicSpaceSymbol.svelte';
	import PublicSpaceToggle from './PublicSpaceToggle.svelte';
	import { PUBLIC_SPACE_REFERENCE_GROUPS } from './publicSpaceReferences';
	import {
		BIKE_LANE_WIDTH,
		BIKE_PATH_TWO_WAY_WIDTH,
		BIKE_PATH_WIDTH,
		BIKE_RACK_AREA,
		CAR_SPACE_AREA,
		FAST_ROAD_SPEED,
		NARROW_SIDEWALK_WIDTH,
		PUBLIC_SPACE_DEFAULT_OPTIONS,
		PUBLIC_SPACE_LABELS,
		TRAM_TRACK_WIDTH,
		ZONE30_BIKE_SHARE,
		publicSpaceCountedKm,
		publicSpaceShares,
		type PublicSpaceLegendKey,
		type PublicSpaceOptions,
		type PublicSpaceZone,
	} from '$lib/utils/publicSpace';

	let {
		lyon,
		metropole,
		open = $bindable(false),
	}: {
		lyon: PublicSpaceZone;
		metropole: PublicSpaceZone;
		open: boolean;
	} = $props();

	const DEFAULT_OPTIONS: PublicSpaceOptions = PUBLIC_SPACE_DEFAULT_OPTIONS;
	const CHAUSSEE_OPTIONS: PublicSpaceOptions = {
		...PUBLIC_SPACE_DEFAULT_OPTIONS,
		denominator: 'chaussee',
	};

	const TABS = [
		{ id: 'bref', label: 'En bref' },
		{ id: 'calcul', label: 'Le calcul' },
		{ id: 'limites', label: 'Les limites' },
		{ id: 'sources', label: 'Études et sources' },
	] as const;
	type Territory = 'lyon' | 'metropole';
	const TERRITORIES: { id: Territory; label: string }[] = [
		{ id: 'metropole', label: 'Métropole de Lyon' },
		{ id: 'lyon', label: 'Lyon' },
	];

	let tab: string = $state('bref');
	let territory = $state<Territory>('metropole');
	const zone = $derived(territory === 'lyon' ? lyon : metropole);
	const where = $derived(territory === 'lyon' ? 'à Lyon' : 'dans la Métropole');
	const integer = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
	const decimal = new Intl.NumberFormat('fr-FR', {
		minimumFractionDigits: 1,
		maximumFractionDigits: 2,
	});
	const metres = (value: number) => decimal.format(value).replace(/,0$/, '');
	const percent = (value: number | null) => (value === null ? '—' : integer.format(value));
	const km = (value: number | undefined) => integer.format(value ?? 0);
	const carStreet = $derived(publicSpaceShares(zone, DEFAULT_OPTIONS).motorisePct);
	const carRoadway = $derived(publicSpaceShares(zone, CHAUSSEE_OPTIONS).motorisePct);
	const countedKm = $derived(publicSpaceCountedKm(zone));
	const coverage = $derived(countedKm > 0 ? (zone.measuredKm / countedKm) * 100 : null);
	const impliedSpaces = $derived(Math.round(lyon.m2.stationnement / CAR_SPACE_AREA / 1000) * 1000);

	const CLASSES: { key: PublicSpaceLegendKey; text: string }[] = [
		{
			key: 'circulee',
			text: `La largeur « circulée » relevée par la Métropole, multipliée par la longueur de la rue, moins les couloirs de bus, les bandes et les pistes cyclables sur chaussée et les voies de tram. Sur les voies limitées à ${FAST_ROAD_SPEED} km/h ou plus, toute la chaussée y est comptée.`,
		},
		{
			key: 'stationnement',
			text: 'Ce qui reste de la chaussée une fois retirée la largeur circulée. Les places ne sont pas comptées une à une, et cette surface inclut aussi les aires de livraison et les arrêts.',
		},
		{
			key: 'pieton',
			text: 'La surface des trottoirs relevée par la Métropole de chaque côté de la rue, et la chaussée des aires piétonnes.',
		},
		{
			key: 'velo',
			text: `Les pistes et les bandes cartographiées dans OpenStreetMap, avec des largeurs types : ${metres(BIKE_LANE_WIDTH)} m pour une bande, ${metres(BIKE_PATH_WIDTH)} m pour une piste, ${metres(BIKE_PATH_TWO_WAY_WIDTH)} m pour une piste à double sens. Les arceaux recensés par la Métropole comptent pour ${metres(BIKE_RACK_AREA)} m² par place.`,
		},
		{
			key: 'bus',
			text: `La largeur du couloir de bus multipliée par sa longueur. Pour le tram, ${metres(TRAM_TRACK_WIDTH)} m par voie le long des rails cartographiés dans OpenStreetMap, hors tunnels et dépôts.`,
		},
		{
			key: 'rencontre',
			text: 'La chaussée des rues où piétons, vélos et voitures partagent le même espace à 20 km/h. Elle est comptée à part, sans l’attribuer à un mode.',
		},
		{
			key: 'parkingHorsVoirie',
			text: 'Les parkings de surface cartographiés dans OpenStreetMap (commerces, résidences, parcs relais), sans les parkings souterrains ou en ouvrage. Ils sont comptés par défaut ; décocher l’option les retire du calcul.',
		},
		{
			key: 'sejour',
			text: 'Affichés sur la carte et laissés hors des pourcentages, car ce ne sont pas des rues.',
		},
	];

	const OPTIONS: { name: string; text: string }[] = [
		{
			name: 'Surface comptée',
			text: 'Toute la rue, de façade à façade, ou la chaussée seule. La chaussée seule laisse de côté les trottoirs, les pistes sur trottoir et les voies de tram.',
		},
		{
			name: 'Zone 30',
			text: `Dans les rues en zone 30 sans piste ni bande cyclable, les vélos roulent sur la chaussée avec les voitures. Par défaut, ${integer.format(ZONE30_BIKE_SHARE * 100)} % de cette chaussée est attribuée au vélo ; décocher l’option la compte entièrement pour la voiture. Ce taux est une convention. Une rue est considérée comme équipée quand une piste ou une bande la longe sur au moins la moitié de sa longueur.`,
		},
		{
			name: 'Parkings hors voirie',
			text: 'Ils ne font pas partie de la rue et leur relevé est incomplet. Ils sont comptés par défaut ; décocher l’option les laisse à part.',
		},
	];
</script>

{#snippet heading(text: string)}
	<h3 class="pt-1 text-sm font-bold text-brand-navy">{text}</h3>
{/snippet}

<button
	type="button"
	class="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3.5 py-1.5 text-sm font-semibold text-brand-navy hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
	onclick={() => (open = true)}
>
	<BookOpen class="size-4" />
	Comprendre la méthode
</button>

<Dialog.Root bind:open>
	<Dialog.Content class="flex h-[85dvh] max-h-[46rem] flex-col gap-3 sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title class="text-brand-navy">Comment ces chiffres sont calculés</Dialog.Title>
			<Dialog.Description>
				La méthode, ses limites, et les études sur le partage de la rue.
			</Dialog.Description>
		</Dialog.Header>

		<Tabs.Root bind:value={tab} class="flex min-h-0 flex-1 flex-col gap-3">
			<div class="-mx-1 overflow-x-auto px-1">
				<Tabs.List class="w-max min-w-full sm:w-full">
					{#each TABS as item (item.id)}
						<Tabs.Trigger value={item.id}>{item.label}</Tabs.Trigger>
					{/each}
				</Tabs.List>
			</div>

			<div class="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2 text-sm leading-relaxed text-gray-700">
				<Tabs.Content value="bref" class="space-y-4">
					<p>
						Pour chaque rue, la Métropole de Lyon publie en données ouvertes la largeur de la
						chaussée, la largeur réellement utilisée pour rouler et la surface des trottoirs. On en
						déduit la place de chaque usage, rue par rue, puis on additionne.
					</p>

					<div class="max-w-xs">
						<PublicSpaceToggle label="Territoire" choices={TERRITORIES} bind:value={territory} />
					</div>

					<ol class="grid gap-2 sm:grid-cols-3">
						<li class="rounded-lg bg-gray-50 p-3">
							<div class="text-xs font-semibold tracking-wide text-gray-500 uppercase">
								1. Mesurer
							</div>
							<p class="mt-1 min-h-[3lh] sm:min-h-0">
								{km(zone.measuredKm)}&nbsp;km de rues {where} ont une largeur mesurée{#if coverage !== null},
									soit {percent(coverage)}&nbsp;% des rues comptées{/if}. Elle est estimée pour
								{km(zone.estimatedKm)}&nbsp;km de plus.
							</p>
						</li>
						<li class="rounded-lg bg-gray-50 p-3">
							<div class="text-xs font-semibold tracking-wide text-gray-500 uppercase">
								2. Découper
							</div>
							<p class="mt-1">
								Chaque rue est partagée en bandes&nbsp;: trottoirs, stationnement, voies de
								circulation, bus et tram, vélo.
							</p>
						</li>
						<li class="rounded-lg bg-gray-50 p-3">
							<div class="text-xs font-semibold tracking-wide text-gray-500 uppercase">
								3. Comparer
							</div>
							<p class="mt-1">
								La part d’un usage est sa surface divisée par le total&nbsp;: les rues, de façade à
								façade, et les parkings hors voirie.
							</p>
						</li>
					</ol>

					<PublicSpaceAverageStreet {zone} options={DEFAULT_OPTIONS} />

					<div class="rounded-lg border border-amber-200 bg-amber-50 p-3">
						{@render heading('Le chiffre de 75 % pour la voiture')}
						<p class="mt-1">
							On lit souvent que 75&nbsp;% de la voirie est dédiée à la voiture. Ici, {where}, elle
							occupe <strong>{percent(carStreet)}&nbsp;%</strong> de l’espace quand on compte les
							rues entières, trottoirs compris, et <strong>{percent(carRoadway)}&nbsp;%</strong>
							quand on retire les trottoirs. Les deux calculs sont justes. La page affiche le premier&nbsp;;
							l’option «&nbsp;Chaussée seulement&nbsp;» donne le second. Dans les deux cas, les parkings
							hors voirie sont comptés et {integer.format(ZONE30_BIKE_SHARE * 100)}&nbsp;% de la
							chaussée des zones 30 sans piste ni bande cyclable va au vélo.
						</p>
					</div>

					<p>
						Ces chiffres mesurent des surfaces. Ils ne disent pas combien de personnes utilisent
						chaque bande.
					</p>
				</Tabs.Content>

				<Tabs.Content value="calcul" class="space-y-4">
					{@render heading('Ce que contient chaque catégorie')}
					<dl class="divide-y divide-gray-100 rounded-lg border border-gray-200">
						{#each CLASSES as item (item.key)}
							<div class="grid gap-1 p-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
								<dt class="flex items-start gap-2 font-semibold text-gray-900">
									<PublicSpaceSymbol segment={item.key} badge size={12} class="mt-0.5" />
									{PUBLIC_SPACE_LABELS[item.key]}
								</dt>
								<dd>{item.text}</dd>
							</div>
						{/each}
					</dl>

					{@render heading('Les trois options de calcul')}
					<dl class="divide-y divide-gray-100 rounded-lg border border-gray-200">
						{#each OPTIONS as item (item.name)}
							<div class="grid gap-1 p-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
								<dt class="font-semibold text-gray-900">{item.name}</dt>
								<dd>{item.text}</dd>
							</div>
						{/each}
					</dl>

					{@render heading('Ce qui est laissé de côté')}
					<ul class="list-disc space-y-1.5 pl-5">
						<li>
							Les voies privées ({km(lyon.facts.excludedPrivateKm)}&nbsp;km à Lyon), qui ne sont pas
							de l’espace public.
						</li>
						<li>
							Les tunnels et les trémies ({km(lyon.facts.excludedTunnelKm)}&nbsp;km), qui n’occupent
							pas la surface.
						</li>
						<li>
							Les autoroutes et les voies rapides dont la largeur n’est pas renseignée ({km(
								lyon.facts.fastRoadKm,
							)}&nbsp;km).
						</li>
						<li>
							Les chemins, les sentiers, les allées de parc et les places sans largeur ({km(
								lyon.facts.pathKm,
							)}&nbsp;km). Les places et les parcs sont montrés à part sur la carte.
						</li>
					</ul>

					{@render heading('Quand la largeur manque')}
					<p>
						La Métropole ne renseigne pas la largeur de toutes les rues. Deux estimations comblent
						une partie du manque, pour {km(lyon.estimatedKm)}&nbsp;km à Lyon et
						{km(metropole.estimatedKm)}&nbsp;km dans la Métropole.
					</p>
					<ul class="list-disc space-y-1.5 pl-5">
						<li>
							Pour une rue ordinaire, on prend la largeur médiane des rues mesurées de la même
							commune, chaussée et trottoirs.
						</li>
						<li>
							Pour une rue piétonne, on mesure l’écart entre les îlots bâtis qui la bordent, sur le
							plan de la Métropole, et on le compte en espace piéton. Au-delà de 30&nbsp;m, l’écart
							n’est pas retenu&nbsp;: c’est une place ou un quai.
						</li>
					</ul>
					<p>Sur la carte, ces rues sont dessinées en plus clair, avec un axe en pointillé.</p>
				</Tabs.Content>

				<Tabs.Content value="limites" class="space-y-4">
					{@render heading('Limites connues')}
					<ul class="list-disc space-y-1.5 pl-5">
						<li>
							Les largeurs estimées sont approximatives. Sur des rues déjà mesurées, la médiane de
							la commune tombe à 1,3&nbsp;m ou moins de la vraie largeur de chaussée une fois sur
							deux, et à plus de 3,6&nbsp;m une fois sur dix. L’écart entre îlots surestime les rues
							qui longent une place ou un quai.
						</li>
						<li>
							Le stationnement est déduit&nbsp;: on retire la largeur circulée de la largeur de la
							chaussée. Le résultat tient pour un quartier ou une ville, moins bien pour une rue
							prise seule.
						</li>
						<li>
							Les largeurs de trottoir sont brutes. Les poteaux, les terrasses et le mobilier ne
							sont pas déduits&nbsp;: un trottoir de {metres(NARROW_SIDEWALK_WIDTH)}&nbsp;m dans les
							données peut laisser moins de place pour passer. Les parts de trottoirs étroits ou
							absents sont calculées hors aires piétonnes et zones de rencontre, où toute la largeur
							est partagée.
						</li>
						<li>
							Chaque rue est comptée sur toute sa longueur, si bien que l’espace d’un carrefour peut
							être compté deux fois.
						</li>
						<li>
							La plateforme du tram n’est pas mesurée&nbsp;: on compte
							{metres(TRAM_TRACK_WIDTH)}&nbsp;m par voie.
						</li>
						<li>
							OpenStreetMap indique rarement la largeur d’une piste ou d’une bande&nbsp;: toutes
							sont comptées avec les largeurs types. Une piste ou une bande est comptée quand elle
							longe une rue du calcul sur au moins la moitié de sa longueur. Une piste tracée à part
							est prise sur la chaussée si elle passe à moins de 1,5&nbsp;m du bord de chaussée, sur
							le trottoir sinon, et toujours sur le trottoir dans une rue piétonne ou une zone de
							rencontre. Une piste décrite sur la rue elle-même est prise sur la chaussée. Les voies
							vertes, partagées avec les piétons, et les tracés à l’écart des rues ne sont pas
							comptés&nbsp;; la carte les montre en tirets.
						</li>
						<li>
							Sur certaines routes étroites, les voitures roulent au centre et se rabattent, pour se
							croiser, sur deux bandes vélo tracées en pointillés. Ces bandes ne sont pas comptées
							quand OpenStreetMap les décrit ainsi. La Métropole recense 73&nbsp;km de ces routes,
							toutes hors de Lyon&nbsp;; sur environ 40&nbsp;% de leur longueur, OpenStreetMap les
							décrit comme des bandes ordinaires, qui sont alors comptées.
						</li>
						<li>
							Les données ne disent pas de quel côté de la rue se trouvent le stationnement ou un
							couloir de bus. Sur la carte, ils sont dessinés de façon symétrique ou à droite.
						</li>
						<li>
							Hors de Lyon, les données sont moins complètes&nbsp;: dans la Métropole, la largeur
							est mesurée pour {km(metropole.measuredKm)}&nbsp;km de rues et estimée pour
							{km(metropole.estimatedKm)}&nbsp;km. {km(metropole.unmeasuredKm)}&nbsp;km
							d’autoroutes, de chemins et d’allées restent hors calcul.
						</li>
					</ul>

					{@render heading('Vérifications faites')}
					<ul class="list-disc space-y-1.5 pl-5">
						<li>
							Sur 85&nbsp;km de rues de Lyon où des contributeurs d’OpenStreetMap ont décrit le
							stationnement côté par côté, notre déduction donne environ 90&nbsp;% de la surface
							obtenue à partir de leurs relevés. Rue par rue, l’écart peut être plus grand.
						</li>
						<li>
							OpenStreetMap décrit un aménagement cyclable à l’emplacement de plus de 90&nbsp;% des
							bandes et des pistes recensées par la Métropole, et la longueur comptée ici dépasse la
							sienne de près de 20&nbsp;%. À l’inverse, environ 90&nbsp;km de bandes et de pistes
							recensées par la Métropole ne sont pas comptés ici&nbsp;: OpenStreetMap les décrit
							comme des voies vertes, les trace à l’écart d’une rue, ou ne les décrit pas. Pour les
							pistes que la Métropole place elle-même sur la chaussée ou sur le trottoir, notre
							règle fait le même choix sur les trois quarts de leur longueur.
						</li>
						<li>
							À {integer.format(CAR_SPACE_AREA)}&nbsp;m² par place, la surface de stationnement de
							Lyon correspond à environ {integer.format(impliedSpaces)} places. L’Agence d’urbanisme
							de Lyon en recensait 85&nbsp;000 en voirie en juillet 2020.
						</li>
						<li>
							En 2021, le bureau d’études ADETEC obtenait 49,5&nbsp;% pour la voiture et 40,5&nbsp;%
							pour la marche à Lyon. Nos chiffres en sont proches. Comme cette étude part des mêmes
							données de la Métropole, elle ne les confirme pas de façon indépendante.
						</li>
					</ul>
				</Tabs.Content>

				<Tabs.Content value="sources" class="space-y-5">
					{#each PUBLIC_SPACE_REFERENCE_GROUPS as group (group.id)}
						<section class="space-y-2">
							{@render heading(group.title)}
							{#if group.intro}
								<p>{group.intro}</p>
							{/if}
							<ul class="space-y-2.5">
								{#each group.items as item (item.url)}
									<li class="border-l-2 border-gray-200 pl-3">
										<a
											href={item.url}
											target="_blank"
											rel="noopener noreferrer"
											class="inline-flex items-baseline gap-1 font-semibold text-brand-navy underline decoration-gray-300 underline-offset-2 hover:decoration-brand-navy focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
										>
											<span>{item.title}</span>
											<ExternalLink class="size-3 shrink-0 self-center" aria-hidden="true" />
										</a>
										<div class="text-xs text-gray-500">{item.byline}</div>
										<p class="mt-0.5">{item.note}</p>
									</li>
								{/each}
							</ul>
						</section>
					{/each}
				</Tabs.Content>
			</div>
		</Tabs.Root>
	</Dialog.Content>
</Dialog.Root>
