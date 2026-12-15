const listFmt = new Intl.ListFormat('fr', { type: 'conjunction' });

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function gravityPhrase(gravities: ReadonlySet<string>): string {
	const hospitalized = gravities.has('Blessé hospitalisé');
	const light = gravities.has('Blessé léger');
	const words: string[] = [];
	if (gravities.has('Tué')) words.push('tués');
	if (hospitalized && light) words.push('blessés');
	else if (hospitalized) words.push('blessés hospitalisés');
	else if (light) words.push('blessés légers');
	if (gravities.has('Indemne')) words.push('indemnes');
	return words.length ? listFmt.format(words) : 'aucune gravité';
}

function selection({ selected, total }: { selected: string[]; total: number }): string {
	if (selected.length === 0) return 'aucun type';
	if (selected.length <= 3) return listFmt.format(selected);
	return `${selected.length} types sur ${total}`;
}

function agePhrase(buckets: { min: number; max: number }[]): string {
	const ranges: { min: number; max: number }[] = [];
	for (const b of buckets) {
		const last = ranges.at(-1);
		if (last && last.max + 1 === b.min) last.max = b.max;
		else ranges.push({ min: b.min, max: b.max });
	}
	return listFmt.format(
		ranges.map((r) => (r.max >= 120 ? `${r.min} ans et plus` : `${r.min}-${r.max} ans`)),
	);
}

function places(selected: string[], many: string): string {
	return selected.length <= 2 ? listFmt.format(selected) : `${selected.length} ${many}`;
}

export function summarizeFilters(filters: {
	scope: string;
	yearFrom: number;
	yearTo: number;
	hours: [number, number] | null;
	gravities: ReadonlySet<string>;
	sex: string | null;
	ages: { min: number; max: number }[] | null;
	victims: { selected: string[]; total: number } | null;
	collisions: { selected: string[]; total: number } | null;
	communes: string[] | null;
	streets: string[] | null;
}): string[] {
	const parts = [
		filters.scope,
		filters.yearFrom === filters.yearTo
			? String(filters.yearFrom)
			: `${filters.yearFrom}-${filters.yearTo}`,
	];
	if (filters.hours) parts.push(`${filters.hours[0]} h à ${filters.hours[1]} h`);
	parts.push(gravityPhrase(filters.gravities));
	if (filters.sex) parts.push(filters.sex);
	if (filters.ages) parts.push(agePhrase(filters.ages));
	if (filters.victims) parts.push(`victimes\u00a0: ${selection(filters.victims)}`);
	if (filters.collisions) parts.push(`collision\u00a0: ${selection(filters.collisions)}`);
	const streets = filters.streets?.length ? filters.streets : null;
	if (filters.communes?.length === 0) parts.push('aucune commune');
	else if (filters.communes) parts.push(places(filters.communes, 'communes'));
	else if (!streets) parts.push('Métropole de Lyon');
	if (streets) parts.push(places(streets, 'rues'));
	return parts.map(capitalize);
}
