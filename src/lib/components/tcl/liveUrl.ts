export type LiveView = { zoom: number; lat: number; lon: number };

export type LiveUrlState = {
	stop: number | null;
	delay: string | null;
	vehicle: { id: string; line: string } | null;
	hidden: string[];
	traces: string[];
	metroTraces: boolean;
	signage: boolean;
	colorMode: 'line' | 'delay';
	motion: 'estimate' | 'last';
	zones: 'lost' | 'spent' | null;
	day: string | null;
	minute: number | null;
};

const MANAGED = [
	'arret',
	'retards',
	'vehicule',
	'masquer',
	'traces',
	'couleur',
	'position',
	'zones',
	'jour',
	'heure',
];
const TRAIN = 'rame';
const METRO_TRACES = 'trace-metro';
const SIGNAGE = 'feux';

function readStop(value: string | null): number | null {
	return value !== null && /^\d{1,9}$/.test(value) && Number(value) > 0 ? Number(value) : null;
}

function readDelay(value: string | null): string | null {
	const [stop, line, way, ...rest] = (value ?? '').split('.');
	if (readStop(stop ?? null) === null || !line || rest.length > 0) {
		return null;
	}
	const direction = way === 'aller' ? 'outbound' : way === 'retour' ? 'inbound' : null;
	return direction ? `${stop}|${line}|${direction}` : null;
}

function writeDelay(key: string): string | null {
	const [stop, line, direction, ...rest] = key.split('|');
	if (!stop || !line || rest.length > 0 || line.includes('.')) {
		return null;
	}
	const way = direction === 'outbound' ? 'aller' : direction === 'inbound' ? 'retour' : null;
	return way ? `${stop}.${line}.${way}` : null;
}

function readVehicle(value: string | null): LiveUrlState['vehicle'] {
	const cut = value?.indexOf('.') ?? -1;
	if (!value || cut <= 0 || cut === value.length - 1) {
		return null;
	}
	const line = value.slice(0, cut);
	const rest = value.slice(cut + 1);
	if (rest.startsWith(`${TRAIN}.`)) {
		return rest.length > TRAIN.length + 1
			? { id: `${TRAIN}|${rest.slice(TRAIN.length + 1)}`, line }
			: null;
	}
	return { id: `${rest}|${line}`, line };
}

function writeVehicle(vehicle: { id: string; line: string }): string | null {
	if (vehicle.line.includes('.')) {
		return null;
	}
	if (vehicle.id.startsWith(`${TRAIN}|`)) {
		return `${vehicle.line}.${TRAIN}.${vehicle.id.slice(TRAIN.length + 1)}`;
	}
	const suffix = `|${vehicle.line}`;
	return vehicle.id.endsWith(suffix) && vehicle.id.length > suffix.length
		? `${vehicle.line}.${vehicle.id.slice(0, -suffix.length)}`
		: null;
}

function readMinute(value: string | null): number | null {
	const match = value?.match(/^(\d{1,2})h(\d{2})$/);
	if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
		return null;
	}
	return Number(match[1]) * 60 + Number(match[2]);
}

export function readLiveSearch(params: URLSearchParams): LiveUrlState {
	const stop = readStop(params.get('arret'));
	const day = params.get('jour');
	const validDay = day !== null && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
	return {
		stop,
		delay: stop === null ? null : readDelay(params.get('retards')),
		vehicle: readVehicle(params.get('vehicule')),
		hidden: [...new Set(params.getAll('masquer'))],
		metroTraces: !params.getAll('masquer').includes(METRO_TRACES),
		signage: !params.getAll('masquer').includes(SIGNAGE),
		traces: [...new Set(params.getAll('traces'))],
		colorMode: params.get('couleur') === 'retard' ? 'delay' : 'line',
		motion: params.get('position') === 'derniere' ? 'last' : 'estimate',
		zones:
			params.get('zones') === 'retard' ? 'lost' : params.get('zones') === 'temps' ? 'spent' : null,
		day: validDay,
		minute: validDay === null ? null : readMinute(params.get('heure')),
	};
}

export function liveSearch(current: URLSearchParams, state: LiveUrlState): string {
	const params = new URLSearchParams(current);
	for (const key of MANAGED) {
		params.delete(key);
	}
	if (state.stop !== null) {
		params.set('arret', String(state.stop));
		const delay = state.delay === null ? null : writeDelay(state.delay);
		if (delay) {
			params.set('retards', delay);
		}
	}
	const vehicle = state.vehicle ? writeVehicle(state.vehicle) : null;
	if (vehicle) {
		params.set('vehicule', vehicle);
	}
	for (const kind of state.hidden) {
		params.append('masquer', kind);
	}
	if (!state.metroTraces) {
		params.append('masquer', METRO_TRACES);
	}
	if (!state.signage) {
		params.append('masquer', SIGNAGE);
	}
	for (const kind of state.traces) {
		params.append('traces', kind);
	}
	if (state.colorMode === 'delay') {
		params.set('couleur', 'retard');
	}
	if (state.motion === 'last') {
		params.set('position', 'derniere');
	}
	if (state.zones !== null) {
		params.set('zones', state.zones === 'lost' ? 'retard' : 'temps');
	}
	if (state.day !== null) {
		params.set('jour', state.day);
		if (state.minute !== null) {
			const hours = Math.floor(state.minute / 60);
			params.set('heure', `${hours}h${String(state.minute % 60).padStart(2, '0')}`);
		}
	}
	const search = params.toString();
	return search ? `?${search}` : '';
}

export function readView(hash: string): LiveView | null {
	const match = hash.match(/^#(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/);
	if (!match) {
		return null;
	}
	const [zoom, lat, lon] = match.slice(1).map(Number);
	return zoom <= 22 && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { zoom, lat, lon } : null;
}

export function viewHash(view: LiveView): string {
	const round = (value: number, digits: number) => Number(value.toFixed(digits));
	return `#${round(view.zoom, 2)}/${round(view.lat, 5)}/${round(view.lon, 5)}`;
}
