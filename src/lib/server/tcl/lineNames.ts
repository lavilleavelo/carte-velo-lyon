const LINE_NAMES: Record<string, string> = { '7601': 'NAVI1' };

export function lineName(code: string): string {
	return LINE_NAMES[code] ?? code;
}
