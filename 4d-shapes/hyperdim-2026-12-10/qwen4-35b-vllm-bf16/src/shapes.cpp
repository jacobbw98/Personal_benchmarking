// shapes.cpp — shape library implementation.
#include "shapes.h"
#include <cmath>
#include <algorithm>

namespace {
constexpr double PI = 3.14159265358979323846;

using V5 = std::array<double,5>;

// ---- generic helpers -------------------------------------------------------

// Build a grid mesh from a parametric map. wrapU/wrapV close the surface.
struct GridMesh { std::vector<V5> verts; std::vector<Edge> edges; std::vector<Tri> tris; };

template <class F>
GridMesh gridMesh(int nu, int nv, bool wrapU, bool wrapV, F fn) {
    GridMesh g;
    auto idx = [&](int i, int j) { return i * nv + j; };
    for (int i = 0; i < nu; i++)
        for (int j = 0; j < nv; j++) {
            double u = 2*PI * i / nu, v = PI * j / (nv - 1);
            if (!wrapV) v = PI * (j / (double)(nv - 1));
            g.verts.push_back(fn(u, v));
        }
    auto link = [&](int a, int b) { g.edges.push_back({a, b}); };
    for (int i = 0; i < nu; i++) {
        int i2 = wrapU ? (i + 1) % nu : -1;
        for (int j = 0; j < nv; j++) {
            int j2 = j + 1;
            if (i2 >= 0) link(idx(i,j), idx(i2,j));
            if (j2 < nv) link(idx(i,j), idx(i,j2));
            if (i2 >= 0 && j2 < nv) {
                int a = idx(i,j), b = idx(i2,j), c = idx(i2,j2), d = idx(i,j2);
                g.tris.push_back({a,b,c});
                g.tris.push_back({a,c,d});
            }
        }
    }
    return g;
}

// Sphere mesh in 3D (x,y,z), radius r. Used for the traditional sphere and
// as the analytic slice of the glome.
GridMesh sphereMesh(int nu, int nv, double r) {
    GridMesh g;
    auto idx = [&](int i, int j) { return i * nv + j; };
    // j=0 north pole, j=nv-1 south pole
    g.verts.push_back({{0, 0, r, 0, 0}});
    for (int j = 1; j < nv - 1; j++) {
        double th = PI * j / (nv - 1);
        for (int i = 0; i < nu; i++) {
            double ph = 2*PI * i / nu;
            g.verts.push_back({{ r*sin(th)*cos(ph), r*sin(th)*sin(ph), r*cos(th), 0, 0 }});
        }
    }
    g.verts.push_back({{0, 0, -r, 0, 0}});
    int south = (int)g.verts.size() - 1;
    auto ring = [&](int j, int i) { return idx(i, j); }; // offset: ring j starts at 1 + (j-1)*nu
    auto ringIdx = [&](int j, int i) { return 1 + (j - 1) * nu + ((i % nu + nu) % nu); };
    for (int i = 0; i < nu; i++) {
        g.tris.push_back({0, ringIdx(1, i), ringIdx(1, i+1)});          // north fan
        g.tris.push_back({south, ringIdx(nv-2, i+1), ringIdx(nv-2, i)}); // south fan
        for (int j = 1; j < nv - 2; j++) {
            int a = ringIdx(j, i), b = ringIdx(j+1, i), c = ringIdx(j+1, i+1), d = ringIdx(j, i+1);
            g.tris.push_back({a,b,c});
            g.tris.push_back({a,c,d});
        }
    }
    for (int i = 0; i < nu; i++) {
        g.edges.push_back({0, ringIdx(1, i)});
        g.edges.push_back({south, ringIdx(nv-2, i)});
        for (int j = 1; j < nv - 2; j++) {
            g.edges.push_back({ringIdx(j, i), ringIdx(j+1, i)});
            g.edges.push_back({ringIdx(j, i), ringIdx(j, i+1)});
        }
    }
    (void)ring; (void)idx;
    return g;
}

// Convex polytope: edges = all pairs at minimum pairwise distance.
void polyEdges(std::vector<V5>& verts, std::vector<Edge>& edges, int dim) {
    double best = 1e30;
    auto d2 = [&](const V5& a, const V5& b) {
        double s = 0; for (int i = 0; i < dim; i++) { double t = a[i]-b[i]; s += t*t; } return s;
    };
    for (size_t i = 0; i < verts.size(); i++)
        for (size_t j = i+1; j < verts.size(); j++)
            best = std::min(best, d2(verts[i], verts[j]));
    for (size_t i = 0; i < verts.size(); i++)
        for (size_t j = i+1; j < verts.size(); j++)
            if (d2(verts[i], verts[j]) < best * (1.0 + 1e-6))
                edges.push_back({(int)i, (int)j});
}

// ---- 3D traditional shapes -------------------------------------------------

Shape cube3() {
    Shape s; s.name = "Cube"; s.dim = 3; s.kind = ShapeKind::SolidMesh3;
    s.convex = true;
    s.caption = "A cube: 6 squares, 12 edges. Slice it along z and you get a square.";
    for (int i = 0; i < 8; i++)
        s.verts.push_back({{(i&1)?1.0:-1.0, (i&2)?1.0:-1.0, (i&4)?1.0:-1.0, 0, 0}});
    for (int i = 0; i < 8; i++)
        for (int b : {1,2,4})
            if (!(i & b)) s.edges.push_back({i, i|b});
    // 6 faces, each 2 triangles
    int faces[6][4] = {{0,1,3,2},{4,6,7,5},{0,4,5,1},{2,3,7,6},{0,2,6,4},{1,5,7,3}};
    for (auto& f : faces) { s.tris.push_back({f[0],f[1],f[2]}); s.tris.push_back({f[0],f[2],f[3]}); }
    s.sliceAxis = 2; s.sliceHalfExtent = 1.0;
    return s;
}

Shape tetra3() {
    Shape s; s.name = "Tetrahedron"; s.dim = 3; s.kind = ShapeKind::SolidMesh3;
    s.convex = true;
    s.caption = "The simplest 3D solid: 4 triangles. Its z-slices are triangles.";
    double a = 1.0;
    s.verts = {{ {a,a,a,0,0}, {a,-a,-a,0,0}, {-a,a,-a,0,0}, {-a,-a,a,0,0} }};
    s.edges = {{0,1},{0,2},{0,3},{1,2},{1,3},{2,3}};
    s.tris = {{0,1,2},{0,1,3},{0,2,3},{1,2,3}};
    s.sliceAxis = 2; s.sliceHalfExtent = a;
    return s;
}

Shape octa3() {
    Shape s; s.name = "Octahedron"; s.dim = 3; s.kind = ShapeKind::SolidMesh3;
    s.convex = true;
    s.caption = "Eight triangles, the 3D dual of the cube. Z-slices: squares and diamonds.";
    s.verts = {{ {1,0,0,0,0}, {-1,0,0,0,0}, {0,1,0,0,0}, {0,-1,0,0,0}, {0,0,1,0,0}, {0,0,-1,0,0} }};
    for (int i = 0; i < 6; i++)
        for (int j = i+1; j < 6; j++)
            if ((i>>1) != (j>>1)) s.edges.push_back({i,j});
    int t[8][3] = {{0,2,4},{0,4,3},{0,3,5},{0,5,2},{1,2,4},{1,4,3},{1,3,5},{1,5,2}};
    for (auto& f : t) s.tris.push_back({f[0],f[1],f[2]});
    s.sliceAxis = 2; s.sliceHalfExtent = 1.0;
    return s;
}

Shape sphere3() {
    Shape s; s.name = "Sphere"; s.dim = 3; s.kind = ShapeKind::SolidMesh3;
    s.convex = true;
    s.caption = "A UV sphere. Every z-slice is a circle that shrinks to a point.";
    auto g = sphereMesh(28, 18, 1.0);
    s.verts = g.verts; s.edges = g.edges; s.tris = g.tris;
    s.sliceAxis = 2; s.sliceHalfExtent = 1.0;
    return s;
}

Shape torus3() {
    Shape s; s.name = "Torus"; s.dim = 3; s.kind = ShapeKind::SolidMesh3;
    s.caption = "A donut. Z-slices: one or two rings depending on height.";
    const double R = 0.72, r = 0.28;
    auto g = gridMesh(36, 18, true, true, [&](double u, double v) {
        return V5{{ (R + r*cos(v))*cos(u), (R + r*cos(v))*sin(u), r*sin(v), 0, 0 }};
    });
    // gridMesh maps v over [0,PI]; remap to [0,2PI) for the torus tube
    for (size_t k = 0; k < g.verts.size(); k++) {
        int i = (int)(k / 18), j = (int)(k % 18);
        double u = 2*PI * i / 36, v = 2*PI * j / 18;
        g.verts[k] = V5{{ (R + r*cos(v))*cos(u), (R + r*cos(v))*sin(u), r*sin(v), 0, 0 }};
    }
    s.verts = g.verts; s.edges = g.edges; s.tris = g.tris;
    s.sliceAxis = 2; s.sliceHalfExtent = r;
    return s;
}

// ---- 4D convex polytopes ---------------------------------------------------

Shape tesseract() {
    Shape s; s.name = "Tesseract"; s.dim = 4; s.kind = ShapeKind::ConvexPoly;
    s.convex = true; s.hasExtraDim = true;
    s.caption = "The 4D hypercube. Pass it through our space and you see a cube "
                "grow, slide, and shrink — its shadow changes shape with w.";
    for (int i = 0; i < 16; i++)
        s.verts.push_back({{(i&1)?1.0:-1.0, (i&2)?1.0:-1.0, (i&4)?1.0:-1.0, (i&8)?1.0:-1.0, 0}});
    polyEdges(s.verts, s.edges, 4);
    s.sliceAxis = 3; s.sliceHalfExtent = 1.0;
    // analytic slice: the tesseract "passes through" our space as a cube that
    // grows to full size at w=0 and shrinks away (Flatland-style passage)
    s.analytic = [](double sv, std::vector<Vec3>& pts, std::vector<Edge>& ed, std::vector<Tri>& tr) {
        double a = 1.0 - std::fabs(sv);
        if (a <= 1e-9) return false;
        for (int i = 0; i < 8; i++)
            pts.push_back({{ (i&1)?a:-a, (i&2)?a:-a, (i&4)?a:-a }});
        for (int i = 0; i < 8; i++)
            for (int j = i+1; j < 8; j++) {
                int d = i ^ j;
                if (d && !(d & (d-1))) ed.push_back({i, j});   // differ in one coord
            }
        // closed cube surface (12 tris) so the slice measures as a volume
        static const int faces[6][4] = {{0,1,3,2},{4,6,7,5},{0,4,5,1},{2,3,7,6},{0,2,6,4},{1,5,7,3}};
        for (auto& f : faces) { tr.push_back({f[0],f[1],f[2]}); tr.push_back({f[0],f[2],f[3]}); }
        return true;
    };
    return s;
}

Shape cell5() {
    Shape s; s.name = "5-cell"; s.dim = 4; s.kind = ShapeKind::ConvexPoly;
    s.convex = true; s.hasExtraDim = true;
    s.caption = "The 5-cell (4-simplex): the simplest 4D shape, 5 tetrahedral cells. "
                "Its w-slices are tetrahedra.";
    s.verts = {{ {0,0,0,0,0}, {1,0,0,0,0}, {0,1,0,0,0}, {0,0,1,0,0}, {0,0,0,1,0} }};
    // simplex: every pair of vertices is joined by an edge
    for (int i = 0; i < 5; i++)
        for (int j = i+1; j < 5; j++) s.edges.push_back({i, j});
    s.sliceAxis = 3; s.sliceHalfExtent = 1.0;
    return s;
}

Shape cell16() {
    Shape s; s.name = "16-cell"; s.dim = 4; s.kind = ShapeKind::ConvexPoly;
    s.convex = true; s.hasExtraDim = true;
    s.caption = "The 16-cell: 4D analogue of the octahedron, dual of the tesseract. "
                "Its w-slices are octahedra.";
    for (int i = 0; i < 4; i++)
        for (int sg : {1,-1}) {
            V5 v{}; v[i] = sg; s.verts.push_back(v);
        }
    polyEdges(s.verts, s.edges, 4);
    s.sliceAxis = 3; s.sliceHalfExtent = 1.0;
    return s;
}

Shape cell24() {
    Shape s; s.name = "24-cell"; s.dim = 4; s.kind = ShapeKind::ConvexPoly;
    s.convex = true; s.hasExtraDim = true;
    s.caption = "The 24-cell: unique to 4D, self-dual, with 24 octahedral cells. "
                "It has no 3D analogue at all.";
    for (int p0 = 0; p0 < 4; p0++)
        for (int p1 = p0+1; p1 < 4; p1++)
            for (int s0 : {1,-1})
                for (int s1 : {1,-1}) {
                    V5 v{}; v[p0] = s0; v[p1] = s1; s.verts.push_back(v);
                }
    polyEdges(s.verts, s.edges, 4);
    s.sliceAxis = 3; s.sliceHalfExtent = 1.0;
    return s;
}

Shape cell600() {
    Shape s; s.name = "600-cell"; s.dim = 4; s.kind = ShapeKind::ConvexPoly;
    s.convex = true; s.hasExtraDim = true;
    s.caption = "The 600-cell: 120 vertices, 600 tetrahedral cells, icosahedral "
                "symmetry — the densest way to pack 4D 'stars' around a point.";
    const double phi = (1.0 + std::sqrt(5.0)) / 2.0;
    // 8: permutations of (0,0,0,±1)
    for (int c = 0; c < 4; c++)
        for (int sg : {1,-1}) { V5 v{}; v[c] = sg; s.verts.push_back(v); }
    // 16: (±1/2,±1/2,±1/2,±1/2)
    for (int m = 0; m < 16; m++) {
        V5 v{};
        for (int b = 0; b < 4; b++) v[b] = (m & (1<<b)) ? 0.5 : -0.5;
        s.verts.push_back(v);
    }
    // 96: even permutations of (±1/2, ±phi/2, ±1/(2phi), 0)
    const double vals[3] = {0.5, phi/2.0, 1.0/(2.0*phi)};
    std::vector<std::array<int,4>> even;
    for (int a = 0; a < 4; a++)
        for (int b = 0; b < 4; b++) {
            if (b == a) continue;
            for (int c = 0; c < 4; c++) {
                if (c == a || c == b) continue;
                int d = 6 - a - b - c;
                int p[4] = {a,b,c,d};
                int inv = 0;
                for (int i = 0; i < 4; i++)
                    for (int j = i+1; j < 4; j++)
                        if (p[i] > p[j]) inv++;
                if (inv % 2 == 0) even.push_back({a,b,c,d});
            }
        }
    for (auto& p : even) {
        for (int sg = 0; sg < 8; sg++) {
            V5 v{};
            for (int i = 0; i < 3; i++)   // value i lands on coordinate p[i]
                v[p[i]] = vals[i] * ((sg >> i) & 1 ? 1 : -1);
            s.verts.push_back(v);          // coordinate p[3] stays 0
        }
    }
    polyEdges(s.verts, s.edges, 4);
    s.sliceAxis = 3; s.sliceHalfExtent = 1.0;
    return s;
}

// ---- 4D parametric surfaces & curves --------------------------------------

Shape glome() {
    Shape s; s.name = "Glome"; s.dim = 4; s.kind = ShapeKind::ParamMesh;
    s.hasExtraDim = true;
    s.caption = "The glome: the surface of a 4D ball (a 3-sphere). Slice it at w=s "
                "and you get an ordinary sphere of radius sqrt(1-s^2).";
    auto g = gridMesh(20, 16, true, false, [&](double u, double v) {
        // u = azimuth (wraps), v = polar in [0,PI]
        return V5{{ cos(v), sin(v)*cos(u), sin(v)*sin(u)*0.0 + sin(v)*0.0, 0, 0 }};
    });
    // proper S^3 parameterization: (cos psi, sin psi cos th, sin psi sin th cos ph, sin psi sin th sin ph)
    // rebuild with an explicit grid instead of misusing gridMesh
    g.verts.clear(); g.edges.clear(); g.tris.clear();
    const int NU = 24, NV = 16;
    auto idx = [&](int i, int j) { return i * NV + j; };
    for (int i = 0; i < NU; i++)
        for (int j = 0; j < NV; j++) {
            double psi = PI * j / (NV - 1);          // [0,PI]
            double th  = 2*PI * i / NU;              // wraps
            g.verts.push_back({{ cos(psi),
                                 sin(psi)*cos(th),
                                 sin(psi)*sin(th)*cos(th*0 + 0)*0 + sin(psi)*sin(th)*0, 0, 0 }});
        }
    // The triple-nested form is awkward; write the standard map directly:
    for (int i = 0; i < NU; i++)
        for (int j = 0; j < NV; j++) {
            double psi = PI * j / (NV - 1);
            double th  = 2*PI * i / NU;
            double ph  = th; // reuse: second angle
            g.verts[idx(i,j)] = V5{{ cos(psi),
                                     sin(psi)*cos(th),
                                     sin(psi)*sin(th)*cos(ph),
                                     sin(psi)*sin(th)*sin(ph), 0 }};
        }
    for (int i = 0; i < NU; i++) {
        int i2 = (i+1) % NU;
        for (int j = 0; j < NV; j++) {
            if (j+1 < NV) {
                g.edges.push_back({idx(i,j), idx(i2,j)});
                g.edges.push_back({idx(i,j), idx(i,j+1)});
                int a = idx(i,j), b = idx(i2,j), c = idx(i2,j+1), d = idx(i,j+1);
                g.tris.push_back({a,b,c});
                g.tris.push_back({a,c,d});
            } else {
                g.edges.push_back({idx(i,j), idx(i2,j)});
            }
        }
    }
    s.verts = g.verts; s.edges = g.edges; s.tris = g.tris;
    s.sliceAxis = 3; s.sliceHalfExtent = 1.0;
    // analytic slice: sphere of radius sqrt(1-s^2) in the (x,y,z) hyperplane
    s.analytic = [](double sv, std::vector<Vec3>& pts, std::vector<Edge>& ed, std::vector<Tri>& tr) {
        double r2 = 1.0 - sv*sv;
        if (r2 <= 1e-9) return false;
        auto g = sphereMesh(24, 14, std::sqrt(r2));
        for (auto& v : g.verts) pts.push_back({{v[0], v[1], v[2]}});
        for (auto& e : g.edges) ed.push_back(e);
        for (auto& t : g.tris) tr.push_back(t);
        return true;
    };
    return s;
}

Shape duocylinder() {
    Shape s; s.name = "Duocylinder"; s.dim = 4; s.kind = ShapeKind::ParamMesh;
    s.hasExtraDim = true;
    s.caption = "The duocylinder: a disk crossed with a disk. Slice it at w=s and "
                "you get a cylinder of radius R and half-height sqrt(R^2-s^2).";
    const double R = 1.0;
    auto sheet = [&](bool first) {
        const int NU = 32, NR = 9;
        for (int i = 0; i < NU; i++) {
            double u = 2*PI * i / NU;
            for (int k = 0; k < NR; k++) {
                double r = R * k / (NR - 1);
                for (int j = 0; j + 1 < NR; j++) {} // no-op, keep loop shape simple
            }
        }
        // explicit grid: u wraps, r open
        std::vector<V5> vs; std::vector<Edge> es; std::vector<Tri> ts;
        auto idx = [&](int i, int k) { return i * NR + k; };
        for (int i = 0; i < NU; i++)
            for (int k = 0; k < NR; k++) {
                double u = 2*PI * i / NU, r = R * k / (NR - 1);
                double cu = cos(u), su = sin(u);
                // sheet 1: circle in xy (radius R), disk in zw (radius r)
                // sheet 2: disk in xy, circle in zw — parametrized by v angle stored in r?
                // We parametrize the boundary sheets as: one factor on the circle
                // (angle u), the other a disk (radius r, angle folded into v=u*0).
                // To get a real 2D grid on each sheet we need an angle on the disk
                // factor too; use v = u for the disk angle (a valid immersion choice
                // that keeps the mesh continuous):
                double v = u;
                V5 p{};
                if (first) { p = V5{{ R*cu, R*su, r*cos(v), r*sin(v), 0 }}; }
                else       { p = V5{{ r*cos(v), r*sin(v), R*cu, R*su, 0 }}; }
                vs.push_back(p);
            }
        for (int i = 0; i < NU; i++) {
            int i2 = (i+1) % NU;
            for (int k = 0; k < NR; k++) {
                if (k+1 < NR) {
                    es.push_back({idx(i,k), idx(i2,k)});
                    es.push_back({idx(i,k), idx(i,k+1)});
                    int a = idx(i,k), b = idx(i2,k), c = idx(i2,k+1), d = idx(i,k+1);
                    ts.push_back({a,b,c}); ts.push_back({a,c,d});
                } else es.push_back({idx(i,k), idx(i2,k)});
            }
        }
        return std::make_tuple(vs, es, ts);
    };
    // two boundary sheets: build both and merge
    auto [v1, e1, t1] = sheet(true);
    auto [v2, e2, t2] = sheet(false);
    int off = (int)v1.size();
    s.verts.insert(s.verts.end(), v1.begin(), v1.end());
    s.verts.insert(s.verts.end(), v2.begin(), v2.end());
    s.edges.insert(s.edges.end(), e1.begin(), e1.end());
    for (auto& e : e2) s.edges.push_back({e.a + off, e.b + off});
    s.tris.insert(s.tris.end(), t1.begin(), t1.end());
    for (auto& t : t2) s.tris.push_back({t.a + off, t.b + off, t.c + off});
    s.sliceAxis = 3; s.sliceHalfExtent = R;
    // analytic slice: cylinder radius R, |z| <= sqrt(R^2 - s^2)
    s.analytic = [](double sv, std::vector<Vec3>& pts, std::vector<Edge>& ed, std::vector<Tri>& tr) {
        double h2 = 1.0 - sv*sv;
        if (h2 <= 1e-9) return false;
        double h = std::sqrt(h2);
        const int NC = 32;
        int base = (int)pts.size();
        for (int i = 0; i < NC; i++) {           // side ring bottom & top
            double u = 2*PI * i / NC;
            pts.push_back({{cos(u), sin(u), -h}});
            pts.push_back({{cos(u), sin(u),  h}});
        }
        pts.push_back({{0,0,-h}});               // center caps
        pts.push_back({{0,0, h}});
        int cb = base + 2*NC, ct = cb + 1;
        for (int i = 0; i < NC; i++) {
            int b0 = base + 2*i, t0 = base + 2*i + 1;
            int b1 = base + 2*((i+1)%NC), t1 = base + 2*((i+1)%NC) + 1;
            ed.push_back({b0,b1}); ed.push_back({t0,t1});
            ed.push_back({b0,t0});
            tr.push_back({b0,t1,t0}); tr.push_back({b0,b1,t1});
            tr.push_back({cb,b1,b0}); tr.push_back({ct,t0,t1});
        }
        return true;
    };
    return s;
}

Shape clifford() {
    Shape s; s.name = "Clifford torus"; s.dim = 4; s.kind = ShapeKind::ParamMesh;
    s.hasExtraDim = true;
    s.caption = "The Clifford torus: a circle crossed with a circle, flatly embedded "
                "in 4D. Slice at w=s: two circles at z = ±sqrt(r^2-s^2).";
    const double R = 0.75, r = 0.35;
    auto g = gridMesh(40, 20, true, true, [&](double u, double vv) {
        double v = 2*PI * (vv / PI) / 2.0; // gridMesh v in [0,PI]; remap below
        return V5{{0,0,0,0,0}};
    });
    // explicit remap: u wraps over [0,2PI), v wraps over [0,2PI)
    const int NU = 40, NV = 20;
    g.verts.clear(); g.edges.clear(); g.tris.clear();
    auto idx = [&](int i, int j) { return i * NV + j; };
    for (int i = 0; i < NU; i++)
        for (int j = 0; j < NV; j++) {
            double u = 2*PI * i / NU, v = 2*PI * j / NV;
            g.verts.push_back({{ R*cos(u), R*sin(u), r*cos(v), r*sin(v), 0 }});
        }
    for (int i = 0; i < NU; i++) {
        int i2 = (i+1) % NU;
        for (int j = 0; j < NV; j++) {
            int j2 = (j+1) % NV;
            g.edges.push_back({idx(i,j), idx(i2,j)});
            g.edges.push_back({idx(i,j), idx(i,j2)});
            int a = idx(i,j), b = idx(i2,j), c = idx(i2,j2), d = idx(i,j2);
            g.tris.push_back({a,b,c}); g.tris.push_back({a,c,d});
        }
    }
    s.verts = g.verts; s.edges = g.edges; s.tris = g.tris;
    s.sliceAxis = 3; s.sliceHalfExtent = r;
    s.analytic = [R, r](double sv, std::vector<Vec3>& pts, std::vector<Edge>& ed, std::vector<Tri>&) {
        double c2 = r*r - sv*sv;
        if (c2 < -1e-12) return false;
        double z = std::sqrt(std::max(0.0, c2));
        const int NC = 48;
        for (double sgn : {1.0, -1.0}) {
            int base = (int)pts.size();
            for (int i = 0; i < NC; i++) {
                double u = 2*PI * i / NC;
                pts.push_back({{ R*cos(u), R*sin(u), sgn * z }});
            }
            for (int i = 0; i < NC; i++) ed.push_back({base + i, base + (i+1)%NC});
        }
        return true;
    };
    return s;
}

Shape hyperhelix() {
    Shape s; s.name = "Hyperhelix"; s.dim = 4; s.kind = ShapeKind::Curve;
    s.hasExtraDim = true;
    s.caption = "A helix in 4D: it winds through two planes at once. At w=s you see "
                "the discrete points where the curve pierces our 3D space.";
    const int N = 240;
    for (int i = 0; i < N; i++) {
        double t = 4*PI * i / (N - 1);
        s.verts.push_back({{ cos(t), sin(t), 0.6*cos(2*t), sin(2*t), 0 }});
    }
    for (int i = 0; i + 1 < N; i++) s.edges.push_back({i, i+1});
    s.sliceAxis = 3; s.sliceHalfExtent = 1.0;
    s.analytic = [](double sv, std::vector<Vec3>& pts, std::vector<Edge>&, std::vector<Tri>&) {
        // w = sin(2t) = s  ->  2t = asin(s) + 2PIk  or  PI - asin(s) + 2PIk
        if (std::fabs(sv) > 1.0) return false;
        double a = std::asin(sv);
        std::vector<double> ts;
        for (int k = -1; k <= 4; k++)
            for (double t0 : {a + 2*PI*k, (PI - a) + 2*PI*k}) {
                double t = t0 / 2.0;
                if (t < -1e-9 || t > 4*PI + 1e-9) continue;
                ts.push_back(t);
            }
        std::sort(ts.begin(), ts.end());
        ts.erase(std::unique(ts.begin(), ts.end(),
                  [](double x, double y) { return std::fabs(x - y) < 1e-9; }),
                 ts.end());
        for (double t : ts)
            pts.push_back({{ cos(t), sin(t), 0.6*cos(2*t) }});
        return !pts.empty();
    };
    return s;
}

// ---- 5D ---------------------------------------------------------------------

Shape penteract() {
    Shape s; s.name = "Penteract"; s.dim = 5; s.kind = ShapeKind::ConvexPoly;
    s.convex = true; s.hasExtraDim = true;
    s.caption = "The penteract: a 5D hypercube with 32 vertices. The slider moves it "
                "along w; the slice at w=s is a 4D cube we flatten into our view.";
    for (int i = 0; i < 32; i++)
        s.verts.push_back({{(i&1)?1.0:-1.0, (i&2)?1.0:-1.0, (i&4)?1.0:-1.0,
                            (i&8)?1.0:-1.0, (i&16)?1.0:-1.0}});
    polyEdges(s.verts, s.edges, 5);
    s.sliceAxis = 3; s.sliceHalfExtent = 1.0;
    // analytic slice: 4D cube of half-width a=1-|s| in (x,y,z,v); flatten v
    s.analytic = [](double sv, std::vector<Vec3>& pts, std::vector<Edge>& ed, std::vector<Tri>&) {
        double a = 1.0 - std::fabs(sv);
        if (a <= 1e-6) return false;
        for (int i = 0; i < 16; i++)
            pts.push_back({{ (i&1)?a:-a, (i&2)?a:-a, (i&4)?a:-a }});
        // edges: pairs differing in exactly one of x,y,z,v  (v is flattened away)
        for (int i = 0; i < 16; i++)
            for (int j = i+1; j < 16; j++) {
                int d = i ^ j;
                if (d == 0 || (d & (d-1))) continue;      // not a power of two
                ed.push_back({i, j});
            }
        return true;
    };
    return s;
}

} // namespace

std::vector<Shape> buildShapes() {
    std::vector<Shape> v;
    // 5 traditional 3D shapes
    v.push_back(cube3());
    v.push_back(tetra3());
    v.push_back(octa3());
    v.push_back(sphere3());
    v.push_back(torus3());
    // 10 higher-dimensional shapes
    v.push_back(tesseract());
    v.push_back(cell5());
    v.push_back(cell16());
    v.push_back(cell24());
    v.push_back(cell600());
    v.push_back(glome());
    v.push_back(duocylinder());
    v.push_back(clifford());
    v.push_back(hyperhelix());
    v.push_back(penteract());
    return v;
}

const Shape& shapeAt(const std::vector<Shape>& shapes, int i) {
    return shapes[(size_t)i % shapes.size()];
}
