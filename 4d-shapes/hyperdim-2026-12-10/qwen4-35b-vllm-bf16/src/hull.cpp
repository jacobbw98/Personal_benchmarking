// hull.cpp — incremental 3D convex hull with a 2D (coplanar) fallback.
#include "hull.h"
#include <algorithm>
#include <functional>

namespace {
struct F { std::vector<int> v; };

Vec3 faceNormal(const std::vector<Vec3>& pts, const F& f) {
    if (f.v.size() < 3) return { {0,0,0} };
    Vec3 n{ {0,0,0} };
    for (size_t i = 0; i < f.v.size(); i++) {
        const Vec3& a = pts[f.v[i]];
        const Vec3& b = pts[f.v[(i+1)%f.v.size()]];
        n = n + cross(a, b);
    }
    return n * 0.5;
}

int visCount(const std::vector<char>& v) {
    int k = 0; for (char c : v) k += c; return k;
}

// 2D convex hull (monotone chain); returns CCW indices, <= 1e-12 collinear dropped.
std::vector<int> monotone2D(const std::vector<std::pair<double,double>>& p) {
    int n = (int)p.size();
    std::vector<int> ord(n);
    for (int i = 0; i < n; i++) ord[i] = i;
    std::sort(ord.begin(), ord.end(), [&](int a, int b) { return p[a] < p[b]; });
    auto crs = [&](int o, int a, int b) {
        return (p[a].first-p[o].first)*(p[b].second-p[o].second)
             - (p[a].second-p[o].second)*(p[b].first-p[o].first);
    };
    std::vector<int> h(2*n+1);
    int k = 0;
    for (int i = 0; i < n; i++) {
        int id = ord[i];
        while (k >= 2 && crs(h[k-2], h[k-1], id) <= 1e-12) k--;
        h[k++] = id;
    }
    int lower = k + 1;
    for (int i = n-2; i >= 0; i--) {
        int id = ord[i];
        while (k >= lower && crs(h[k-2], h[k-1], id) <= 1e-12) k--;
        h[k++] = id;
    }
    h.resize(k-1);
    return h;
}
} // namespace

double meshVolumeArea(const std::vector<Vec3>& pts, const std::vector<Tri>& tris,
                      double& area) {
    double vol = 0; area = 0;
    for (auto& t : tris) {
        const Vec3& a = pts[t.a]; const Vec3& b = pts[t.b]; const Vec3& c = pts[t.c];
        vol += a.dot(cross(b, c)) / 6.0;
        area += cross(b - a, c - a).len() / 2.0;
    }
    return vol;
}

HullResult convexHull3D(const std::vector<Vec3>& pts) {
    HullResult R;
    int n = (int)pts.size();
    if (n < 4) return R;

    std::vector<int> uniq;
    for (int i = 0; i < n; i++) {
        bool dup = false;
        for (int j : uniq) if (dist2(pts[i], pts[j]) < 1e-14) { dup = true; break; }
        if (!dup) uniq.push_back(i);
    }
    n = (int)uniq.size();
    if (n < 4) return R;
    std::vector<Vec3> P(n);
    for (int i = 0; i < n; i++) P[i] = pts[uniq[i]];


    // initial tetrahedron seed
    int i0 = 0;
    int i1 = 0; { double bd = -1;
        for (int i = 0; i < n; i++) {
            double d = (P[i] - P[i0]).len();
            if (d > bd) { bd = d; i1 = i; }
        } }
    Vec3 d1 = (P[i1] - P[i0]).normalized();
    int i2 = 0; { double bd = -1;
        for (int i = 0; i < n; i++) {
            Vec3 v = P[i] - P[i0];
            double dp = (v - d1 * v.dot(d1)).len();
            if (dp > bd) { bd = dp; i2 = i; }
        } }
    Vec3 n0 = cross(P[i2] - P[i0], P[i1] - P[i0]).normalized();
    int i3 = -1; { double bd = 1e-9;
        for (int i = 0; i < n; i++) {
            double dp = std::fabs((P[i] - P[i0]).dot(n0));
            if (dp > bd) { bd = dp; i3 = i; }
        } }

    if (i3 < 0) {
        // all points coplanar: 2D hull in the plane frame
        Vec3 u = (P[i1] - P[i0]).normalized();
        Vec3 w = cross(n0, u);
        std::vector<std::pair<double,double>> uv(n);
        for (int i = 0; i < n; i++) {
            Vec3 d = P[i] - P[i0];
            uv[i] = { d.dot(u), d.dot(w) };
        }
        auto poly = monotone2D(uv);
        if (poly.size() < 3) return R;
        std::vector<int> remap(n, -1);
        std::vector<Vec3> outPts;
        for (int idx : poly) { remap[idx] = (int)outPts.size(); outPts.push_back(P[idx]); }
        R.pts = outPts;
        HullFace hf;
        for (int idx : poly) hf.verts.push_back(remap[idx]);
        R.faces.push_back(hf);
        std::vector<Tri> tris;
        for (size_t i = 1; i + 1 < hf.verts.size(); i++)
            tris.push_back({ hf.verts[0], hf.verts[i], hf.verts[i+1] });
        double a;
        meshVolumeArea(R.pts, tris, a);
        R.area = a;
        R.volume = 0;
        return R;
    }

    std::vector<F> faces = { { {i0,i1,i2} }, { {i0,i1,i3} }, { {i0,i2,i3} }, { {i1,i2,i3} } };
    // orient each seed face away from its opposite seed vertex; the centroid
    // test degenerates when a face plane passes through the centroid (cube!)
    const int opp[4] = { i3, i2, i1, i0 };
    for (size_t k = 0; k < faces.size(); k++) {
        Vec3 fn = faceNormal(P, faces[k]);
        if (fn.dot(P[opp[k]] - P[faces[k].v[0]]) > 0)
            std::reverse(faces[k].v.begin(), faces[k].v.end());
    }

    const double EPS = 1e-9;
    std::vector<char> used(n, 0);
    used[i0] = used[i1] = used[i2] = used[i3] = 1;

    for (int pi = 0; pi < n; pi++) {
        if (used[pi]) continue;
        const Vec3& p = P[pi];
        std::vector<char> vis(faces.size(), 0);
        bool any = false;
        for (size_t fi = 0; fi < faces.size(); fi++) {
            Vec3 fn = faceNormal(P, faces[fi]);
            double fl = fn.len();
            if (fl < 1e-12) continue;
            if (fn.dot(p - P[faces[fi].v[0]]) > EPS * fl) { vis[fi] = 1; any = true; }
        }
        if (!any) { used[pi] = 1; continue; }
        std::vector<std::pair<int,int>> horizon;
        for (size_t fi = 0; fi < faces.size(); fi++) {
            if (!vis[fi]) continue;
            const auto& v = faces[fi].v;
            for (size_t k = 0; k < v.size(); k++)
                horizon.push_back({ v[k], v[(k+1)%v.size()] });
        }
        std::vector<std::pair<int,int>> keep;
        for (auto& e : horizon) {
            bool dup = false;
            for (auto& f2 : horizon)
                if (f2.first == e.second && f2.second == e.first) { dup = true; break; }
            if (!dup) keep.push_back(e);
        }
        std::vector<F> nf;
        nf.reserve(faces.size() - (size_t)visCount(vis) + keep.size());
        for (size_t fi = 0; fi < faces.size(); fi++)
            if (!vis[fi]) nf.push_back(faces[fi]);
        for (auto& e : keep) {
            F f; f.v = { e.second, e.first, pi };
            // orient by the processed points: they must end up strictly on
            // the negative side; if most used points are positive, flip
            Vec3 fn = faceNormal(P, f);
            double fl = fn.len();
            if (fl > 1e-12) {
                int pos = 0, neg = 0;
                for (int i = 0; i < n; i++) {
                    if (!used[i]) continue;
                    double d = fn.dot(P[i] - P[f.v[0]]);
                    if (d > EPS * fl) pos++;
                    else if (d < -EPS * fl) neg++;
                }
                if (pos > neg) std::reverse(f.v.begin(), f.v.end());
            }
            nf.push_back(f);
        }
        faces.swap(nf);
        used[pi] = 1;
    }

    std::vector<int> remap(n, -1);
    std::vector<Vec3> outPts;
    for (auto& f : faces)
        for (int idx : f.v)
            if (remap[idx] < 0) { remap[idx] = (int)outPts.size(); outPts.push_back(P[idx]); }
    R.pts = outPts;
    for (auto& f : faces) {
        HullFace hf;
        for (int idx : f.v) hf.verts.push_back(remap[idx]);
        R.faces.push_back(hf);
    }
    std::vector<Tri> tris;
    for (auto& f : R.faces)
        for (size_t i = 1; i + 1 < f.verts.size(); i++)
            tris.push_back({ f.verts[0], f.verts[i], f.verts[i+1] });
    double a;
    R.volume = std::fabs(meshVolumeArea(R.pts, tris, a));
    R.area = a;
    return R;
}
