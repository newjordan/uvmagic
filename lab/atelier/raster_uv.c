// Fast UV-space barycentric rasterizer for baking 3D pos, normal, tangent,
// bitangent, curvature, and AO onto a 4096x4096 atlas.
#include <math.h>
#include <stdint.h>
#include <stdlib.h>

static inline float clampf(float v, float lo, float hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

void rasterize_uv_attributes(
    int W, int H,
    const float *pos,      // [V, 3]
    const float *nrm,      // [V, 3]
    const float *tan,      // [V, 4] (xyz + sign)
    const float *uv,       // [V, 2]
    const float *curv,     // [V]
    const float *ao,       // [V]
    const uint32_t *idx,   // [F * 3]
    int F,
    float *out_pos,        // [H, W, 3]
    float *out_nrm,        // [H, W, 3]
    float *out_tan,        // [H, W, 3]
    float *out_bitan,      // [H, W, 3]
    float *out_curv,       // [H, W]
    float *out_ao,         // [H, W]
    uint8_t *out_mask      // [H, W]
) {
    for (int f = 0; f < F; f++) {
        uint32_t i0 = idx[f * 3 + 0];
        uint32_t i1 = idx[f * 3 + 1];
        uint32_t i2 = idx[f * 3 + 2];

        float x0 = uv[i0 * 2 + 0] * W;
        float y0 = uv[i0 * 2 + 1] * H;
        float x1 = uv[i1 * 2 + 0] * W;
        float y1 = uv[i1 * 2 + 1] * H;
        float x2 = uv[i2 * 2 + 0] * W;
        float y2 = uv[i2 * 2 + 1] * H;

        float area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
        if (fabsf(area) < 1e-6f) continue;
        float inv_area = 1.0f / area;

        int minx = (int)floorf(fminf(x0, fminf(x1, x2))) - 1;
        int maxx = (int)ceilf(fmaxf(x0, fmaxf(x1, x2))) + 1;
        int miny = (int)floorf(fminf(y0, fminf(y1, y2))) - 1;
        int maxy = (int)ceilf(fmaxf(y0, fmaxf(y1, y2))) + 1;
        if (minx < 0) minx = 0;
        if (miny < 0) miny = 0;
        if (maxx >= W) maxx = W - 1;
        if (maxy >= H) maxy = H - 1;

        const float *p0 = pos + i0 * 3, *p1 = pos + i1 * 3, *p2 = pos + i2 * 3;
        const float *n0 = nrm + i0 * 3, *n1 = nrm + i1 * 3, *n2 = nrm + i2 * 3;
        const float *t0 = tan + i0 * 4, *t1 = tan + i1 * 4, *t2 = tan + i2 * 4;
        float c0 = curv[i0], c1 = curv[i1], c2 = curv[i2];
        float a0 = ao[i0], a1 = ao[i1], a2 = ao[i2];

        for (int py = miny; py <= maxy; py++) {
            float cy = py + 0.5f;
            for (int px = minx; px <= maxx; px++) {
                float cx = px + 0.5f;
                float w0 = ((x1 - cx) * (y2 - cy) - (x2 - cx) * (y1 - cy)) * inv_area;
                float w1 = ((x2 - cx) * (y0 - cy) - (x0 - cx) * (y2 - cy)) * inv_area;
                float w2 = 1.0f - w0 - w1;
                if (w0 < -0.02f || w1 < -0.02f || w2 < -0.02f) continue;
                int off = py * W + px;
                // Prefer strictly inside pixels over 0.02-margin edge pixels
                int inside = (w0 >= 0.0f && w1 >= 0.0f && w2 >= 0.0f) ? 2 : 1;
                if (out_mask[off] >= inside) continue;
                out_mask[off] = (uint8_t)inside;

                float *op = out_pos + off * 3;
                op[0] = w0 * p0[0] + w1 * p1[0] + w2 * p2[0];
                op[1] = w0 * p0[1] + w1 * p1[1] + w2 * p2[1];
                op[2] = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];

                float nx = w0 * n0[0] + w1 * n1[0] + w2 * n2[0];
                float ny = w0 * n0[1] + w1 * n1[1] + w2 * n2[1];
                float nz = w0 * n0[2] + w1 * n1[2] + w2 * n2[2];
                float nl = sqrtf(nx * nx + ny * ny + nz * nz) + 1e-8f;
                nx /= nl; ny /= nl; nz /= nl;
                float *on = out_nrm + off * 3;
                on[0] = nx; on[1] = ny; on[2] = nz;

                float tx = w0 * t0[0] + w1 * t1[0] + w2 * t2[0];
                float ty = w0 * t0[1] + w1 * t1[1] + w2 * t2[1];
                float tz = w0 * t0[2] + w1 * t1[2] + w2 * t2[2];
                // Gram-Schmidt orthogonalize tangent to normal
                float dot = tx * nx + ty * ny + tz * nz;
                tx -= dot * nx; ty -= dot * ny; tz -= dot * nz;
                float tl = sqrtf(tx * tx + ty * ty + tz * tz) + 1e-8f;
                tx /= tl; ty /= tl; tz /= tl;
                float *ot = out_tan + off * 3;
                ot[0] = tx; ot[1] = ty; ot[2] = tz;

                float sgn = (w0 * t0[3] + w1 * t1[3] + w2 * t2[3]) >= 0.0f ? 1.0f : -1.0f;
                float *ob = out_bitan + off * 3;
                ob[0] = sgn * (ny * tz - nz * ty);
                ob[1] = sgn * (nz * tx - nx * tz);
                ob[2] = sgn * (nx * ty - ny * tx);

                out_curv[off] = w0 * c0 + w1 * c1 + w2 * c2;
                out_ao[off] = w0 * a0 + w1 * a1 + w2 * a2;
            }
        }
    }
}
