// 32-thread OpenMP BVH High-Poly (5M tris) -> Low-Poly Tangent-Space Normal,
// Raytraced Ambient Occlusion, and High-Poly Curvature Baker.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <vector>
#include <omp.h>

struct Vec3 {
    float x, y, z;
};

static inline Vec3 operator+(Vec3 a, Vec3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline Vec3 operator-(Vec3 a, Vec3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline Vec3 operator*(Vec3 a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static inline float dot3(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline Vec3 cross3(Vec3 a, Vec3 b) {
    return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
static inline Vec3 norm3(Vec3 a) {
    float l = std::sqrt(a.x * a.x + a.y * a.y + a.z * a.z) + 1e-12f;
    return {a.x / l, a.y / l, a.z / l};
}

struct AABB {
    float bmin[3];
    float bmax[3];
    void init() {
        bmin[0] = bmin[1] = bmin[2] = 1e30f;
        bmax[0] = bmax[1] = bmax[2] = -1e30f;
    }
    void grow(Vec3 p) {
        if (p.x < bmin[0]) bmin[0] = p.x;
        if (p.y < bmin[1]) bmin[1] = p.y;
        if (p.z < bmin[2]) bmin[2] = p.z;
        if (p.x > bmax[0]) bmax[0] = p.x;
        if (p.y > bmax[1]) bmax[1] = p.y;
        if (p.z > bmax[2]) bmax[2] = p.z;
    }
    void grow(const AABB &o) {
        for (int i = 0; i < 3; i++) {
            if (o.bmin[i] < bmin[i]) bmin[i] = o.bmin[i];
            if (o.bmax[i] > bmax[i]) bmax[i] = o.bmax[i];
        }
    }
};

struct BVHNode {
    float bmin[3];
    float bmax[3];
    uint32_t left_first; // if count > 0: first tri index; else: left child index (right = left+1)
    uint32_t count;
};

struct TriData {
    Vec3 v0, e1, e2;
    Vec3 n0, n1, n2;
    Vec3 centroid;
    AABB box;
};

struct BVH {
    std::vector<BVHNode> nodes;
    std::vector<uint32_t> tri_idx;
    const float *pos;
    const float *nrm;
    const uint32_t *idx;
    std::vector<Vec3> centroids;
    std::vector<AABB> boxes;

    void build(const float *hp_pos, const float *hp_nrm, const uint32_t *hp_idx, uint32_t F) {
        pos = hp_pos;
        nrm = hp_nrm;
        idx = hp_idx;
        tri_idx.resize(F);
        centroids.resize(F);
        boxes.resize(F);

        #pragma omp parallel for schedule(static)
        for (uint32_t f = 0; f < F; f++) {
            tri_idx[f] = f;
            uint32_t i0 = idx[f * 3 + 0], i1 = idx[f * 3 + 1], i2 = idx[f * 3 + 2];
            Vec3 p0 = {pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]};
            Vec3 p1 = {pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]};
            Vec3 p2 = {pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]};
            centroids[f] = {(p0.x + p1.x + p2.x) * (1.0f / 3.0f),
                            (p0.y + p1.y + p2.y) * (1.0f / 3.0f),
                            (p0.z + p1.z + p2.z) * (1.0f / 3.0f)};
            AABB b;
            b.init();
            b.grow(p0);
            b.grow(p1);
            b.grow(p2);
            boxes[f] = b;
        }

        nodes.reserve(F / 2 + 1024);
        nodes.push_back({});
        nodes[0].left_first = 0;
        nodes[0].count = F;
        update_bounds(0);
        subdivide(0);
    }

    void update_bounds(uint32_t ni) {
        BVHNode &node = nodes[ni];
        AABB b;
        b.init();
        uint32_t end = node.left_first + node.count;
        for (uint32_t i = node.left_first; i < end; i++) {
            b.grow(boxes[tri_idx[i]]);
        }
        std::memcpy(node.bmin, b.bmin, 12);
        std::memcpy(node.bmax, b.bmax, 12);
    }

    void subdivide(uint32_t ni) {
        if (nodes[ni].count <= 4) return;
        // Pick longest centroid-bounds axis and split at midpoint
        uint32_t first = nodes[ni].left_first;
        uint32_t count = nodes[ni].count;
        AABB cb;
        cb.init();
        for (uint32_t i = first; i < first + count; i++) cb.grow(centroids[tri_idx[i]]);
        int axis = 0;
        float ext0 = cb.bmax[0] - cb.bmin[0];
        float ext1 = cb.bmax[1] - cb.bmin[1];
        float ext2 = cb.bmax[2] - cb.bmin[2];
        if (ext1 > ext0) { axis = 1; ext0 = ext1; }
        if (ext2 > ext0) { axis = 2; ext0 = ext2; }
        if (ext0 < 1e-8f) return;

        float split = 0.5f * (cb.bmin[axis] + cb.bmax[axis]);
        uint32_t i = first, j = first + count - 1;
        while (i <= j) {
            float c = (&centroids[tri_idx[i]].x)[axis];
            if (c < split) {
                i++;
            } else {
                std::swap(tri_idx[i], tri_idx[j]);
                if (j == 0) break;
                j--;
            }
        }
        uint32_t left_count = i - first;
        if (left_count == 0 || left_count == count) {
            left_count = count / 2;
        }
        uint32_t left_idx = (uint32_t)nodes.size();
        nodes.push_back({});
        nodes.push_back({});
        nodes[left_idx].left_first = first;
        nodes[left_idx].count = left_count;
        nodes[left_idx + 1].left_first = first + left_count;
        nodes[left_idx + 1].count = count - left_count;
        nodes[ni].left_first = left_idx;
        nodes[ni].count = 0;
        update_bounds(left_idx);
        update_bounds(left_idx + 1);
        subdivide(left_idx);
        subdivide(left_idx + 1);
    }

    static inline float intersect_aabb(const BVHNode &n, Vec3 o, Vec3 inv_d, float tmin, float tmax) {
        float tx1 = (n.bmin[0] - o.x) * inv_d.x, tx2 = (n.bmax[0] - o.x) * inv_d.x;
        float t0 = std::fmin(tx1, tx2), t1 = std::fmax(tx1, tx2);
        float ty1 = (n.bmin[1] - o.y) * inv_d.y, ty2 = (n.bmax[1] - o.y) * inv_d.y;
        t0 = std::fmax(t0, std::fmin(ty1, ty2));
        t1 = std::fmin(t1, std::fmax(ty1, ty2));
        float tz1 = (n.bmin[2] - o.z) * inv_d.z, tz2 = (n.bmax[2] - o.z) * inv_d.z;
        t0 = std::fmax(t0, std::fmin(tz1, tz2));
        t1 = std::fmin(t1, std::fmax(tz1, tz2));
        if (t1 >= std::fmax(t0, tmin) && t0 <= tmax) return std::fmax(t0, tmin);
        return 1e30f;
    }

    // Cast bidirectional cage ray from P_low along N_low: finds hit closest to P_low
    // with normal alignment preference.
    bool trace_cage(Vec3 p_low, Vec3 n_low, float max_dist, Vec3 &out_p, Vec3 &out_n) const {
        Vec3 o = p_low + n_low * max_dist;
        Vec3 d = n_low * (-1.0f);
        Vec3 inv_d = {1.0f / (std::fabs(d.x) > 1e-12f ? d.x : 1e-12f),
                      1.0f / (std::fabs(d.y) > 1e-12f ? d.y : 1e-12f),
                      1.0f / (std::fabs(d.z) > 1e-12f ? d.z : 1e-12f)};
        float ray_max = 2.0f * max_dist;

        uint32_t stack[64];
        int sp = 0;
        if (intersect_aabb(nodes[0], o, inv_d, 0.0f, ray_max) < 1e29f) stack[sp++] = 0;

        float best_score_aligned = 1e30f;
        Vec3 best_p_aligned = p_low, best_n_aligned = n_low;
        float best_score_any = 1e30f;
        Vec3 best_p_any = p_low, best_n_any = n_low;

        while (sp > 0) {
            const BVHNode &node = nodes[stack[--sp]];
            if (node.count > 0) {
                for (uint32_t k = 0; k < node.count; k++) {
                    uint32_t f = tri_idx[node.left_first + k];
                    uint32_t i0 = idx[f * 3 + 0], i1 = idx[f * 3 + 1], i2 = idx[f * 3 + 2];
                    Vec3 v0 = {pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]};
                    Vec3 v1 = {pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]};
                    Vec3 v2 = {pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]};
                    Vec3 e1 = v1 - v0, e2 = v2 - v0;
                    Vec3 h = cross3(d, e2);
                    float a = dot3(e1, h);
                    if (std::fabs(a) < 1e-12f) continue;
                    float inv_a = 1.0f / a;
                    Vec3 s = o - v0;
                    float u = inv_a * dot3(s, h);
                    if (u < -1e-4f || u > 1.0001f) continue;
                    Vec3 q = cross3(s, e1);
                    float v = inv_a * dot3(d, q);
                    if (v < -1e-4f || u + v > 1.0001f) continue;
                    float t = inv_a * dot3(e2, q);
                    if (t < 0.0f || t > ray_max) continue;

                    float dist_from_lp = std::fabs(t - max_dist);
                    float w0 = 1.0f - u - v;
                    Vec3 hn = norm3({
                        w0 * nrm[i0 * 3]     + u * nrm[i1 * 3]     + v * nrm[i2 * 3],
                        w0 * nrm[i0 * 3 + 1] + u * nrm[i1 * 3 + 1] + v * nrm[i2 * 3 + 1],
                        w0 * nrm[i0 * 3 + 2] + u * nrm[i1 * 3 + 2] + v * nrm[i2 * 3 + 2],
                    });
                    float align = dot3(hn, n_low);
                    Vec3 hp = o + d * t;
                    if (align > 0.20f) {
                        if (dist_from_lp < best_score_aligned) {
                            best_score_aligned = dist_from_lp;
                            best_p_aligned = hp;
                            best_n_aligned = hn;
                        }
                    } else if (dist_from_lp < best_score_any) {
                        best_score_any = dist_from_lp;
                        best_p_any = hp;
                        best_n_any = align >= 0.0f ? hn : hn * (-1.0f);
                    }
                }
            } else {
                uint32_t l = node.left_first, r = l + 1;
                float dl = intersect_aabb(nodes[l], o, inv_d, 0.0f, ray_max);
                float dr = intersect_aabb(nodes[r], o, inv_d, 0.0f, ray_max);
                if (dl < 1e29f && sp < 63) stack[sp++] = l;
                if (dr < 1e29f && sp < 63) stack[sp++] = r;
            }
        }
        if (best_score_aligned < 1e29f) {
            out_p = best_p_aligned;
            out_n = best_n_aligned;
            return true;
        }
        if (best_score_any < 1e29f) {
            out_p = best_p_any;
            out_n = best_n_any;
            return true;
        }
        return false;
    }

    // Distance-attenuated AO raycast: returns closest hit distance in [tmin, tmax], or tmax if miss
    float trace_ao(Vec3 o, Vec3 d, float tmin, float tmax) const {
        Vec3 inv_d = {1.0f / (std::fabs(d.x) > 1e-12f ? d.x : 1e-12f),
                      1.0f / (std::fabs(d.y) > 1e-12f ? d.y : 1e-12f),
                      1.0f / (std::fabs(d.z) > 1e-12f ? d.z : 1e-12f)};
        uint32_t stack[64];
        int sp = 0;
        float closest = tmax;
        if (intersect_aabb(nodes[0], o, inv_d, tmin, closest) < 1e29f) stack[sp++] = 0;

        while (sp > 0) {
            const BVHNode &node = nodes[stack[--sp]];
            if (node.count > 0) {
                for (uint32_t k = 0; k < node.count; k++) {
                    uint32_t f = tri_idx[node.left_first + k];
                    uint32_t i0 = idx[f * 3 + 0], i1 = idx[f * 3 + 1], i2 = idx[f * 3 + 2];
                    Vec3 v0 = {pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]};
                    Vec3 v1 = {pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]};
                    Vec3 v2 = {pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]};
                    Vec3 e1 = v1 - v0, e2 = v2 - v0;
                    Vec3 h = cross3(d, e2);
                    float a = dot3(e1, h);
                    if (std::fabs(a) < 1e-12f) continue;
                    float inv_a = 1.0f / a;
                    Vec3 s = o - v0;
                    float u = inv_a * dot3(s, h);
                    if (u < 0.0f || u > 1.0f) continue;
                    Vec3 q = cross3(s, e1);
                    float v = inv_a * dot3(d, q);
                    if (v < 0.0f || u + v > 1.0f) continue;
                    float t = inv_a * dot3(e2, q);
                    if (t >= tmin && t < closest) {
                        closest = t;
                    }
                }
            } else {
                uint32_t l = node.left_first, r = l + 1;
                float dl = intersect_aabb(nodes[l], o, inv_d, tmin, closest);
                float dr = intersect_aabb(nodes[r], o, inv_d, tmin, closest);
                if (dl < dr) {
                    if (dr < 1e29f && sp < 63) stack[sp++] = r;
                    if (dl < 1e29f && sp < 63) stack[sp++] = l;
                } else {
                    if (dl < 1e29f && sp < 63) stack[sp++] = l;
                    if (dr < 1e29f && sp < 63) stack[sp++] = r;
                }
            }
        }
        return closest;
    }
};

static inline uint32_t hash_u32(uint32_t x) {
    x ^= x >> 16;
    x *= 0x7feb352du;
    x ^= x >> 15;
    x *= 0x846ca68bu;
    x ^= x >> 16;
    return x;
}

static void dilate_channel(int W, int H, std::vector<uint8_t> &mask, float *buf, int C, int iters) {
    std::vector<uint8_t> cur_m = mask;
    std::vector<uint8_t> nxt_m(mask.size());
    std::vector<float> tmp((size_t)W * H * C);

    for (int it = 0; it < iters; it++) {
        nxt_m = cur_m;
        #pragma omp parallel for schedule(static)
        for (int y = 0; y < H; y++) {
            for (int x = 0; x < W; x++) {
                size_t off = (size_t)y * W + x;
                if (cur_m[off]) {
                    for (int c = 0; c < C; c++) tmp[off * C + c] = buf[off * C + c];
                    continue;
                }
                float acc[4] = {0, 0, 0, 0};
                int cnt = 0;
                const int dx[4] = {-1, 1, 0, 0};
                const int dy[4] = {0, 0, -1, 1};
                for (int d = 0; d < 4; d++) {
                    int nx = x + dx[d], ny = y + dy[d];
                    if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
                    size_t noff = (size_t)ny * W + nx;
                    if (cur_m[noff]) {
                        for (int c = 0; c < C; c++) acc[c] += buf[noff * C + c];
                        cnt++;
                    }
                }
                if (cnt > 0) {
                    float inv = 1.0f / cnt;
                    for (int c = 0; c < C; c++) tmp[off * C + c] = acc[c] * inv;
                    nxt_m[off] = 1;
                } else {
                    for (int c = 0; c < C; c++) tmp[off * C + c] = buf[off * C + c];
                }
            }
        }
        std::memcpy(buf, tmp.data(), tmp.size() * sizeof(float));
        cur_m.swap(nxt_m);
    }
}

extern "C" void bake_hp_to_lp(
    int W, int H,
    // High-poly mesh (5M tris)
    const float *hp_pos, const float *hp_nrm, const uint32_t *hp_idx, uint32_t hp_F,
    // Low-poly mesh (recomputed smooth normals + tangents)
    const float *lp_pos, const float *lp_nrm, const float *lp_tan, const float *lp_uv,
    const uint32_t *lp_idx, uint32_t lp_F,
    // Bake params
    float cage_dist, float ao_radius, int ao_samples, int dilate_iters,
    // Outputs [H, W, ...]
    float *out_pos,     // [H, W, 3] high-poly world pos
    float *out_nrm_ws,  // [H, W, 3] high-poly world normal
    float *out_nrm_ts,  // [H, W, 3] high-poly normal in low-poly tangent space!
    float *out_tan,     // [H, W, 3] low-poly tangent
    float *out_bitan,   // [H, W, 3] low-poly bitangent
    float *out_ao,      // [H, W]    raytraced 5M-tri ambient occlusion
    float *out_curv,    // [H, W]    high-poly curvature
    uint8_t *out_mask   // [H, W]    coverage
) {
    double t0 = omp_get_wtime();
    BVH bvh;
    bvh.build(hp_pos, hp_nrm, hp_idx, hp_F);
    double t1 = omp_get_wtime();
    std::printf("  [C++ BVH] Built over %u high-poly tris (%zu nodes) in %.2fs\n", hp_F, bvh.nodes.size(), t1 - t0);
    std::fflush(stdout);

    // 1. Rasterize low-poly mesh onto UV grid
    size_t N = (size_t)W * H;
    std::vector<float> lp_p_grid(N * 3, 0.0f);
    std::vector<float> lp_n_grid(N * 3, 0.0f);
    std::memset(out_mask, 0, N);

    for (uint32_t f = 0; f < lp_F; f++) {
        uint32_t i0 = lp_idx[f * 3 + 0], i1 = lp_idx[f * 3 + 1], i2 = lp_idx[f * 3 + 2];
        float x0 = lp_uv[i0 * 2] * W, y0 = lp_uv[i0 * 2 + 1] * H;
        float x1 = lp_uv[i1 * 2] * W, y1 = lp_uv[i1 * 2 + 1] * H;
        float x2 = lp_uv[i2 * 2] * W, y2 = lp_uv[i2 * 2 + 1] * H;
        float area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
        if (std::fabs(area) < 1e-6f) continue;
        float inv_area = 1.0f / area;

        int minx = std::max(0, (int)std::floor(std::fmin(x0, std::fmin(x1, x2))) - 1);
        int maxx = std::min(W - 1, (int)std::ceil(std::fmax(x0, std::fmax(x1, x2))) + 1);
        int miny = std::max(0, (int)std::floor(std::fmin(y0, std::fmin(y1, y2))) - 1);
        int maxy = std::min(H - 1, (int)std::ceil(std::fmax(y0, std::fmax(y1, y2))) + 1);

        const float *p0 = lp_pos + i0 * 3, *p1 = lp_pos + i1 * 3, *p2 = lp_pos + i2 * 3;
        const float *n0 = lp_nrm + i0 * 3, *n1 = lp_nrm + i1 * 3, *n2 = lp_nrm + i2 * 3;
        const float *t0v = lp_tan + i0 * 4, *t1v = lp_tan + i1 * 4, *t2v = lp_tan + i2 * 4;

        for (int py = miny; py <= maxy; py++) {
            float cy = py + 0.5f;
            for (int px = minx; px <= maxx; px++) {
                float cx = px + 0.5f;
                float w0 = ((x1 - cx) * (y2 - cy) - (x2 - cx) * (y1 - cy)) * inv_area;
                float w1 = ((x2 - cx) * (y0 - cy) - (x0 - cx) * (y2 - cy)) * inv_area;
                float w2 = 1.0f - w0 - w1;
                if (w0 < -0.02f || w1 < -0.02f || w2 < -0.02f) continue;
                size_t off = (size_t)py * W + px;
                uint8_t inside = (w0 >= 0.0f && w1 >= 0.0f && w2 >= 0.0f) ? 2 : 1;
                if (out_mask[off] >= inside) continue;
                out_mask[off] = inside;

                lp_p_grid[off * 3 + 0] = w0 * p0[0] + w1 * p1[0] + w2 * p2[0];
                lp_p_grid[off * 3 + 1] = w0 * p0[1] + w1 * p1[1] + w2 * p2[1];
                lp_p_grid[off * 3 + 2] = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];

                Vec3 nn = norm3({w0 * n0[0] + w1 * n1[0] + w2 * n2[0],
                                 w0 * n0[1] + w1 * n1[1] + w2 * n2[1],
                                 w0 * n0[2] + w1 * n1[2] + w2 * n2[2]});
                lp_n_grid[off * 3 + 0] = nn.x;
                lp_n_grid[off * 3 + 1] = nn.y;
                lp_n_grid[off * 3 + 2] = nn.z;

                Vec3 tt = {w0 * t0v[0] + w1 * t1v[0] + w2 * t2v[0],
                           w0 * t0v[1] + w1 * t1v[1] + w2 * t2v[1],
                           w0 * t0v[2] + w1 * t1v[2] + w2 * t2v[2]};
                tt = norm3(tt - nn * dot3(tt, nn));
                float sgn = (w0 * t0v[3] + w1 * t1v[3] + w2 * t2v[3]) >= 0.0f ? 1.0f : -1.0f;
                Vec3 bb = cross3(nn, tt) * sgn;

                out_tan[off * 3 + 0] = tt.x; out_tan[off * 3 + 1] = tt.y; out_tan[off * 3 + 2] = tt.z;
                out_bitan[off * 3 + 0] = bb.x; out_bitan[off * 3 + 1] = bb.y; out_bitan[off * 3 + 2] = bb.z;
            }
        }
    }

    // 2. 32-thread High-Poly -> Low-Poly Raycast + Raytraced Ambient Occlusion
    uint64_t hit_cnt = 0, cov_cnt = 0;
    const float GOLDEN_ANGLE = 2.39996323f;

    #pragma omp parallel for schedule(dynamic, 16) reduction(+:hit_cnt, cov_cnt)
    for (int py = 0; py < H; py++) {
        for (int px = 0; px < W; px++) {
            size_t off = (size_t)py * W + px;
            if (!out_mask[off]) {
                out_nrm_ts[off * 3 + 0] = 0.0f;
                out_nrm_ts[off * 3 + 1] = 0.0f;
                out_nrm_ts[off * 3 + 2] = 1.0f;
                out_ao[off] = 1.0f;
                out_curv[off] = 0.0f;
                continue;
            }
            cov_cnt++;
            Vec3 p_low = {lp_p_grid[off * 3], lp_p_grid[off * 3 + 1], lp_p_grid[off * 3 + 2]};
            Vec3 n_low = {lp_n_grid[off * 3], lp_n_grid[off * 3 + 1], lp_n_grid[off * 3 + 2]};
            Vec3 t_low = {out_tan[off * 3], out_tan[off * 3 + 1], out_tan[off * 3 + 2]};
            Vec3 b_low = {out_bitan[off * 3], out_bitan[off * 3 + 1], out_bitan[off * 3 + 2]};

            Vec3 p_hp = p_low, n_hp = n_low;
            bool hit = bvh.trace_cage(p_low, n_low, cage_dist, p_hp, n_hp);
            if (!hit) {
                hit = bvh.trace_cage(p_low, n_low, cage_dist * 2.5f, p_hp, n_hp);
            }
            if (hit) hit_cnt++;

            out_pos[off * 3 + 0] = p_hp.x;
            out_pos[off * 3 + 1] = p_hp.y;
            out_pos[off * 3 + 2] = p_hp.z;
            out_nrm_ws[off * 3 + 0] = n_hp.x;
            out_nrm_ws[off * 3 + 1] = n_hp.y;
            out_nrm_ws[off * 3 + 2] = n_hp.z;

            // Transform high-poly normal into low-poly tangent space!
            float tsx = dot3(n_hp, t_low);
            float tsy = dot3(n_hp, b_low);
            float tsz = dot3(n_hp, n_low);
            if (tsz < 0.05f) {
                // Clamp extreme grazing bake artifacts gracefully
                tsz = 0.05f;
            }
            Vec3 nts = norm3({tsx, tsy, tsz});
            out_nrm_ts[off * 3 + 0] = nts.x;
            out_nrm_ts[off * 3 + 1] = nts.y;
            out_nrm_ts[off * 3 + 2] = nts.z;

            // Cosine-weighted hemisphere raytraced AO against the 5M-tri high-poly BVH
            Vec3 up = std::fabs(n_hp.y) < 0.9f ? Vec3{0, 1, 0} : Vec3{1, 0, 0};
            Vec3 u_ax = norm3(cross3(up, n_hp));
            Vec3 v_ax = cross3(n_hp, u_ax);
            uint32_t rng = hash_u32((uint32_t)(py * 73856093u ^ px * 19349663u));
            float phi0 = (rng & 0xFFFFu) * (6.2831853f / 65536.0f);
            Vec3 ao_orig = p_hp + n_hp * (ao_radius * 0.008f);

            float occ = 0.0f;
            for (int s = 0; s < ao_samples; s++) {
                float u = (s + 0.5f) / (float)ao_samples;
                float r = std::sqrt(u);
                float theta = phi0 + s * GOLDEN_ANGLE;
                float lx = r * std::cos(theta);
                float ly = r * std::sin(theta);
                float lz = std::sqrt(std::fmax(0.0f, 1.0f - u));
                Vec3 dir = norm3(u_ax * lx + v_ax * ly + n_hp * lz);
                float dist = bvh.trace_ao(ao_orig, dir, ao_radius * 0.004f, ao_radius);
                if (dist < ao_radius) {
                    // Distance-attenuated occlusion: close crevices darken strongly
                    float f_att = 1.0f - (dist / ao_radius);
                    occ += f_att * f_att * 0.65f + f_att * 0.35f;
                }
            }
            float ao_val = 1.0f - (occ / (float)ao_samples);
            out_ao[off] = std::fmax(0.18f, std::fmin(1.0f, ao_val));
        }
    }

    // 3. High-poly curvature from 3D high-poly normal divergence across neighboring texels!
    #pragma omp parallel for schedule(static)
    for (int py = 0; py < H; py++) {
        for (int px = 0; px < W; px++) {
            size_t off = (size_t)py * W + px;
            if (!out_mask[off]) { out_curv[off] = 0.0f; continue; }
            Vec3 p0 = {out_pos[off * 3], out_pos[off * 3 + 1], out_pos[off * 3 + 2]};
            Vec3 n0 = {out_nrm_ws[off * 3], out_nrm_ws[off * 3 + 1], out_nrm_ws[off * 3 + 2]};
            float acc = 0.0f;
            int cnt = 0;
            const int radii[2] = {1, 3};
            for (int ri = 0; ri < 2; ri++) {
                int r = radii[ri];
                const int dxy[4][2] = {{-r, 0}, {r, 0}, {0, -r}, {0, r}};
                for (int d = 0; d < 4; d++) {
                    int nx = px + dxy[d][0], ny = py + dxy[d][1];
                    if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
                    size_t noff = (size_t)ny * W + nx;
                    if (!out_mask[noff]) continue;
                    Vec3 p1 = {out_pos[noff * 3], out_pos[noff * 3 + 1], out_pos[noff * 3 + 2]};
                    Vec3 n1 = {out_nrm_ws[noff * 3], out_nrm_ws[noff * 3 + 1], out_nrm_ws[noff * 3 + 2]};
                    Vec3 dp = p1 - p0;
                    float len = std::sqrt(dot3(dp, dp));
                    if (len < 1e-6f || len > cage_dist * 2.0f) continue;
                    // Convex ridge: neighbor normal tilts away from dp -> dot(n1 - n0, dp) > 0
                    // Concave crevice: dot(n1 - n0, dp) < 0
                    float c = dot3(n1 - n0, dp) / len;
                    acc += c;
                    cnt++;
                }
            }
            float curv = cnt > 0 ? (acc / cnt) * 1.45f : 0.0f;
            out_curv[off] = std::fmax(-1.0f, std::fmin(1.0f, curv));
        }
    }

    double t2 = omp_get_wtime();
    std::printf("  [C++ Bake] Raycasted %llu/%llu texels (%.1f%% hit) + %d-ray AO + HP curv in %.2fs\n",
                (unsigned long long)hit_cnt, (unsigned long long)cov_cnt,
                cov_cnt ? 100.0 * hit_cnt / cov_cnt : 0.0, ao_samples, t2 - t1);
    std::fflush(stdout);

    // 4. Multi-threaded UV gutter dilation
    std::vector<uint8_t> mask_v(out_mask, out_mask + N);
    dilate_channel(W, H, mask_v, out_pos, 3, dilate_iters);
    dilate_channel(W, H, mask_v, out_nrm_ws, 3, dilate_iters);
    dilate_channel(W, H, mask_v, out_nrm_ts, 3, dilate_iters);
    dilate_channel(W, H, mask_v, out_tan, 3, dilate_iters);
    dilate_channel(W, H, mask_v, out_bitan, 3, dilate_iters);
    dilate_channel(W, H, mask_v, out_ao, 1, dilate_iters);
    dilate_channel(W, H, mask_v, out_curv, 1, dilate_iters);
    double t3 = omp_get_wtime();
    std::printf("  [C++ Dilate] %d-px gutter dilation in %.2fs\n", dilate_iters, t3 - t2);
    std::fflush(stdout);
}
