const UNSURE_PASSAGE_S = 120;
const ON_TIME_S = 60;

export type StopTime = { planned: string; estimate: string | null; tone: string };

const parisClock = new Intl.DateTimeFormat('fr-FR', {
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23',
	timeZone: 'Europe/Paris',
});

export function clockLabel(epochSeconds: number): string {
	const [hours, minutes] = parisClock.format(epochSeconds * 1000).split(':');
	return `${Number(hours)} h ${minutes}`;
}

function shiftOf(delay: number): number {
	return Math.abs(delay) < ON_TIME_S ? 0 : Math.sign(delay) * Math.round(Math.abs(delay) / 60) * 60;
}

function toneOf(shift: number): string {
	if (shift === 0) {
		return 'text-gray-700';
	}
	return shift > 0 ? 'text-orange-800' : 'text-blue-800';
}

export function passedTime(
	aimed: number | null,
	delay: number | null,
	fixAt: number | null,
): StopTime | null {
	if (aimed === null) {
		return null;
	}
	const planned = clockLabel(aimed);
	if (delay === null || fixAt === null || aimed + delay > fixAt + UNSURE_PASSAGE_S) {
		return { planned, estimate: null, tone: '' };
	}
	const shift = shiftOf(delay);
	return {
		planned,
		estimate: shift === 0 ? 'à l’heure' : `passé vers ${clockLabel(aimed + shift)}`,
		tone: toneOf(shift),
	};
}

export function expectedTime(
	aimed: number | null,
	delay: number | null,
	now: number,
): StopTime | null {
	if (aimed === null) {
		return null;
	}
	const planned = clockLabel(aimed);
	if (delay === null) {
		return { planned, estimate: null, tone: '' };
	}
	const shift = shiftOf(delay);
	let estimate = `attendu vers ${clockLabel(aimed + shift)}`;
	if (aimed + shift <= now) {
		estimate = 'imminent';
	} else if (shift === 0) {
		estimate = 'à l’heure';
	}
	return { planned, estimate, tone: toneOf(shift) };
}

export type Arrival = { at: string; planned: string | null; tone: string };

export function arrivalTime(aimed: number, delay: number | null, now: number): Arrival {
	const shift = delay === null ? 0 : shiftOf(delay);
	const expected = aimed + shift;
	return {
		at: expected <= now ? 'imminent' : clockLabel(expected),
		planned: shift === 0 ? null : clockLabel(aimed),
		tone: toneOf(shift),
	};
}
