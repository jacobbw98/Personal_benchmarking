// slicing.cpp — slice dispatcher: analytic, edge-crossing + hull, or mesh outline.
#include "slicing.h"
#include "hull.h"
#include <map>
#include <cmath>

namespace {

void hullToSlice(const HullResult& h, SliceResult& R) {
    if (h.faces.empty()) return;
    for (auto& f : h.faces) {
        for (size_t i = 1; i + 1 < f.verts.size(); i++)
            R.tris.push_back({ f.verts[0], f.verts[i], f.verts[i+1] });
        for (size_t i = 0; i < f.verts.size(); i++) {
            int a = f.verts[i], b = f.verts[(i+1)%f.verts.size()];
            if (a > b) std::swap(a, b);
            R.outline.push_back({a, b});
        }
    }
    // dedupe outline
    std::vector<std::pair<int,int>> ded;
    for (auto& e : R.outline) {
        bool dup = false;
        for (auto& d : ded) if (d == e) { dup = true; break; }
        if (!dup) ded.push_back(e);
    }
    R.outline.swap(ded);
}

void measureSlice(const std::vector<Vec3>& pts, const std::vector<Tri>& tris,
                  SliceResult& R) {
    double area;
    double vol = std::fabs(meshVolumeArea(pts, tris, area));
    R.measure = (vol > 1e-9) ? vol : area;
}

} // namespace

SliceResult sliceShape(const Shape& s, double w) {
    SliceResult R;

    // 1. analytic slices (glome, duocylinder, Clifford, hyperhelix, penteract)
    if (s.analytic) {
        std::vector<Edge> ed;
        std::vector<Tri> tr;
        if (s.analytic(w, R.pts, ed, tr)) {
            for (auto& e : ed) R.outline.push_back({ e.a, e.b });
            R.tris = tr;
        }
        R.empty = R.pts.empty();
        if (!R.empty) measureSlice(R.pts, R.tris, R);
        return R;
    }

    // 2. edge/hyperplane intersections
    int axis = s.sliceAxis;
    auto coord = [&](const std::array<double,5>& v, int k) { return v[k]; };
    std::map<std::pair<int,int>, int> edgePt; // (lo,hi) -> point index
    std::vector<int> onPlane(s.verts.size(), -1); // vertex -> slice point index

    // project an edge point onto the slice hyperplane (a 3D affine subspace)
    auto slicePoint = [&](int a, int b, double t) {
        Vec3 p{ {0,0,0} };
        int k = 0;
        for (int i = 0; i < s.dim; i++) {
            if (i == axis) continue;
            if (k < 3) {
                p[k] = coord(s.verts[a], i) + t * (coord(s.verts[b], i) - coord(s.verts[a], i));
                k++;
            }
        }
        if (axis == 2) p[2] = w;   // 3D slices float at the plane height
        return p;
    };

    for (auto& e : s.edges) {
        double va = coord(s.verts[e.a], axis), vb = coord(s.verts[e.b], axis);
        bool cross = (va < w && vb > w) || (vb < w && va > w);
        if (!cross) continue;
        double t = (w - va) / (vb - va);
        edgePt[{ std::min(e.a,e.b), std::max(e.a,e.b) }] = (int)R.pts.size();
        R.pts.push_back(slicePoint(e.a, e.b, t));
    }
    // vertices lying in the hyperplane are slice vertices too (e.g. 16-cell w=0)
    for (int i = 0; i < (int)s.verts.size(); i++) {
        if (std::fabs(coord(s.verts[i], axis) - w) >= 1e-9) continue;
        onPlane[i] = (int)R.pts.size();
        R.pts.push_back(slicePoint(i, i, 0.0));
    }
    R.empty = R.pts.empty();
    if (R.empty) return R;

    // 3. fill / outline depending on kind
    if (s.kind == ShapeKind::SolidMesh3 && !s.convex) {
        // non-convex mesh: intersect every triangle with the plane. Mesh
        // diagonals are not shape edges, so crossings are computed here too.
        for (auto& t : s.tris) {
            std::vector<int> hits;
            int es[3][3] = { {t.a,t.b},{t.b,t.c},{t.c,t.a} };
            for (auto& e : es) {
                int va = e[0], vb = e[1];
                if (onPlane[va] >= 0 && onPlane[vb] >= 0) {
                    hits.push_back(onPlane[va]);
                    hits.push_back(onPlane[vb]);
                    continue;
                }
                double za = coord(s.verts[va], axis), zb = coord(s.verts[vb], axis);
                if (!((za < w && zb > w) || (zb < w && za > w))) continue;
                double tt = (w - za) / (zb - za);
                auto it = edgePt.find({ std::min(va,vb), std::max(va,vb) });
                if (it != edgePt.end()) { hits.push_back(it->second); continue; }
                Vec3 q = slicePoint(va, vb, tt);
                int found = -1;
                for (int i = 0; i < (int)R.pts.size(); i++)
                    if ((R.pts[i] - q).len() < 1e-9) { found = i; break; }
                if (found < 0) { found = (int)R.pts.size(); R.pts.push_back(q); }
                hits.push_back(found);
            }
            for (int v : {t.a, t.b, t.c})
                if (onPlane[v] >= 0) hits.push_back(onPlane[v]);
            std::vector<int> dh;   // dedupe, keep order
            for (int x : hits) {
                bool dup = false;
                for (int y : dh) if (x == y) { dup = true; break; }
                if (!dup) dh.push_back(x);
            }
            if (dh.size() >= 2)
                R.outline.push_back({ std::min(dh[0],dh[1]), std::max(dh[0],dh[1]) });
        }
        return R;
    }

    // convex solid / convex polytope: the slice is the convex hull of the
    // crossing points and the vertices lying in the hyperplane
    HullResult h = convexHull3D(R.pts);
    hullToSlice(h, R);
    R.pts.swap(h.pts);   // tris/outline index into h.pts, not the input order
    measureSlice(R.pts, R.tris, R);
    return R;
}

double sliceMeasure(const Shape& s, double w) {
    return sliceShape(s, w).measure;
}
