const UNSURE_PASSAGE_S = 120;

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

export function passedLabel(
	aimed: number | null,
	delay: number | null,
	fixAt: number | null,
): string | null {
	if (aimed === null) {
		return null;
	}
	const planned = `prévu ${clockLabel(aimed)}`;
	if (delay === null || fixAt === null || aimed + delay > fixAt + UNSURE_PASSAGE_S) {
		return planned;
	}
	return `passé vers ${clockLabel(Math.min(aimed + delay, fixAt))} · ${planned}`;
}

export function expectedLabel(
	aimed: number | null,
	delay: number | null,
	now: number,
): string | null {
	if (aimed === null) {
		return null;
	}
	const planned = `prévu ${clockLabel(aimed)}`;
	if (delay === null) {
		return planned;
	}
	return `attendu vers ${clockLabel(Math.max(aimed + delay, now))} · ${planned}`;
}
