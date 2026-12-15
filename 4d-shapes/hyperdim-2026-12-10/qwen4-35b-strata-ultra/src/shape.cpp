// shape.cpp — constructs the 15 demo shapes.
//
// Polyhedra/polytopes are given by their vertex coordinates; edges are derived
// automatically as "all vertex pairs at the minimum pairwise distance", which is
// exact for the vertex-transitive uniform polytopes used here. Curved objects
// (spheres, tori) are built as parametric meshes with structural grid edges.
#include "shape.h"
#include <cmath>
#include <cstdio>
#include <set>

namespace {

const double PI = 3.14159265358979323846;

V v3(double x, double y, double z) { V v; v[0]=x; v[1]=y; v[2]=z; return v; }
V v4(double x, double y, double z, double w) { V v=v3(x,y,z); v[3]=w; return v; }
V v5(double x, double y, double z, double w, double u) { V v=v4(x,y,z,w); v[4]=u; return v; }

// Every pair of vertices at the minimum pairwise distance becomes an edge.
std::vector<std::pair<int,int>> edgesMinDist(const std::vector<V>& verts) {
    int n = (int)verts.size();
    std::vector<std::pair<int,int>> e;
    if (n < 2) return e;
    double minD2 = 1e300;
    std::vector<double> d2((size_t)n*n, 0.0);
    for (int i=0;i<n;++i) for (int j=i+1;j<n;++j) {
        double d = len2(verts[i]-verts[j]);
        d2[(size_t)i*n+j] = d;
        if (d < minD2) minD2 = d;
    }
    double tol = 1e-6 * std::max(1.0, minD2);
    for (int i=0;i<n;++i) for (int j=i+1;j<n;++j)
        if (d2[(size_t)i*n+j] <= minD2 + tol) e.push_back({i,j});
    return e;
}

// ---- parametric meshes ----------------------------------------------------

// UV sphere with explicit poles. Returns vertices + grid edges.
void meshSphere(double R, int nu, int nv, std::vector<V>& outV,
                std::vector<std::pair<int,int>>& outE) {
    // vertex 0 = north pole, then (nu-1) rings of nv, then south pole.
    outV.push_back(v3(0,0,R));
    auto ringIdx = [&](int i, int j){ return 1 + (i-1)*nv + j; }; // i in 1..nu-1
    for (int i=1;i<nu;++i) {
        double phi = PI * i / nu;             // 0..pi from +z
        for (int j=0;j<nv;++j) {
            double th = 2*PI * j / nv;
            outV.push_back(v3(R*std::sin(phi)*std::cos(th),
                              R*std::sin(phi)*std::sin(th),
                              R*std::cos(phi)));
        }
    }
    int south = (int)outV.size();
    outV.push_back(v3(0,0,-R));
    // north pole -> first ring
    for (int j=0;j<nv;++j) outE.push_back({0, ringIdx(1,j)});
    // meridians between rings
    for (int i=1;i<nu-1;++i) for (int j=0;j<nv;++j)
        outE.push_back({ringIdx(i,j), ringIdx(i+1,j)});
    // parallels within each ring
    for (int i=1;i<nu-1;++i) for (int j=0;j<nv;++j)
        outE.push_back({ringIdx(i,j), ringIdx(i,(j+1)%nv)});
    // last ring -> south pole
    for (int j=0;j<nv;++j) outE.push_back({ringIdx(nu-1,j), south});
}

// 3-D torus (grid, wrapping in both directions).
void meshTorus(double R, double r, int mu, int mv, std::vector<V>& outV,
               std::vector<std::pair<int,int>>& outE) {
    for (int i=0;i<mu;++i) {
        double u = 2*PI*i/mu;
        for (int j=0;j<mv;++j) {
            double vv = 2*PI*j/mv;
            outV.push_back(v3((R + r*std::cos(vv))*std::cos(u),
                              (R + r*std::cos(vv))*std::sin(u),
                              r*std::sin(vv)));
        }
    }
    auto idx = [&](int i,int j){ return (i%mu)*mv + (j%mv); };
    for (int i=0;i<mu;++i) for (int j=0;j<mv;++j) {
        outE.push_back({idx(i,j), idx(i+1,j)});
        outE.push_back({idx(i,j), idx(i,j+1)});
    }
}

// 3-sphere (glome) via geonic coordinates; grid edges, accepts pole degeneracy.
void meshGlome(double R, int nu, int nt, int np, std::vector<V>& outV,
               std::vector<std::pair<int,int>>& outE) {
    for (int i=0;i<=nu;++i) {
        double chi = PI * i / nu;             // 0..pi
        for (int j=0;j<=nt;++j) {
            double th = PI * j / nt;          // 0..pi
            for (int k=0;k<np;++k) {
                double ph = 2*PI * k / np;    // 0..2pi
                outV.push_back(v4(R*std::cos(chi),
                                  R*std::sin(chi)*std::cos(th),
                                  R*std::sin(chi)*std::sin(th)*std::cos(ph),
                                  R*std::sin(chi)*std::sin(th)*std::sin(ph)));
            }
        }
    }
    auto idx = [&](int i,int j,int k){
        return (i*(nt+1) + j)*np + (k%np);
    };
    for (int i=0;i<=nu;++i) for (int j=0;j<=nt;++j) for (int k=0;k<np;++k) {
        if (i<nu) outE.push_back({idx(i,j,k), idx(i+1,j,k)});   // chi
        if (j<nt) outE.push_back({idx(i,j,k), idx(i,j+1,k)});   // theta
        outE.push_back({idx(i,j,k), idx(i,j,k+1)});             // phi (wrap)
    }
}

// 4-torus (duotorus): product of two circles in R^4.
void meshTorus4(double a, double b, int nu, int nv, std::vector<V>& outV,
                std::vector<std::pair<int,int>>& outE) {
    for (int i=0;i<nu;++i) {
        double u = 2*PI*i/nu;
        for (int j=0;j<nv;++j) {
            double vv = 2*PI*j/nv;
            outV.push_back(v4(a*std::cos(u), a*std::sin(u),
                              b*std::cos(vv), b*std::sin(vv)));
        }
    }
    auto idx = [&](int i,int j){ return (i%nu)*nv + (j%nv); };
    for (int i=0;i<nu;++i) for (int j=0;j<nv;++j) {
        outE.push_back({idx(i,j), idx(i+1,j)});
        outE.push_back({idx(i,j), idx(i,j+1)});
    }
}

// Helpers to build vertex lists for sign/pattern polytopes.
std::vector<V> allSigns(int dim) {
    std::vector<V> out;
    int total = 1 << dim;
    for (int m=0;m<total;++m) {
        V v;
        for (int i=0;i<dim;++i) v[i] = (m>>i & 1) ? 1.0 : -1.0;
        out.push_back(v);
    }
    return out;
}

} // namespace

std::vector<Shape> buildShapes() {
    std::vector<Shape> S;
    Shape sh;

    auto poly = [&](const char* name, const char* note, int dim, bool convex,
                    std::vector<V> verts) {
        Shape s; s.name=name; s.note=note; s.dim=dim; s.convex=convex;
        s.verts=std::move(verts); s.edges=edgesMinDist(s.verts);
        S.push_back(std::move(s));
    };

    // ===================== 5 traditional 3-D shapes =========================
    { // 1. Cube
        poly("Cube (hexahedron)", "6 squares - the everyday 3-D box.", 3, true, allSigns(3));
    }
    { // 2. UV sphere
        Shape s; s.name="Sphere"; s.note="Smooth 3-D surface (lat/long mesh).";
        s.dim=3; s.convex=true;
        meshSphere(1.2, 12, 16, s.verts, s.edges);
        S.push_back(std::move(s));
    }
    { // 3. Tetrahedron
        poly("Tetrahedron", "4 triangles - the simplest polyhedron.", 3, true,
             {v3(1,1,1), v3(1,-1,-1), v3(-1,1,-1), v3(-1,-1,1)});
    }
    { // 4. Octahedron
        poly("Octahedron", "8 triangles - two square pyramids base-to-base.", 3, true,
             {v3(1,0,0),v3(-1,0,0),v3(0,1,0),v3(0,-1,0),v3(0,0,1),v3(0,0,-1)});
    }
    { // 5. Torus
        Shape s; s.name="Torus"; s.note="Donut surface - non-convex, curved.";
        s.dim=3; s.convex=false;
        meshTorus(1.1, 0.45, 24, 12, s.verts, s.edges);
        S.push_back(std::move(s));
    }

    // ===================== 10 higher-dimensional shapes =====================
    { // 6. Tesseract (4-cube)
        poly("Tesseract (4-cube)", "16 cells; the 4-D hypercube. Slice it to watch a cube morph.", 4, true, allSigns(4));
    }
    { // 7. Glome (3-sphere)
        Shape s; s.name="Glome (3-sphere)", s.note="The 4-D sphere; its 3-D slice is a sphere that grows then shrinks.",
              s.dim=4; s.convex=true;
        meshGlome(1.0, 6, 8, 10, s.verts, s.edges);
        S.push_back(std::move(s));
    }
    { // 8. 5-cell (pentachoron / 4-simplex)
        poly("5-cell (pentachoron)", "5 tetrahedra - the 4-D simplex, like a tetrahedron in 4-D.", 4, true,
             {v4(-1.000000000,-0.577350269,-0.408248290,-0.316227766),
              v4( 1.000000000,-0.577350269,-0.408248290,-0.316227766),
              v4( 0.000000000, 1.154700538,-0.408248290,-0.316227766),
              v4( 0.000000000, 0.000000000, 1.224744871,-0.316227766),
              v4( 0.000000000, 0.000000000, 0.000000000, 1.264911064)});
    }
    { // 9. 16-cell (4-orthoplex)
        poly("16-cell (orthoplex)", "16 tetrahedra - the dual of the tesseract.", 4, true,
             {v4(1,0,0,0),v4(-1,0,0,0),v4(0,1,0,0),v4(0,-1,0,0),
              v4(0,0,1,0),v4(0,0,-1,0),v4(0,0,0,1),v4(0,0,0,-1)});
    }
    { // 10. 24-cell
        std::vector<V> v24;
        int coords[4];
        for (int a=0;a<4;++a) for (int b=a+1;b<4;++b)
            for (int sa : {1,-1}) for (int sb : {1,-1}) {
                V v; coords[0]=coords[1]=coords[2]=coords[3]=0;
                coords[a]=sa; coords[b]=sb;
                v[0]=coords[0]; v[1]=coords[1]; v[2]=coords[2]; v[3]=coords[3];
                v24.push_back(v);
            }
        poly("24-cell", "24 octahedra - self-dual, unique to 4-D, icosahedral symmetry.", 4, true, v24);
    }
    { // 11. 4-torus (duotorus)
        Shape s; s.name="4-torus (duotorus)"; s.note="Two circles wound into a 4-D surface; non-convex.",
              s.dim=4; s.convex=false;
        meshTorus4(1.0, 0.5, 20, 20, s.verts, s.edges);
        S.push_back(std::move(s));
    }
    { // 12. Penteract (5-cube)
        poly("Penteract (5-cube)", "32 cells - the 5-D hypercube.", 5, true, allSigns(5));
    }
    { // 13. 5-simplex (hexateron)
        poly("5-simplex (hexateron)", "6 pentachora - the 5-D simplex.", 5, true,
             {v5(-1.000000000,-0.577350269,-0.408248290,-0.316227766,-0.258198890),
              v5( 1.000000000,-0.577350269,-0.408248290,-0.316227766,-0.258198890),
              v5( 0.000000000, 1.154700538,-0.408248290,-0.316227766,-0.258198890),
              v5( 0.000000000, 0.000000000, 1.224744871,-0.316227766,-0.258198890),
              v5( 0.000000000, 0.000000000, 0.000000000, 1.264911064,-0.258198890),
              v5( 0.000000000, 0.000000000, 0.000000000, 0.000000000, 1.290994449)});
    }
    { // 14. 5-demicube (demipenteract): penteract vertices with an even # of -1.
        std::vector<V> vd;
        for (V v : allSigns(5)) {
            int neg=0; for (int i=0;i<5;++i) if (v[i]<0) ++neg;
            if (neg%2==0) vd.push_back(v);
        }
        poly("5-demicube", "16 cells - alternate vertices of the penteract removed.", 5, true, vd);
    }
    { // 15. 5-orthoplex (10-cell), dual of the penteract.
        poly("5-orthoplex (10-cell)", "10 penteracts - the dual of the 5-cube.", 5, true,
             {v5(1,0,0,0,0),v5(-1,0,0,0,0),v5(0,1,0,0,0),v5(0,-1,0,0,0),
              v5(0,0,1,0,0),v5(0,0,-1,0,0),v5(0,0,0,1,0),v5(0,0,0,-1,0),
              v5(0,0,0,0,1),v5(0,0,0,0,-1)});
    }

    return S;
}

// ---------------------------------------------------------------------------
std::string selfTestShapes() {
    auto S = buildShapes();
    if (S.size() != 15) return "expected 15 shapes, got " + std::to_string(S.size());

    struct { const char* name; int dim; int nverts; int nedges; } expect[] = {
        {"Cube (hexahedron)",        3,  8, 12},
        {"Tetrahedron",              3,  4,  6},
        {"Octahedron",               3,  6, 12},
        {"Tesseract (4-cube)",       4, 16, 32},
        {"5-cell (pentachoron)",     4,  5, 10},
        {"16-cell (orthoplex)",      4,  8, 24},
        {"24-cell",                  4, 24, 96},
        {"Penteract (5-cube)",       5, 32, 80},
        {"5-simplex (hexateron)",    5,  6, 15},
        {"5-demicube",               5, 16, 80},
        {"5-orthoplex (10-cell)",    5, 10, 40},
    };
    for (auto& e : expect) {
        int found = -1;
        for (auto& s : S) if (s.name == e.name) { found = (int)s.edges.size();
            if ((int)s.verts.size() != e.nverts)
                return std::string(e.name)+": verts "+std::to_string(s.verts.size())+" != "+std::to_string(e.nverts);
            if (s.dim != e.dim)
                return std::string(e.name)+": dim "+std::to_string(s.dim)+" != "+std::to_string(e.dim);
            break;
        }
        if (found < 0) return std::string("missing shape: ")+e.name;
        if (found != e.nedges)
            return std::string(e.name)+": edges "+std::to_string(found)+" != "+std::to_string(e.nedges);
    }
    // every edge must reference valid vertices
    for (auto& s : S)
        for (auto& ed : s.edges)
            if (ed.first<0||ed.first>=(int)s.verts.size()||ed.second<0||ed.second>=(int)s.verts.size())
                return s.name+": edge out of range";
    // mesh shapes must be non-empty
    for (auto& s : S) if (s.verts.empty()||s.edges.empty()) return s.name+": empty";
    return "";
}