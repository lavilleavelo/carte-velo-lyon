export interface PublicSpaceReference {
	title: string;
	byline: string;
	url: string;
	note: string;
}

export interface PublicSpaceReferenceGroup {
	id: string;
	title: string;
	intro?: string;
	items: PublicSpaceReference[];
}

const GRAND_LYON = 'https://data.grandlyon.com/portail/fr/jeux-de-donnees';

export const PUBLIC_SPACE_REFERENCE_GROUPS: PublicSpaceReferenceGroup[] = [
	{
		id: 'donnees',
		title: 'Les données utilisées',
		intro:
			'Toutes sont ouvertes : chacun peut refaire le calcul. Les données de la Métropole sont publiées sous Licence Ouverte, celles d’OpenStreetMap sous licence ODbL.',
		items: [
			{
				title: 'Chaussées et trottoirs de la Métropole de Lyon',
				byline: 'Métropole de Lyon · mise à jour en continu',
				url: `${GRAND_LYON}/chaussees-trottoirs-metropole-lyon/info`,
				note: 'La base du calcul : pour chaque tronçon de rue, largeur de chaussée, largeur circulée, couloirs de bus, surface des trottoirs et réglementation.',
			},
			{
				title: 'Aménagements cyclables de la Métropole de Lyon',
				byline: 'Métropole de Lyon · mise à jour en continu',
				url: `${GRAND_LYON}/amenagements-cyclables-metropole-lyon/info`,
				note: 'Bandes, pistes et voies vertes recensées par la Métropole. Ce jeu n’entre pas dans le calcul : il sert à vérifier la couverture d’OpenStreetMap et la place des pistes, sur la chaussée ou sur le trottoir.',
			},
			{
				title: 'Parcs de stationnement vélos de la Métropole de Lyon',
				byline: 'Métropole de Lyon · mise à jour en continu',
				url: `${GRAND_LYON}/parcs-stationnement-velos-metropole-lyon/info`,
				note: 'Les arceaux et leur nombre de places.',
			},
			{
				title: 'Parcs, places et jardins avec indice de canopée',
				byline: 'Métropole de Lyon',
				url: `${GRAND_LYON}/parcs-places-jardins-indice-canopee-metropole-lyon/info`,
				note: 'Les espaces de séjour affichés sur la carte, hors des pourcentages.',
			},
			{
				title: 'OpenStreetMap',
				byline: '© les contributeurs d’OpenStreetMap · licence ODbL',
				url: 'https://www.openstreetmap.org/copyright',
				note: 'Les pistes et bandes cyclables, les voies vertes, les voies de tram et les parkings de surface hors voirie, relevés par des bénévoles.',
			},
		],
	},
	{
		id: 'france',
		title: 'Études sur Lyon et la France',
		items: [
			{
				title: 'Parts modales et partage de l’espace dans les grandes villes françaises',
				byline: 'B. Cordier, ADETEC, pour l’association Qualité Mobilité · 2021',
				url: 'https://www.adetec-deplacements.com/Parts%20modales%20et%20partage%20de%20l%27espace%20dans%20les%20grandes%20villes%20fran%E7aises%20-%20rapport%20%28ADETEC%29%20%284%29.pdf',
				note: 'La seule autre mesure publiée pour Lyon : 49,5 % de l’espace de déplacement pour la voiture, 40,5 % pour la marche, 5,3 % pour les transports collectifs, 4,7 % pour le vélo. Elle part des mêmes données de la Métropole.',
			},
			{
				title: 'Bilan et potentiel d’évolution du stationnement résidentiel',
				byline: 'Agence d’urbanisme de Lyon, pour la Ville de Lyon · décembre 2020',
				url: 'https://www.urbalyon.org/sites/default/storage_files/productions/2021-07/Synthese_Bilan-Stationnement-Residentiel_Lyon.pdf',
				note: 'Recense 85 000 places de stationnement en voirie à Lyon en juillet 2020.',
			},
			{
				title: 'Atlas de l’espace public parisien',
				byline: 'Atelier parisien d’urbanisme (Apur) · 2017',
				url: 'https://www.apur.org/sites/default/files/documents/atlas_espace_public_paris_05e_arr.pdf',
				note: 'À Paris, près de la moitié de l’espace public est affectée à la voirie, stationnement compris, alors que 13 % des déplacements se font en voiture.',
			},
			{
				title: 'La consommation d’espace-temps des divers modes de déplacement en milieu urbain',
				byline: 'F. Héran et E. Ravalet, rapport pour le PREDIT · 2008',
				url: 'https://infoscience.epfl.ch/bitstreams/ffce9a63-ae40-47dc-be97-bccb2b4c6afb/download',
				note: 'Mesure l’espace que chaque mode occupe, et pendant combien de temps, en roulant comme à l’arrêt.',
			},
			{
				title: 'Vers des politiques de déplacements urbains plus cohérentes',
				byline: 'F. Héran, revue Norois, n° 245 · 2017',
				url: 'https://doi.org/10.4000/norois.6242',
				note: 'Plaide pour penser tous les modes ensemble, en s’appuyant sur la modération de la circulation automobile.',
			},
		],
	},
	{
		id: 'ailleurs',
		title: 'Le même exercice dans d’autres villes',
		intro:
			'Les chiffres ne se comparent pas directement d’une ville à l’autre : chaque étude a son périmètre et ses conventions.',
		items: [
			{
				title: 'Who are streets for?',
				byline:
					'J. Allen, L. Bennett Jr. et M. Wang, School of Cities, Université de Toronto · 2025',
				url: 'https://schoolofcities.github.io/who-are-streets-for/',
				note: 'À Toronto, 81 % de l’espace de transport va aux véhicules motorisés, pour 56 % des déplacements des habitants.',
			},
			{
				title: 'Répartition de l’espace public en Région de Bruxelles-Capitale',
				byline: 'Les chercheurs d’air · 2025',
				url: 'https://www.leschercheursdair.be/2025/09/18/quelle-part-de-lespace-public-est-reservee-a-la-voiture/',
				note: 'À Bruxelles, 53,2 % de l’espace à répartir va à la voiture, dont 9,7 % pour le stationnement, et 38,2 % à la marche.',
			},
			{
				title: 'Wem gehört die Stadt? Der Flächen-Gerechtigkeits-Report',
				byline: 'Agentur für clevere Städte, Berlin · 2014',
				url: 'https://www.clevere-staedte.de/blog/artikel/flaechen-gerechtigkeits-report-online',
				note: 'Près de 200 rues de Berlin mesurées à la main : 58 % pour la voiture, dont 19 % pour le stationnement, et 3 % pour le vélo.',
			},
			{
				title: 'Flächengerechtigkeit und die Verteilung des öffentlichen Straßenraums in Berlin',
				byline: 'F. Drews, Technische Universität Berlin · 2022',
				url: 'https://www.klimareporter.de/images/dokumente/2023/07/DP21_Drews_Flaechengerechtigkeit.pdf',
				note: 'Dans l’arrondissement de Berlin-Mitte, à partir d’un relevé officiel : 49 % pour la voiture, dont 13 % de stationnement, et 46 % pour la marche.',
			},
			{
				title: 'Van wie is de stad?',
				byline: 'Milieudefensie, Pays-Bas · 2017',
				url: 'https://milieudefensie.nl/actueel/van-wie-is-de-stad-pdf',
				note: 'Dans les vingt plus grandes communes néerlandaises, 55 % de l’espace des rues est réservé à la voiture.',
			},
			{
				title: 'Straßenraumkarte Neukölln',
				byline: 'Contributeurs OpenStreetMap de Berlin',
				url: 'https://strassenraumkarte.osm-berlin.org/?map=micromap',
				note: 'Une carte d’un quartier de Berlin qui dessine chaque place de stationnement, chaque trottoir et chaque piste.',
			},
			{
				title: 'What the Street!?',
				byline: 'Moovel Lab',
				url: 'https://whatthestreet.com',
				note: 'L’espace des voitures, des vélos et des rails de 23 villes, réarrangé pour être comparé d’un coup d’œil.',
			},
		],
	},
	{
		id: 'recherche',
		title: 'Articles de recherche',
		items: [
			{
				title: 'Urban Space Distribution and Sustainable Transport',
				byline: 'S. Gössling, M. Schröder, P. Späth et T. Freytag, Transport Reviews · 2016',
				url: 'https://doi.org/10.1080/01441647.2016.1147101',
				note: 'L’espace par mode mesuré dans quatre quartiers de Fribourg-en-Brisgau. Rapporté aux déplacements, le vélo y est le mode le plus désavantagé.',
			},
			{
				title: 'Fair street space allocation: ethical principles and empirical insights',
				byline: 'F. Creutzig, A. Javaid, Z. Soomauroo et al., Transport Reviews · 2020',
				url: 'https://doi.org/10.14279/depositonce-11458',
				note: 'Dix principes de justice appliqués à 18 rues de Berlin : les automobilistes y disposent en moyenne de 3,5 fois plus d’espace que les autres usagers.',
			},
			{
				title: 'Is there such a thing as a ‘fair’ distribution of road space?',
				byline: 'S. Nello-Deakin, Journal of Urban Design · 2019',
				url: 'https://doi.org/10.1080/13574809.2019.1592664',
				note: 'Une lecture critique, à partir d’Amsterdam : répartir la voirie selon les parts de déplacements ne suffit pas à définir un partage juste.',
			},
			{
				title: 'A needs-gap analysis of street space allocation',
				byline:
					'G. Lefebvre-Ropars, C. Morency et P. Negron-Poblete, Journal of Transport and Land Use · 2021',
				url: 'https://doi.org/10.5198/jtlu.2021.1808',
				note: 'À Montréal, l’espace attribué est comparé à la demande de déplacement : les usagers du bus et les cyclistes subissent le plus grand écart.',
			},
			{
				title: 'Crowdsourced Quantification and Visualization of Urban Mobility Space Inequality',
				byline: 'M. Szell, Urban Planning · 2018',
				url: 'https://doi.org/10.17645/up.v3i1.1209',
				note: 'Dans 23 villes, l’espace attribué ne suit pas l’usage, le plus souvent au détriment du vélo, et le public sous-estime cet écart.',
			},
			{
				title: 'Buying a car and the street: Transport justice and urban space distribution',
				byline:
					'L. A. Guzman, D. Oviedo, J. Arellana et V. Cantillo-García, Transportation Research Part D · 2021',
				url: 'https://doi.org/10.1016/j.trd.2021.102860',
				note: 'À Bogotá, l’espace des rues reste d’abord attribué à la voiture individuelle.',
			},
			{
				title: 'Flächengerechtigkeitsanalyse – Vorgehensweise und Ergebnisse im Komponistenviertel',
				byline: 'I. Porojkow et J. Gerlach, Technische Universität Dresden · 2024',
				url: 'https://doi.org/10.5281/zenodo.11126682',
				note: 'Propose des règles pour répartir l’espace partagé, par exemple 70 % à la voiture et 30 % au vélo sur une chaussée de quartier. L’option « zone 30 » de cette page s’en inspire.',
			},
			{
				title:
					'Urban parking policy in Europe: A conceptualization of past and possible future trends',
				byline: 'G. Mingardo, B. van Wee et T. Rye, Transportation Research Part A · 2015',
				url: 'https://doi.org/10.1016/j.tra.2015.02.005',
				note: 'Retrace l’évolution des politiques de stationnement dans les villes européennes.',
			},
			{
				title:
					'Transport-related surface detection with machine learning: Analyzing temporal trends in Madrid and Vienna',
				byline:
					'M. Ureña-Pliego, R. Martínez Marín, N. Shi et al., Remote Sensing Applications: Society and Environment · 2025',
				url: 'https://doi.org/10.1016/j.rsase.2025.101503',
				note: 'Mesurer l’espace à partir de photos aériennes reste difficile : les pistes cyclables de Madrid y sont la catégorie la moins bien reconnue. C’est pourquoi cette page part des mesures de la Métropole.',
			},
		],
	},
	{
		id: 'regles',
		title: 'La règle sur la largeur des trottoirs',
		items: [
			{
				title: 'Arrêté du 15 janvier 2007 sur l’accessibilité de la voirie et des espaces publics',
				byline: 'Légifrance',
				url: 'https://www.legifrance.gouv.fr/loda/id/JORFTEXT000000646680',
				note: 'Un cheminement piéton doit faire au moins 1,40 m de large, libre de tout obstacle, ou 1,20 m s’il n’y a ni mur ni obstacle de part et d’autre.',
			},
		],
	},
];
