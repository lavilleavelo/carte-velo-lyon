import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

const BROTLI_QUALITY = 5;

export type BodyEncoding = 'br' | 'gzip' | 'identity';

export interface CompressedBody {
	etag(encoding: BodyEncoding): Promise<string>;
	bytes(encoding: BodyEncoding): Promise<Buffer>;
}

function compress(identity: Buffer, encoding: BodyEncoding): Promise<Buffer> {
	if (encoding === 'br') {
		return brotliAsync(identity, {
			params: {
				[constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
				[constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
				[constants.BROTLI_PARAM_SIZE_HINT]: identity.length,
			},
		});
	}
	if (encoding === 'gzip') return gzipAsync(identity);
	return Promise.resolve(identity);
}

export function compressedBody(text: string): CompressedBody {
	const identity = Buffer.from(text);
	const hash = crypto.subtle
		.digest('SHA-256', identity)
		.then((digest) => Buffer.from(digest).toString('base64url').slice(0, 27));
	const encoded = new Map<BodyEncoding, Promise<Buffer>>();
	return {
		async etag(encoding) {
			return `"${await hash}${encoding === 'identity' ? '' : `-${encoding}`}"`;
		},
		bytes(encoding) {
			let promise = encoded.get(encoding);
			if (!promise) {
				promise = compress(identity, encoding);
				promise.catch(() => encoded.delete(encoding));
				encoded.set(encoding, promise);
			}
			return promise;
		},
	};
}

export function pickEncoding(acceptEncoding: string | null): BodyEncoding {
	const accepted = new Set<string>();
	for (const part of (acceptEncoding ?? '').toLowerCase().split(',')) {
		const [name, ...params] = part.split(';').map((token) => token.trim());
		const q = params.find((param) => param.startsWith('q='));
		if (name && !(q && Number(q.slice(2)) === 0)) accepted.add(name);
	}
	if (accepted.has('br')) return 'br';
	if (accepted.has('gzip')) return 'gzip';
	return 'identity';
}

export function matchesEtag(ifNoneMatch: string | null, etag: string): boolean {
	if (!ifNoneMatch) return false;
	if (ifNoneMatch.trim() === '*') return true;
	return ifNoneMatch.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag);
}
