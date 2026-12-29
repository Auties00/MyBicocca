import url from './viking-slim.mesh?url';

/** The Confidex Viking Slim, in millimetres, in the file the phone app uses. */
export interface Mesh {
	/** Position and normal of each vertex, six numbers each. */
	vertices: Float32Array<ArrayBuffer>;
	indices: Uint16Array<ArrayBuffer>;
	/** The flat part of the front, where the label is. */
	plateau: { z: number; halfWidth: number; halfHeight: number };
}

const HEADER = 20;

export function parseMesh(bytes: ArrayBuffer): Mesh {
	const view = new DataView(bytes);
	const magic = String.fromCharCode(...new Uint8Array(bytes, 0, 4));
	const [version, vertices, indices, measures] = [4, 8, 12, 16].map((at) =>
		view.getUint32(at, true)
	);
	const verticesAt = HEADER + measures * 4;
	const indicesAt = verticesAt + vertices * 24;
	if (magic !== 'VKSM' || version !== 1 || bytes.byteLength < indicesAt + indices * 2)
		throw new Error('This is not a whole beacon mesh');
	const measure = (i: number) => view.getFloat32(HEADER + i * 4, true);
	return {
		vertices: new Float32Array(bytes.slice(verticesAt, indicesAt)),
		indices: new Uint16Array(bytes.slice(indicesAt, indicesAt + indices * 2)),
		plateau: { z: measure(3), halfWidth: measure(4), halfHeight: measure(9) }
	};
}

export async function loadMesh(): Promise<Mesh> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`The beacon mesh answered ${response.status}`);
	return parseMesh(await response.arrayBuffer());
}
