package it.attendance100.mybicocca.ui.screen.profile.component

import android.graphics.RuntimeShader
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import org.intellij.lang.annotations.Language
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * AGSL fragment shader for API 33+ that masks `newFace` through the active periodic plane tiling,
 * applies the chosen per-tile crest reveal (`ScaleFromCenter`, `FlipHorizontal`, `RotateAndScale`,
 * or `Fade`), and adds the crest rim highlight in a single GPU pass with zero per-frame allocations.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class BadgeWaveAgslController {

    val shader: RuntimeShader = RuntimeShader(BADGE_WAVE_AGSL)

    fun updateUniforms(
        width: Float,
        height: Float,
        origin: Offset,
        progress: Float,
        spec: WaveSpec,
        activeFront: ActiveWaveFront,
        highlightColor: Color,
    ) {
        shader.setFloatUniform("uSize", width.coerceAtLeast(1f), height.coerceAtLeast(1f))
        shader.setFloatUniform("uOrigin", origin.x, origin.y)
        shader.setFloatUniform("uProgress", progress)
        shader.setFloatUniform("uColumns", spec.columns.coerceAtLeast(2f))
        shader.setIntUniform("uTileShape", spec.tileShape.agslShapeId)
        shader.setIntUniform("uRevealMode", spec.crestReveal.id)
        shader.setFloatUniform("uCrestWidth", spec.crestWidthFraction.coerceAtLeast(0.02f))
        shader.setFloatUniform(
            "uHighlightIntensity",
            if (spec.crestHighlight == CrestHighlight.None) 0f else spec.crestHighlightIntensity,
        )
        shader.setFloatUniform(
            "uHighlightColor",
            highlightColor.red,
            highlightColor.green,
            highlightColor.blue,
            highlightColor.alpha,
        )

        shader.setIntUniform("uFrontTypeA", activeFront.shapeA.shapeTypeId)
        setFrontParams("uFrontParamsA", activeFront.shapeA)
        shader.setIntUniform("uFrontTypeB", activeFront.shapeB.shapeTypeId)
        setFrontParams("uFrontParamsB", activeFront.shapeB)
        shader.setFloatUniform("uFrontMorph", activeFront.morph)
    }

    private fun setFrontParams(name: String, front: WaveFrontShape) {
        when (front) {
            WaveFrontShape.Circle -> shader.setFloatUniform(name, 1f, 0f, 0f, 0f)
            is WaveFrontShape.Ellipse -> shader.setFloatUniform(name, front.aspectRatio, 0f, 0f, 0f)
            is WaveFrontShape.AngledLine -> {
                val rad = (front.angleDegrees * PI / 180.0).toFloat()
                shader.setFloatUniform(name, cos(rad), sin(rad), 0f, 0f)
            }
            is WaveFrontShape.Wobbly -> shader.setFloatUniform(
                name,
                front.aspectRatio,
                front.amplitude,
                front.lobes,
                front.drift,
            )
        }
    }
}

@Language("AGSL")
private const val BADGE_WAVE_AGSL = """
uniform shader newFace;
uniform float2 uSize;
uniform float2 uOrigin;
uniform float uProgress;
uniform float uColumns;
uniform int uTileShape;
uniform int uRevealMode;
uniform float uCrestWidth;
uniform float uHighlightIntensity;
uniform float4 uHighlightColor;
uniform int uFrontTypeA;
uniform float4 uFrontParamsA;
uniform int uFrontTypeB;
uniform float4 uFrontParamsB;
uniform float uFrontMorph;

float maxCornerRadius(float invAx) {
    float inset = min(uSize.x, uSize.y) * 0.035;
    float2 c0 = float2(inset, inset);
    float2 c1 = float2(max(uSize.x - inset, inset), inset);
    float2 c2 = float2(inset, max(uSize.y - inset, inset));
    float2 c3 = float2(max(uSize.x - inset, inset), max(uSize.y - inset, inset));
    float d0 = length((c0 - uOrigin) * float2(invAx, 1.0));
    float d1 = length((c1 - uOrigin) * float2(invAx, 1.0));
    float d2 = length((c2 - uOrigin) * float2(invAx, 1.0));
    float d3 = length((c3 - uOrigin) * float2(invAx, 1.0));
    return max(max(max(d0, d1), max(d2, d3)), 1.0);
}

float rawWobbly(float4 params, float2 p, float invAx, float baseMaxR) {
    float amp = params.y;
    float lobes = params.z;
    float drift = params.w;
    float2 s = (p - uOrigin) * float2(invAx, 1.0);
    float r = length(s);
    if (r < 0.001) return 0.0;
    float baseNorm = r / baseMaxR;
    float2 u = s / r;
    float freq = lobes * 1.5707964;
    float phase = uProgress * drift;
    float n1 = sin(freq * u.x + 1.1 + phase);
    float n2 = sin(freq * (-0.5 * u.x + 0.8660254 * u.y) - 2.7 - phase * 1.3);
    float n3 = cos(freq * (-0.5 * u.x - 0.8660254 * u.y) + 4.3 + phase * 0.8);
    float wobble = (n1 + 0.6 * n2 + 0.35 * n3) / 1.95;
    float env = min(1.0, baseNorm * 4.0);
    return max(0.0, baseNorm + amp * wobble * env);
}

float evalFront(int fType, float4 params, float2 p) {
    if (fType == 0) {
        return length(p - uOrigin) / maxCornerRadius(1.0);
    }
    if (fType == 1) {
        float invAx = 1.0 / max(params.x, 0.2);
        return length((p - uOrigin) * float2(invAx, 1.0)) / maxCornerRadius(invAx);
    }
    float inset = min(uSize.x, uSize.y) * 0.035;
    float2 c0 = float2(inset, inset);
    float2 c1 = float2(max(uSize.x - inset, inset), inset);
    float2 c2 = float2(inset, max(uSize.y - inset, inset));
    float2 c3 = float2(max(uSize.x - inset, inset), max(uSize.y - inset, inset));
    if (fType == 2) {
        float2 dir = params.xy;
        float p0 = dot(c0 - uOrigin, dir);
        float p1 = dot(c1 - uOrigin, dir);
        float p2 = dot(c2 - uOrigin, dir);
        float p3 = dot(c3 - uOrigin, dir);
        float minP = min(min(p0, p1), min(p2, p3));
        float maxP = max(max(p0, p1), max(p2, p3));
        return (dot(p - uOrigin, dir) - minP) / max(maxP - minP, 1.0);
    }
    float invAx = 1.0 / max(params.x, 0.2);
    float baseMaxR = maxCornerRadius(invAx);
    float w0 = rawWobbly(params, c0, invAx, baseMaxR);
    float w1 = rawWobbly(params, c1, invAx, baseMaxR);
    float w2 = rawWobbly(params, c2, invAx, baseMaxR);
    float w3 = rawWobbly(params, c3, invAx, baseMaxR);
    float maxC = max(max(max(w0, w1), max(w2, w3)), 0.01);
    return rawWobbly(params, p, invAx, baseMaxR) / maxC;
}

float tileProgressAt(float2 center) {
    float dA = evalFront(uFrontTypeA, uFrontParamsA, center);
    float d = dA;
    if (uFrontMorph > 0.0001) {
        float dB = evalFront(uFrontTypeB, uFrontParamsB, center);
        d = mix(dA, dB, uFrontMorph);
    }
    float frontStart = -uCrestWidth * 0.42;
    float frontEnd = 1.0 + uCrestWidth * 0.32;
    float frontPos = frontStart + uProgress * (frontEnd - frontStart);
    float raw = clamp((frontPos - d + uCrestWidth * 0.5) / uCrestWidth, 0.0, 1.0);
    float inv = 1.0 - raw;
    return 1.0 - inv * inv * inv;
}

float2 pointyHexCenter(float2 p, float rRad) {
    float qf = (0.57735027 * p.x - 0.33333334 * p.y) / rRad;
    float rf = (0.6666667 * p.y) / rRad;
    float sf = -qf - rf;
    float rq = floor(qf + 0.5);
    float rr = floor(rf + 0.5);
    float rs = floor(sf + 0.5);
    float dq = abs(rq - qf);
    float dr = abs(rr - rf);
    float ds = abs(rs - sf);
    if (dq > dr && dq > ds) {
        rq = -rr - rs;
    } else if (dr > ds) {
        rr = -rq - rs;
    }
    return float2(rRad * 1.7320508 * (rq + 0.5 * rr), rRad * 1.5 * rr);
}

float sdHexPointy(float2 q, float rRad) {
    float2 aq = abs(q);
    float ap = 0.8660254 * rRad;
    return max(aq.x - ap, 0.5 * aq.x + 0.8660254 * aq.y - ap);
}

float sdHexFlat(float2 q, float rRad) {
    float2 aq = abs(q);
    float ap = 0.8660254 * rRad;
    return max(aq.y - ap, 0.8660254 * aq.x + 0.5 * aq.y - ap);
}

float2 transformLocal(float2 delta, float t, out float alphaMul, out float jacobian) {
    alphaMul = 1.0;
    jacobian = 1.0;
    if (uRevealMode == 0) {
        float sc = max(t, 0.001);
        jacobian = sc;
        return delta / sc;
    }
    if (uRevealMode == 1) {
        if (t < 0.5) {
            alphaMul = 0.0;
            return delta * 1000.0;
        }
        float sx = max((t - 0.5) * 2.0, 0.002);
        jacobian = sx;
        return float2(delta.x / sx, delta.y);
    }
    if (uRevealMode == 2) {
        float sc = max(t, 0.001);
        float ang = -(1.0 - t) * 0.95;
        float c = cos(ang);
        float s = sin(ang);
        jacobian = sc;
        return float2(delta.x * c - delta.y * s, delta.x * s + delta.y * c) / sc;
    }
    alphaMul = t;
    return delta;
}

half4 main(float2 fragCoord) {
    if (uProgress <= 0.0) return half4(0.0);
    half4 newCol = newFace.eval(fragCoord);
    if (uProgress >= 1.0) return newCol;

    float pitch = uSize.x / max(uColumns, 2.0);
    float2 center = float2(0.0);
    float sdf = 0.0;
    float t = 0.0;
    float alphaMul = 1.0;
    float jac = 1.0;

    if (uTileShape == 0) {
        float s = pitch;
        center = (floor(fragCoord / s) + 0.5) * s;
        t = tileProgressAt(center);
        if (t <= 0.0005) return half4(0.0);
        if (t >= 0.9995) return newCol;
        float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
        sdf = (max(abs(q.x), abs(q.y)) - 0.5 * s) * jac;
    } else if (uTileShape == 1) {
        float P = pitch * 1.22;
        float halfP = 0.5 * P;
        float d = 0.20710678 * P;
        float diagSum = halfP + d;
        float2 octC = floor(fragCoord / P + 0.5) * P;
        float2 ao = abs(fragCoord - octC);
        if (ao.x + ao.y <= diagSum) {
            center = octC;
            t = tileProgressAt(center);
            if (t <= 0.0005) return half4(0.0);
            if (t >= 0.9995) return newCol;
            float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
            float2 aq = abs(q);
            sdf = max(max(aq.x, aq.y) - halfP, (aq.x + aq.y - diagSum) * 0.70710678) * jac;
        } else {
            center = (floor(fragCoord / P) + 0.5) * P;
            t = tileProgressAt(center);
            if (t <= 0.0005) return half4(0.0);
            if (t >= 0.9995) return newCol;
            float qDiag = halfP - d;
            float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
            sdf = ((abs(q.x) + abs(q.y) - qDiag) * 0.70710678) * jac;
        }
    } else if (uTileShape == 2) {
        float rRad = pitch / 1.7320508;
        center = pointyHexCenter(fragCoord, rRad);
        t = tileProgressAt(center);
        if (t <= 0.0005) return half4(0.0);
        if (t >= 0.9995) return newCol;
        float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
        sdf = sdHexPointy(q, rRad) * jac;
    } else if (uTileShape == 3) {
        float a = pitch * 1.15;
        float th = 0.8660254 * a;
        float r = floor(fragCoord.y / th);
        float ly = fragCoord.y - r * th;
        float rMod = r - 2.0 * floor(r * 0.5);
        float sx = fragCoord.x - rMod * 0.5 * a;
        float c = floor(sx / a);
        float cx0 = (c + 0.5) * a + rMod * 0.5 * a;
        if (abs(fragCoord.x - cx0) <= 0.5 * a * (ly / th)) {
            center = float2(cx0, r * th + 0.6666667 * th);
            t = tileProgressAt(center);
            if (t <= 0.0005) return half4(0.0);
            if (t >= 0.9995) return newCol;
            float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
            sdf = (max(q.y, 0.8660254 * abs(q.x) - 0.5 * q.y) - th * 0.33333334) * jac;
        } else {
            float downX = cx0 + (fragCoord.x >= cx0 ? 0.5 * a : -0.5 * a);
            center = float2(downX, r * th + 0.33333334 * th);
            t = tileProgressAt(center);
            if (t <= 0.0005) return half4(0.0);
            if (t >= 0.9995) return newCol;
            float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
            sdf = (max(-q.y, 0.8660254 * abs(q.x) + 0.5 * q.y) - th * 0.33333334) * jac;
        }
    } else if (uTileShape == 4) {
        float s = pitch * 0.72;
        float rVor = (2.0 * s) / 1.7320508;
        float2 L = pointyHexCenter(fragCoord, rVor);
        if (sdHexFlat(fragCoord - L, s) <= 0.0) {
            center = L;
            t = tileProgressAt(center);
            if (t <= 0.0005) return half4(0.0);
            if (t >= 0.9995) return newCol;
            float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
            sdf = sdHexFlat(q, s) * jac;
        } else {
            float e2y = 1.7320508 * s;
            float vj = floor(fragCoord.y / e2y);
            float vi = floor((fragCoord.x - vj * s) / (2.0 * s));
            float2 baseL = float2(2.0 * s * vi + s * vj, e2y * vj);
            float2 rel = fragCoord - baseL;
            float th = 0.8660254 * s;
            if (rel.y < th) {
                center = baseL + float2(s, th * 0.6666667);
                t = tileProgressAt(center);
                if (t <= 0.0005) return half4(0.0);
                if (t >= 0.9995) return newCol;
                float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
                sdf = (max(q.y, 0.8660254 * abs(q.x) - 0.5 * q.y) - th * 0.33333334) * jac;
            } else {
                center = baseL + float2(2.0 * s, th * 1.3333334);
                t = tileProgressAt(center);
                if (t <= 0.0005) return half4(0.0);
                if (t >= 0.9995) return newCol;
                float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
                sdf = (max(-q.y, 0.8660254 * abs(q.x) + 0.5 * q.y) - th * 0.33333334) * jac;
            }
        }
    } else if (uTileShape == 5) {
        float s = pitch * 0.62;
        float ap = 0.8660254 * s;
        float step = 2.7320508 * s;
        float2 L = pointyHexCenter(fragCoord, step / 1.7320508);
        float2 dVec = fragCoord - L;
        if (sdHexPointy(dVec, s) <= 0.0) {
            center = L;
            t = tileProgressAt(center);
            if (t <= 0.0005) return half4(0.0);
            if (t >= 0.9995) return newCol;
            float2 q = transformLocal(dVec, t, alphaMul, jac);
            sdf = sdHexPointy(q, s) * jac;
        } else {
            // Find dominant edge normal among the 6 pointy-top directions (0, 60, 120, 180, 240, 300 deg)
            float2 bestN = float2(1.0, 0.0);
            float bestAng = 0.0;
            float bestDot = dVec.x;
            for (int k = 1; k < 6; k++) {
                float a = float(k) * 1.0471976;
                float2 nk = float2(cos(a), sin(a));
                float dp = dot(dVec, nk);
                if (dp > bestDot) {
                    bestDot = dp;
                    bestN = nk;
                    bestAng = a;
                }
            }
            float2 bestP = float2(-bestN.y, bestN.x);
            float vProj = dot(dVec, bestP);
            if (abs(vProj) <= 0.5 * s) {
                center = L + (ap + 0.5 * s) * bestN;
                t = tileProgressAt(center);
                if (t <= 0.0005) return half4(0.0);
                if (t >= 0.9995) return newCol;
                float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
                sdf = (max(abs(dot(q, bestN)), abs(dot(q, bestP))) - 0.5 * s) * jac;
            } else {
                float cAng = bestAng + (vProj >= 0.0 ? 0.5235988 : -0.5235988);
                float2 cDir = float2(cos(cAng), sin(cAng));
                float2 cPerp = float2(-cDir.y, cDir.x);
                center = L + 1.5773503 * s * cDir;
                t = tileProgressAt(center);
                if (t <= 0.0005) return half4(0.0);
                if (t >= 0.9995) return newCol;
                float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
                float uc = dot(q, cDir);
                float vc = dot(q, cPerp);
                sdf = (max(uc, 0.8660254 * abs(vc) - 0.5 * uc) - 0.28867513 * s) * jac;
            }
        }
    } else if (uTileShape == 6) {
        float P = pitch * 1.45;
        float2 sqC = (floor(fragCoord / P) + 0.5) * P;
        float2 d = fragCoord - sqC;
        float2 axis = float2(1.0, 0.0);
        if (abs(d.x) >= abs(d.y)) {
            axis = d.x >= 0.0 ? float2(1.0, 0.0) : float2(-1.0, 0.0);
        } else {
            axis = d.y >= 0.0 ? float2(0.0, 1.0) : float2(0.0, -1.0);
        }
        float2 perp = float2(-axis.y, axis.x);
        center = sqC + axis * (P * 0.33333334);
        t = tileProgressAt(center);
        if (t <= 0.0005) return half4(0.0);
        if (t >= 0.9995) return newCol;
        float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
        float u = dot(q, axis);
        float v = dot(q, perp);
        sdf = max(u - P * 0.16666667, (-u + abs(v) - P * 0.33333334) * 0.70710678) * jac;
    } else {
        float hexW = pitch * 1.25;
        float rRad = hexW / 1.7320508;
        float2 hexC = pointyHexCenter(fragCoord, rRad);
        float2 d = fragCoord - hexC;
        float2 axis = float2(0.0, 1.0);
        if (d.x >= 0.0 && (0.5 * d.x - 0.8660254 * d.y) >= 0.0) {
            axis = float2(0.8660254, -0.5);
        } else if (d.x < 0.0 && (-0.5 * d.x - 0.8660254 * d.y) >= 0.0) {
            axis = float2(-0.8660254, -0.5);
        }
        float2 perp = float2(-axis.y, axis.x);
        center = hexC + 0.5 * rRad * axis;
        t = tileProgressAt(center);
        if (t <= 0.0005) return half4(0.0);
        if (t >= 0.9995) return newCol;
        float2 q = transformLocal(fragCoord - center, t, alphaMul, jac);
        float u = dot(q, axis);
        float v = dot(q, perp);
        sdf = (0.8660254 * abs(u) + 0.5 * abs(v) - 0.4330127 * rRad) * jac;
    }

    if (alphaMul <= 0.001) return half4(0.0);

    // Ease each tile's scale into a 0.8px overlap as t -> 1 so tiles lock flush behind the crest.
    float seamPad = 0.85 * t * t;
    float adjSdf = sdf - seamPad;
    float cov = (1.0 - smoothstep(-0.65, 0.65, adjSdf)) * alphaMul;
    float crestBell = sin(t * 3.14159265);
    float rimBand = 1.0 - smoothstep(0.0, 1.5, abs(adjSdf));
    half rimA = half(clamp(rimBand * crestBell * uHighlightIntensity * uHighlightColor.a, 0.0, 1.0));

    half4 base = newCol * half(cov);
    half4 hi = half4(half3(uHighlightColor.rgb) * rimA, rimA);
    half4 res = hi + base * (half(1.0) - rimA);
    res.rgb = min(res.rgb, half3(res.a));
    return res;
}
"""
