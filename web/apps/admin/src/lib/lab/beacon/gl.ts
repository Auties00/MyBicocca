import type { Mesh } from './mesh.ts';
import { EYE, matrices } from './pose.ts';

/* The phone app's shaders, unchanged but for the label's opacity. */
const CASE_VERTEX = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vWorldNorm;
void main() {
	vec4 wp = uModel * vec4(aPos, 1.0);
	vWorldPos = wp.xyz;
	vWorldNorm = normalize(mat3(uModel) * aNorm);
	gl_Position = uViewProj * wp;
}`;

const CASE_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;
uniform vec3 uCamPos;
out vec4 fragColor;
void main() {
	vec3 N = normalize(vWorldNorm);
	vec3 V = normalize(uCamPos - vWorldPos);
	vec3 keyDir = normalize(vec3(0.45, 0.62, 0.65));
	vec3 fillDir = normalize(vec3(-0.60, -0.22, 0.48));
	vec3 rimDir = normalize(vec3(-0.30, 0.40, -0.85));
	vec3 H = normalize(keyDir + V);

	float hemiFactor = (0.58 + 0.42 * N.y) * 0.14;
	vec3 hemiCol = mix(vec3(0.847, 0.824, 0.769), vec3(1.0), clamp(0.5 + 0.5 * N.y, 0.0, 1.0));
	vec3 fillCol = vec3(1.0, 0.957, 0.902);

	float nDotK = max(dot(N, keyDir), 0.0);
	float nDotF = max(dot(N, fillDir), 0.0);
	float nDotR = max(dot(N, rimDir), 0.0);
	float spec = pow(max(dot(N, H), 0.0), 26.0) * 0.20;

	vec3 lit = (vec3(0.56) + hemiCol * hemiFactor + vec3(nDotK * 0.34) + fillCol * (nDotF * 0.12) + vec3(nDotR * 0.10)) * 0.94;
	vec3 base = vec3(243.0, 244.0, 246.0) / 255.0;
	fragColor = vec4(clamp(base * lit + vec3(spec), 0.0, 1.0), 1.0);
}`;

const LABEL_VERTEX = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aTexCoord;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec2 vUv;
void main() {
	vUv = aTexCoord;
	gl_Position = uViewProj * (uModel * vec4(aPos, 1.0));
}`;

const LABEL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uLabel;
uniform float uOpacity;
out vec4 fragColor;
void main() {
	vec4 ink = texture(uLabel, vUv);
	fragColor = vec4(ink.rgb, ink.a * uOpacity);
}`;

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
	const made = gl.createProgram();
	for (const [type, source] of [
		[gl.VERTEX_SHADER, vertex],
		[gl.FRAGMENT_SHADER, fragment]
	] as const) {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(made, shader);
	}
	gl.linkProgram(made);
	if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost())
		throw new Error(`The beacon's shaders failed: ${gl.getProgramInfoLog(made)}`);
	return made;
}

/** Draws the case on a canvas of its own, which others copy from right after. */
export class CaseRenderer {
	readonly canvas: HTMLCanvasElement;
	readonly #gl: WebGL2RenderingContext;
	readonly #count: number;
	readonly #case: WebGLProgram;
	readonly #label: WebGLProgram;
	readonly #caseArray: WebGLVertexArrayObject;
	readonly #labelArray: WebGLVertexArrayObject;
	#labelled: unknown = null;

	/** Throws where there is no WebGL 2. */
	constructor(mesh: Mesh, canvas: HTMLCanvasElement) {
		this.canvas = canvas;
		this.canvas.width = this.canvas.height = 256;
		const gl = this.canvas.getContext('webgl2', { antialias: true, alpha: true });
		if (!gl) throw new Error('No WebGL 2');
		this.#gl = gl;
		this.#count = mesh.indices.length;
		this.#case = program(gl, CASE_VERTEX, CASE_FRAGMENT);
		this.#label = program(gl, LABEL_VERTEX, LABEL_FRAGMENT);

		this.#caseArray = gl.createVertexArray();
		gl.bindVertexArray(this.#caseArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

		const { x, y, z } = labelPlace(mesh);
		this.#labelArray = gl.createVertexArray();
		gl.bindVertexArray(this.#labelArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(
			gl.ARRAY_BUFFER,
			new Float32Array([-x, y, z, 0, 0, -x, -y, z, 0, 1, x, y, z, 1, 0, x, -y, z, 1, 1]),
			gl.STATIC_DRAW
		);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
		gl.bindVertexArray(null);

		gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.enable(gl.DEPTH_TEST);
		gl.enable(gl.CULL_FACE);
		gl.depthFunc(gl.LEQUAL);
		gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
		gl.polygonOffset(-2, -2);
	}

	/** Draws the case, turned `t` of the way, in the canvas's upper left `size` pixels. */
	draw(size: number, t: number, label: HTMLCanvasElement | null, opacity: number): void {
		const gl = this.#gl;
		const { canvas } = this;
		// It only grows, so mixing sizes costs nothing.
		if (canvas.width < size) canvas.width = canvas.height = size;
		gl.viewport(0, canvas.height - size, size, size);
		gl.clearColor(0, 0, 0, 0);
		gl.depthMask(true);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		const { model, view } = matrices(t, size);

		const use = (which: WebGLProgram) => {
			gl.useProgram(which);
			gl.uniformMatrix4fv(gl.getUniformLocation(which, 'uModel'), false, model);
			gl.uniformMatrix4fv(gl.getUniformLocation(which, 'uViewProj'), false, view);
		};
		use(this.#case);
		gl.uniform3f(gl.getUniformLocation(this.#case, 'uCamPos'), ...EYE);
		gl.bindVertexArray(this.#caseArray);
		gl.drawElements(gl.TRIANGLES, this.#count, gl.UNSIGNED_SHORT, 0);
		if (!label || opacity <= 0) return;

		if (this.#labelled !== label) {
			this.#labelled = label;
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, label);
			gl.generateMipmap(gl.TEXTURE_2D);
		}
		gl.enable(gl.BLEND);
		gl.enable(gl.POLYGON_OFFSET_FILL);
		gl.depthMask(false);
		use(this.#label);
		gl.uniform1f(gl.getUniformLocation(this.#label, 'uOpacity'), opacity);
		gl.bindVertexArray(this.#labelArray);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		gl.disable(gl.POLYGON_OFFSET_FILL);
		gl.disable(gl.BLEND);
	}
}

/** The label's half size and depth on the case, a hair above it. */
export const labelPlace = ({ plateau }: Pick<Mesh, 'plateau'>) => ({
	x: plateau.halfWidth - 0.1,
	y: plateau.halfHeight - 0.2,
	z: plateau.z + 0.08
});
