// app.cpp — scene building, self-tests, headless rendering, main dispatch.
// The GUI lives in gui.cpp; everything geometry-related is pure C++ here so
// the whole pipeline is verifiable without a window.
#include "nd.h"
#include "shapes.h"
#include "hull.h"
#include "slicing.h"
#include "raster.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

void runGUI(int argc, char** argv);

enum RenderMode { MODE_PROJECT, MODE_SLICE, MODE_SHADOW };

struct Scene {
    std::vector<Vec3> verts;
    std::vector<Edge> edges;
    std::vector<Tri>  tris;
    std::vector<double> heat;        // extra-dim coordinate per vertex
    bool hasHeat = false;
    std::vector<Vec3> ghostVerts;    // full-object context wireframe
    std::vector<Edge> ghostEdges;
    std::vector<Vec3> points;        // point sprites (curve slices)
    std::string note;
};

namespace {

// translate along the slice axis by w, then apply the 4D/5D rotations
template <int D>
void transformVert(std::array<double,5>& raw, int axis, double w, double a1, double a2) {
    if constexpr (D == 4) {
        Vec4 v; for (int i = 0; i < 4; i++) v[i] = raw[i];
        v[axis] += w;
        rot_plane(v, 0, 3, a1);
        rot_plane(v, 2, 3, a2);
        for (int i = 0; i < 4; i++) raw[i] = v[i];
    } else if constexpr (D == 5) {
        Vec5 v; for (int i = 0; i < 5; i++) v[i] = raw[i];
        v[axis] += w;
        rot_plane(v, 0, 3, a1);
        rot_plane(v, 1, 4, a2 * 0.7);
        rot_plane(v, 2, 3, a2 * 0.35);
        for (int i = 0; i < 5; i++) raw[i] = v[i];
    }
}

Scene buildScene(const Shape& s, double w, const ProjParams& pp, RenderMode mode,
                 double a1, double a2, bool ghost) {
    Scene sc;
    int axis = s.sliceAxis;

    if (mode == MODE_SLICE) {
        SliceResult sr = sliceShape(s, w);
        sc.verts = sr.pts;
        for (auto& e : sr.outline) sc.edges.push_back({ e.first, e.second });
        sc.tris = sr.tris;
        if (s.kind == ShapeKind::Curve && sr.tris.empty())
            sc.points = sr.pts;   // render as dots
        sc.note = sr.empty ? "empty slice" : "";
        if (ghost && s.dim > 3) {
            // full-object context wireframe
            std::vector<std::array<double,5>> tmp = s.verts;
            for (auto& v : tmp) transformVert<5>(v, axis, w, a1, a2); // no-op coords beyond dim
            for (size_t i = 0; i < tmp.size(); i++) {
                if (s.dim == 4) sc.ghostVerts.push_back(project(Vec4{ {tmp[i][0],tmp[i][1],tmp[i][2],tmp[i][3]} }, pp));
                else sc.ghostVerts.push_back(project(Vec5{ {tmp[i][0],tmp[i][1],tmp[i][2],tmp[i][3],tmp[i][4]} }, pp));
            }
            sc.ghostEdges = s.edges;
        }
        return sc;
    }

    if (mode == MODE_SHADOW) {
        Vec4 L{ {0.55, 0.75, 0.45, 2.3} };
        std::vector<std::array<double,5>> tmp = s.verts;
        for (auto& v : tmp) {
            if (s.dim == 4) transformVert<4>(v, axis, w, a1, a2);
            else transformVert<5>(v, axis, w, a1, a2);
        }
        auto shadowOf = [&](const std::array<double,5>& v) {
            Vec4 p{ {v[0], v[1], v[2], v[3]} };
            if (s.dim == 5) { // fold v first
                double k = 3.0 / (3.0 + 1.0 - v[4]);
                p[0] *= k; p[1] *= k; p[2] *= k; p[3] *= k;
            }
            double denom = p[3] - L[3];
            double t = (std::fabs(denom) < 1e-9) ? 1.0 : -L[3] / denom;
            if (t < 0) t = 0;
            if (t > 60) t = 60;
            Vec4 q = L + (p - L) * t;
            return Vec3{ {q[0], q[1], q[2]} };
        };
        for (auto& v : tmp) sc.verts.push_back(shadowOf(v));
        sc.edges = s.edges;
        if (s.convex) {
            HullResult h = convexHull3D(sc.verts);
            for (auto& f : h.faces)
                for (size_t i = 1; i + 1 < f.verts.size(); i++)
                    sc.tris.push_back({ f.verts[0], f.verts[i], f.verts[i+1] });
        } else {
            sc.tris = s.tris; // parametric meshes cast their own shadow
        }
        // faint view of the object itself
        ProjParams faint = pp;
        for (auto& v : tmp) {
            if (s.dim == 4) sc.ghostVerts.push_back(project(Vec4{ {v[0],v[1],v[2],v[3]} }, faint));
            else sc.ghostVerts.push_back(project(Vec5{ {v[0],v[1],v[2],v[3],v[4]} }, faint));
        }
        sc.ghostEdges = s.edges;
        sc.note = "4D light casts a 3D shadow on the w=0 hyperplane";
        return sc;
    }

    // MODE_PROJECT
    std::vector<std::array<double,5>> tmp = s.verts;
    for (auto& v : tmp) {
        if (s.dim == 4) transformVert<4>(v, axis, w, a1, a2);
        else transformVert<5>(v, axis, w, a1, a2);
    }
    sc.hasHeat = true;
    for (size_t i = 0; i < tmp.size(); i++) {
        if (s.dim == 4) {
            Vec4 v{ {tmp[i][0],tmp[i][1],tmp[i][2],tmp[i][3]} };
            sc.verts.push_back(project(v, pp));
            sc.heat.push_back(v[3]);
        } else {
            Vec5 v{ {tmp[i][0],tmp[i][1],tmp[i][2],tmp[i][3],tmp[i][4]} };
            sc.verts.push_back(project(v, pp));
            sc.heat.push_back(v[3]);
        }
    }
    sc.edges = s.edges;
    if (s.convex && s.tris.empty()) {
        // convex body: the silhouette of its projection is the hull of its points
        HullResult h = convexHull3D(sc.verts);
        for (auto& f : h.faces)
            for (size_t i = 1; i + 1 < f.verts.size(); i++)
                sc.tris.push_back({ f.verts[0], f.verts[i], f.verts[i+1] });
    } else {
        sc.tris = s.tris;
    }
    return sc;
}

// ---- headless frame rendering ---------------------------------------------

void renderScenePPM(const Scene& sc, const std::string& path, int W, int H) {
    FB fb = fbMake(W, H);
    fbClear(fb, RGB{16, 16, 24});

    // fixed camera: yaw/pitch, orthographic, auto-fit
    const double yaw = 0.62, pitch = 0.42;
    auto view = [&](const Vec3& p) {
        double x =  p[0]*std::cos(yaw) + p[2]*std::sin(yaw);
        double z = -p[0]*std::sin(yaw) + p[2]*std::cos(yaw);
        double y =  p[1]*std::cos(pitch) - z*std::sin(pitch);
        double z2 =  p[1]*std::sin(pitch) + z*std::cos(pitch);
        return Vec3{ {x, y, z2} };
    };
    std::vector<Vec3> vp(sc.verts.size());
    double mnx=1e30,mny=1e30,mxx=-1e30,mxy=-1e30;
    for (size_t i = 0; i < sc.verts.size(); i++) {
        vp[i] = view(sc.verts[i]);
        mnx=std::min(mnx,vp[i][0]); mxx=std::max(mxx,vp[i][0]);
        mny=std::min(mny,vp[i][1]); mxy=std::max(mxy,vp[i][1]);
    }
    double cx=(mnx+mxx)/2, cy=(mny+mxy)/2;
    double span = std::max(mxx-mnx, mxy-mny);
    double scale = (span > 1e-9) ? 0.78*std::min(W,H)/span : 1.0;
    auto toScreen = [&](const Vec3& v) {
        return Vec3{ { W/2.0 + (v[0]-cx)*scale, H/2.0 - (v[1]-cy)*scale, v[2] } };
    };

    Vec3 light{ {0.45, 0.65, 0.62} };
    light = light.normalized();
    // fills
    for (auto& t : sc.tris) {
        Vec3 a = toScreen(vp[t.a]), b = toScreen(vp[t.b]), c = toScreen(vp[t.c]);
        Vec3 n = cross(b - a, c - a).normalized();
        double lam = std::fabs(n.dot(light));
        unsigned char g = (unsigned char)(70 + 150*lam);
        fbTri(fb, a, b, c, RGB{ (unsigned char)(g/2), g, (unsigned char)(g*3/4) });
    }
    // ghost wireframe
    for (auto& e : sc.ghostEdges)
        fbLine(fb, toScreen(view(sc.ghostVerts[e.a])), toScreen(view(sc.ghostVerts[e.b])),
               RGB{70, 70, 90});
    // main wireframe
    for (auto& e : sc.edges)
        fbLine(fb, toScreen(vp[e.a]), toScreen(vp[e.b]), RGB{230, 230, 240});
    // point sprites
    for (auto& p : sc.points) {
        Vec3 q = toScreen(view(p));
        int x = (int)std::lround(q[0]), y = (int)std::lround(q[1]);
        for (int dx = -2; dx <= 2; dx++)
            for (int dy = -2; dy <= 2; dy++)
                if (dx*dx+dy*dy <= 5) {
                    int px = x+dx, py = y+dy;
                    if (px>=0&&py>=0&&px<W&&py<H) fb.px[(size_t)py*W+px] = RGB{255,200,80};
                }
    }
    fbWritePPM(path, fb);
}

// ---- self-tests -------------------------------------------------------------

int g_checks = 0, g_fails = 0;
#define CHECK(cond, ...) do { g_checks++; if (!(cond)) { g_fails++; \
    std::printf("FAIL %s:%d: ", __FILE__, __LINE__); std::printf(__VA_ARGS__); \
    std::printf("\n"); } } while (0)

bool near(double a, double b, double tol) { return std::fabs(a-b) <= tol; }

void selftest() {
    auto shapes = buildShapes();
    CHECK(shapes.size() == 15, "expected 15 shapes, got %zu", shapes.size());
    int n3 = 0, n4 = 0;
    for (auto& s : shapes) (s.dim == 3 ? n3 : n4)++;
    CHECK(n3 == 5, "expected 5 traditional shapes, got %d", n3);
    CHECK(n4 == 10, "expected 10 higher-dim shapes, got %d", n4);

    auto find = [&](const char* name) -> const Shape* {
        for (auto& s : shapes) if (s.name == name) return &s;
        return nullptr;
    };
    auto degOK = [](const Shape& s) {
        if (s.edges.empty()) return false;
        std::vector<int> deg(s.verts.size(), 0);
        for (auto& e : s.edges) { deg[e.a]++; deg[e.b]++; }
        int want = deg[0];
        for (int d : deg) if (d != want) return false;
        return want == 2*(int)s.edges.size()/(int)s.verts.size();
    };

    // --- polytope combinatorics + regularity
    struct { const char* n; int V, E, d; } poly[] = {
        {"Tesseract", 16, 32, 4}, {"5-cell", 5, 10, 4}, {"16-cell", 8, 24, 6},
        {"24-cell", 24, 96, 8}, {"600-cell", 120, 720, 12}, {"Penteract", 32, 80, 5},
    };
    for (auto& p : poly) {
        const Shape* s = find(p.n);
        CHECK(s != nullptr, "missing shape %s", p.n);
        if (!s) continue;
        CHECK((int)s->verts.size() == p.V, "%s: V=%zu want %d", p.n, s->verts.size(), p.V);
        CHECK((int)s->edges.size() == p.E, "%s: E=%zu want %d", p.n, s->edges.size(), p.E);
        CHECK(degOK(*s), "%s: not %d-regular", p.n, p.d);
    }

    // --- convex hull basics
    {
        std::vector<Vec3> cube;
        for (int i = 0; i < 8; i++)
            cube.push_back({{ (i&1)?1.0:-1.0, (i&2)?1.0:-1.0, (i&4)?1.0:-1.0 }});
        HullResult h = convexHull3D(cube);
        CHECK(near(h.volume, 8.0, 1e-9), "cube hull volume %f want 8", h.volume);
        CHECK(near(h.area, 24.0, 1e-9), "cube hull area %f want 24", h.area);
        CHECK(h.faces.size() >= 4, "cube hull faces %zu want >= 4", h.faces.size());
        std::vector<Vec3> inside = cube;
        inside.push_back({ {0,0,0} });
        HullResult h2 = convexHull3D(inside);
        CHECK(near(h2.volume, 8.0, 1e-9), "hull with interior point volume %f", h2.volume);
        // coplanar fallback: unit square in z=0
        std::vector<Vec3> sq = {{{0,0,0}},{{1,0,0}},{{1,1,0}},{{0,1,0}},{{0.5,0.5,0}}};
        HullResult h3 = convexHull3D(sq);
        CHECK(near(h3.area, 1.0, 1e-9), "coplanar hull area %f want 1", h3.area);
    }

    // --- slices of convex 4D polytopes
    {
        const Shape* t = find("Tesseract");
        SliceResult s0 = sliceShape(*t, 0.0);
        CHECK(s0.pts.size() == 8, "tesseract w=0: %zu pts want 8", s0.pts.size());
        CHECK(near(s0.measure, 8.0, 1e-6), "tesseract w=0 volume %f want 8", s0.measure);
        SliceResult sh = sliceShape(*t, 0.5);
        CHECK(near(sh.measure, 1.0, 1e-6), "tesseract w=0.5 volume %f want 1", sh.measure);
        SliceResult s9 = sliceShape(*t, 0.9);
        CHECK(near(s9.measure, 0.008, 1e-6), "tesseract w=0.9 volume %f want 0.008", s9.measure);
        SliceResult out = sliceShape(*t, 1.5);
        CHECK(out.empty, "tesseract w=1.5 should be empty");

        const Shape* c16 = find("16-cell");
        SliceResult o = sliceShape(*c16, 0.0);
        CHECK(near(o.measure, 4.0/3.0, 1e-6), "16-cell w=0 volume %f want 4/3", o.measure);

        const Shape* c5 = find("5-cell");
        SliceResult f = sliceShape(*c5, 0.25);
        CHECK(near(f.measure, 0.0703125, 1e-6), "5-cell w=0.25 volume %f want 0.0703125", f.measure);

        const Shape* c24 = find("24-cell");
        SliceResult z = sliceShape(*c24, 0.0);
        CHECK(!z.empty && z.measure > 0, "24-cell w=0 slice non-empty");

        const Shape* c6 = find("600-cell");
        SliceResult z6 = sliceShape(*c6, 0.1);
        CHECK(!z6.empty && z6.measure > 0, "600-cell w=0.1 slice non-empty");
        CHECK(z6.pts.size() >= 8, "600-cell slice has %zu pts", z6.pts.size());
    }

    // --- analytic slices
    {
        const Shape* g = find("Glome");
        SliceResult s = sliceShape(*g, 0.6);
        double want = 4.0/3.0*M_PI*std::pow(0.8, 3);
        CHECK(near(s.measure, want, want*0.06), "glome slice volume %f want ~%f", s.measure, want);

        const Shape* d = find("Duocylinder");
        SliceResult c = sliceShape(*d, 0.5);
        double wantV = M_PI * 2.0*std::sqrt(0.75);
        CHECK(near(c.measure, wantV, wantV*0.04), "duocylinder slice volume %f want ~%f", c.measure, wantV);

        const Shape* cl = find("Clifford torus");
        SliceResult r = sliceShape(*cl, 0.2);
        CHECK(r.pts.size() == 96, "clifford slice %zu pts want 96", r.pts.size());
        double zwant = std::sqrt(0.35*0.35 - 0.04);
        bool zok = true, rok = true;
        for (auto& p : r.pts) {
            if (!near(std::fabs(p[2]), zwant, 1e-9)) zok = false;
            if (!near(std::hypot(p[0], p[1]), 0.75, 1e-9)) rok = false;
        }
        CHECK(zok, "clifford slice z values wrong");
        CHECK(rok, "clifford slice circle radius wrong");

        const Shape* hh = find("Hyperhelix");
        SliceResult hp = sliceShape(*hh, 0.5);
        CHECK(hp.pts.size() == 8, "hyperhelix w=0.5: %zu pts want 8", hp.pts.size());
        SliceResult h1 = sliceShape(*hh, 1.0);
        CHECK(h1.pts.size() == 4, "hyperhelix w=1.0: %zu pts want 4", h1.pts.size());
        SliceResult hx = sliceShape(*hh, 1.2);
        CHECK(hx.empty, "hyperhelix w=1.2 should be empty");

        const Shape* pe = find("Penteract");
        SliceResult p5 = sliceShape(*pe, 0.5);
        CHECK(p5.pts.size() == 16, "penteract slice %zu pts want 16", p5.pts.size());
        CHECK(p5.outline.size() == 32, "penteract slice %zu edges want 32", p5.outline.size());
        bool coordOK = true;
        for (auto& p : p5.pts)
            for (int k = 0; k < 3; k++)
                if (!near(std::fabs(p[k]), 0.5, 1e-9)) coordOK = false;
        CHECK(coordOK, "penteract slice coords wrong");
    }

    // --- 3D shape slices (z axis)
    {
        const Shape* cu = find("Cube");
        SliceResult s = sliceShape(*cu, 0.0);
        CHECK(s.pts.size() == 4, "cube z=0: %zu pts want 4", s.pts.size());
        CHECK(near(s.measure, 4.0, 1e-9), "cube z=0 area %f want 4", s.measure);
        CHECK(s.outline.size() == 4, "cube z=0 outline %zu want 4", s.outline.size());

        const Shape* to = find("Torus");
        SliceResult t = sliceShape(*to, 0.0);
        CHECK(!t.tris.empty() == false, "torus slice should not be filled");
        CHECK(t.outline.size() >= 40, "torus z=0 outline %zu segments", t.outline.size());
    }

    // --- projections
    {
        ProjParams pp; pp.mode = ProjParams::PERSPECTIVE; pp.dist = 4.0;
        Vec4 far{ {1, 1, 1, 3.9} };
        Vec3 q = project(far, pp);
        CHECK(std::isfinite(q[0]) && std::isfinite(q[1]) && std::isfinite(q[2]),
              "perspective projection not finite");
        ProjParams po; po.mode = ProjParams::ORTHO;
        Vec4 p2{ {0.3, 0.4, 0.5, 999.0} };
        Vec3 o = project(p2, po);
        CHECK(near(o[0],0.3,1e-12) && near(o[1],0.4,1e-12) && near(o[2],0.5,1e-12),
              "ortho should drop w");
        ProjParams ps; ps.mode = ProjParams::STEREO;
        Vec4 pole{ {0, 0, 0, 1} };
        Vec3 sp = project(pole, ps);
        CHECK(std::isfinite(sp[0]) && std::isfinite(sp[1]) && std::isfinite(sp[2]),
              "stereographic singularity not clamped");
        // perspective scaling: (1,0,0,1) at dist 4 -> x*4/3
        Vec4 p3{ {1, 0, 0, 1} };
        Vec3 r3 = project(p3, pp);
        CHECK(near(r3[0], 4.0/3.0, 1e-12), "perspective scale %f want 4/3", r3[0]);
    }

    // --- slice measure series (chart data)
    {
        const Shape* t = find("Tesseract");
        CHECK(near(sliceMeasure(*t, 0.25), 8.0*std::pow(0.75,3), 1e-6),
              "tesseract chart s=0.25");
        CHECK(near(sliceMeasure(*t, -0.25), 8.0*std::pow(0.75,3), 1e-6),
              "tesseract chart s=-0.25");
    }

    // --- software rasterizer
    {
        FB fb = fbMake(64, 64);
        fbClear(fb, RGB{0,0,0});
        fbTri(fb, Vec3{{10,10,0}}, Vec3{{50,10,0}}, Vec3{{30,50,0}}, RGB{255,0,0});
        int lit = 0;
        for (auto& p : fb.px) if (p.r > 100) lit++;
        CHECK(lit > 300, "raster triangle lit %d px", lit);
        bool ok = fbWritePPM("/tmp/hyperdim_selftest.ppm", fb);
        CHECK(ok, "PPM write failed");
        FILE* f = fopen("/tmp/hyperdim_selftest.ppm", "rb");
        char hdr[16] = {0};
        if (f) { char* r = fgets(hdr, 15, f); (void)r; fclose(f); }
        CHECK(std::strncmp(hdr, "P6", 2) == 0, "PPM magic wrong: %s", hdr);
    }

    // --- scene builder smoke (all modes, all shapes)
    {
        ProjParams pp;
        for (auto& s : shapes) {
            for (int m = 0; m < 3; m++) {
                Scene sc = buildScene(s, 0.3, pp, (RenderMode)m, 0.4, 0.2, true);
                CHECK(!sc.verts.empty() || m == MODE_SLICE,
                      "%s mode %d produced no verts", s.name.c_str(), m);
                for (auto& v : sc.verts)
                    CHECK(std::isfinite(v[0]) && std::isfinite(v[1]) && std::isfinite(v[2]),
                          "%s mode %d non-finite vertex", s.name.c_str(), m);
            }
        }
    }

    std::printf("selftest: %d checks, %d failures\n", g_checks, g_fails);
    std::exit(g_fails ? 1 : 0);
}

} // namespace

// --- exported for gui.cpp (Scene layout is identical in both TUs) ---
Scene buildSceneForGUI(const Shape& s, double w, const ProjParams& pp, RenderMode mode,
                       double a1, double a2, bool ghost) {
    return buildScene(s, w, pp, mode, a1, a2, ghost);
}

void renderScenePPMExport(const Scene& sc, const std::string& path, int W, int H) {
    renderScenePPM(sc, path, W, H);
}

int main(int argc, char** argv) {
    std::string renderPath;
    int shapeIdx = 5;
    double sliceVal = 0.0;
    RenderMode mode = MODE_PROJECT;
    int W = 1280, H = 720;
    bool selftestMode = false;

    for (int i = 1; i < argc; i++) {
        std::string a = argv[i];
        auto next = [&]() -> const char* { return (i+1 < argc) ? argv[++i] : ""; };
        if (a == "--selftest") selftestMode = true;
        else if (a == "--render") renderPath = next();
        else if (a == "--shape") shapeIdx = std::atoi(next());
        else if (a == "--slice") sliceVal = std::atof(next());
        else if (a == "--mode") {
            std::string m = next();
            mode = (m == "slice") ? MODE_SLICE : (m == "shadow") ? MODE_SHADOW : MODE_PROJECT;
        }
        else if (a == "--size") { W = std::atoi(next()); H = std::atoi(next()); }
        else if (a == "--help" || a == "-h") {
            std::printf(
              "hyperdim — higher-dimensional objects through 3D space\n"
              "  (no args)            interactive GUI\n"
              "  --selftest           run geometry/render assertions\n"
              "  --render OUT.ppm     headless frame (no window needed)\n"
              "     --shape N         0-4 traditional, 5-14 higher-dim (default 5)\n"
              "     --slice W         extra-dimension position (default 0)\n"
              "     --mode project|slice|shadow\n"
              "     --size W H        frame size (default 1280x720)\n");
            return 0;
        }
        else { std::printf("unknown arg: %s\n", a.c_str()); return 2; }
    }

    if (selftestMode) selftest();

    if (!renderPath.empty()) {
        auto shapes = buildShapes();
        if (shapeIdx < 0 || shapeIdx >= (int)shapes.size()) {
            std::printf("shape index out of range\n"); return 2;
        }
        const Shape& s = shapes[shapeIdx];
        ProjParams pp;
        Scene sc = buildScene(s, sliceVal, pp, mode, 0.4, 0.2, false);
        renderScenePPM(sc, renderPath, W, H);
        std::printf("wrote %s (%s, w=%.2f, %zu verts)\n", renderPath.c_str(),
                    s.name.c_str(), sliceVal, sc.verts.size());
        return 0;
    }

    runGUI(argc, argv);
    return 0;
}
