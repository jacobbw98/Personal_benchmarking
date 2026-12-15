// shapes.h -- procedural generators for 15 wireframe shapes
// (5 ordinary 3D solids, 10 higher-dimensional polytopes).
#pragma once
#include <string>
#include <vector>
#include <cmath>
#include <utility>

struct Shape {
    std::string name;
    std::string desc;
    int dim = 0;                           // 3 = ordinary, 4/5 = higher-dimensional
    std::vector<std::vector<double>> v;    // vertices, each row has `dim` coords
    std::vector<std::pair<int,int>> e;     // edges as vertex-index pairs
};

namespace gen {

// Scale vertices so the smallest pairwise distance is exactly 1.
inline void unitEdges(std::vector<std::vector<double>>& v) {
    double minD = 1e300;
    size_t n = v.size();
    for (size_t i = 0; i < n; ++i)
        for (size_t j = i + 1; j < n; ++j) {
            double acc = 0;
            for (size_t k = 0; k < v[i].size(); ++k) {
                double t = v[i][k] - v[j][k];
                acc += t * t;
            }
            minD = std::min(minD, std::sqrt(acc));
        }
    if (minD > 1e-9 && minD < 1e299)
        for (auto& p : v)
            for (double& c : p) c /= minD;
}

// Build a Shape: edges = all pairs at the minimum pairwise distance (exact for
// every shape below -- their nearest-neighbour graphs are the edge graphs),
// then uniform scale so circumradius ~1.15.
inline Shape finish(std::string name, std::string desc, std::vector<std::vector<double>> v) {
    Shape s;
    s.name = std::move(name);
    s.desc = std::move(desc);
    s.dim = v.empty() ? 0 : int(v[0].size());
    unitEdges(v);
    size_t n = v.size();
    std::vector<double> d2(n * n, 0.0);
    double minD2 = 1e300;
    for (size_t i = 0; i < n; ++i)
        for (size_t j = i + 1; j < n; ++j) {
            double acc = 0;
            for (int k = 0; k < s.dim; ++k) { double t = v[i][k] - v[j][k]; acc += t * t; }
            d2[i * n + j] = acc;
            if (acc < minD2) minD2 = acc;
        }
    double eps = minD2 * 1e-4;
    for (size_t i = 0; i < n; ++i)
        for (size_t j = i + 1; j < n; ++j)
            if (d2[i * n + j] <= minD2 + eps) s.e.emplace_back(int(i), int(j));
    double maxR = 1e-9;
    for (auto& p : v) {
        double r = 0;
        for (double c : p) r += c * c;
        maxR = std::max(maxR, std::sqrt(r));
    }
    double sc = 1.15 / maxR;
    for (auto& p : v) for (double& c : p) c *= sc;
    s.v = std::move(v);
    return s;
}

inline std::vector<std::vector<double>> cube(int n) {
    std::vector<std::vector<double>> v;
    for (int m = 0; m < (1 << n); ++m) {
        std::vector<double> p(n);
        for (int k = 0; k < n; ++k) p[k] = (m >> k & 1) ? 1.0 : -1.0;
        v.push_back(std::move(p));
    }
    return v;
}

inline std::vector<std::vector<double>> simplex(int n) {  // n-dim, n+1 vertices
    // Regular n-simplex: n+1 equidistant vertices in the sum=0 hyperplane of
    // R^(n+1), mapped isometrically to R^n with a Helmert orthonormal basis.
    std::vector<std::vector<double>> u(n + 1, std::vector<double>(n + 1, -1.0 / (n + 1)));
    for (int i = 0; i <= n; ++i) u[i][i] = n / double(n + 1);
    std::vector<std::vector<double>> v(n + 1, std::vector<double>(n, 0.0));
    for (int k = 1; k <= n; ++k) {
        double norm = std::sqrt(k * (k + 1.0));
        for (int i = 0; i <= n; ++i) {
            double dot = 0;
            for (int j = 0; j < k; ++j) dot += u[i][j];
            dot -= k * u[i][k];
            v[i][k - 1] = dot / norm;
        }
    }
    return v;
}

inline std::vector<std::vector<double>> xcube(int n) {  // cross-polytope
    std::vector<std::vector<double>> v;
    for (int k = 0; k < n; ++k) {
        std::vector<double> a(n, 0.0), b(n, 0.0);
        a[k] = 1.0; b[k] = -1.0;
        v.push_back(a); v.push_back(b);
    }
    return v;
}

inline std::vector<std::vector<double>> cell24() {  // permutations of (+-1,+-1,0,0)
    std::vector<std::vector<double>> v;
    for (int a = 0; a < 4; ++a)
        for (int b = a + 1; b < 4; ++b)
            for (int sa = 1; sa >= -1; sa -= 2)
                for (int sb = 1; sb >= -1; sb -= 2) {
                    std::vector<double> p(4, 0.0);
                    p[a] = sa; p[b] = sb;
                    v.push_back(std::move(p));
                }
    return v;
}

inline std::vector<std::vector<double>> duoprism(const std::vector<std::vector<double>>& A,
                                                 const std::vector<std::vector<double>>& B) {
    auto a = A, b = B;
    unitEdges(a); unitEdges(b);
    std::vector<std::vector<double>> v;
    for (auto& p : a)
        for (auto& q : b) {
            std::vector<double> r = p;
            r.insert(r.end(), q.begin(), q.end());
            v.push_back(std::move(r));
        }
    return v;
}

inline std::vector<std::vector<double>> dodeca() {
    double f = (1 + std::sqrt(5.0)) / 2, ip = 1.0 / f;
    return {
        { 1, 1, 1}, { 1, 1,-1}, { 1,-1, 1}, { 1,-1,-1},
        {-1, 1, 1}, {-1, 1,-1}, {-1,-1, 1}, {-1,-1,-1},
        { 0, ip, f}, { 0, ip,-f}, { 0,-ip, f}, { 0,-ip,-f},
        { ip, f, 0}, { ip,-f, 0}, {-ip, f, 0}, {-ip,-f, 0},
        { f, 0, ip}, { f, 0,-ip}, {-f, 0, ip}, {-f, 0,-ip},
    };
}

inline std::vector<std::vector<double>> icosa() {
    double f = (1 + std::sqrt(5.0)) / 2;
    return {
        {0, 1, f}, {0, 1,-f}, {0,-1, f}, {0,-1,-f},
        {1, f, 0}, {1,-f, 0}, {-1, f, 0}, {-1,-f, 0},
        {f, 0, 1}, {f, 0,-1}, {-f, 0, 1}, {-f, 0,-1},
    };
}

inline std::vector<Shape> all() {
    std::vector<Shape> out;
    // ---- 5 traditional 3D shapes ----
    out.push_back(finish("Cube", "6 square faces, 12 edges.", cube(3)));
    out.push_back(finish("Tetrahedron", "Simplest Platonic solid: 4 triangles.",
                         std::vector<std::vector<double>>{{1,1,1},{1,-1,-1},{-1,1,-1},{-1,-1,1}}));
    out.push_back(finish("Octahedron", "Cube's dual: 8 triangles.", xcube(3)));
    out.push_back(finish("Dodecahedron", "12 pentagons; golden-ratio vertices.", dodeca()));
    out.push_back(finish("Icosahedron", "20 triangles; dodecahedron's dual.", icosa()));
    // ---- 10 higher-dimensional shapes ----
    out.push_back(finish("Tesseract", "4D hypercube. Sweep the slider to watch its 3D slices.", cube(4)));
    out.push_back(finish("16-Cell", "4D cross-polytope: 16 tetrahedral cells.", xcube(4)));
    out.push_back(finish("5-Cell", "4D simplex, analogue of the tetrahedron.", simplex(4)));
    out.push_back(finish("24-Cell", "Self-dual 4D polytope: 24 octahedral cells.", cell24()));
    out.push_back(finish("Penteract", "5D hypercube: 32 vertices, 10 cubic cells.", cube(5)));
    out.push_back(finish("10-Cell", "5D cross-polytope: 10 pentachora.", xcube(5)));
    out.push_back(finish("6-Cell", "5D simplex with 6 vertices.", simplex(5)));
    out.push_back(finish("Cube x Square", "5D duoprism: a cube swept around a square.",
                         duoprism(cube(3), cube(2))));
    out.push_back(finish("Tetra x Segment", "4D duoprism: a tetrahedron swept along a segment.",
                         duoprism(simplex(3), std::vector<std::vector<double>>{{-0.5},{0.5}})));
    out.push_back(finish("Tesseract x Segment", "5D prism over the hypercube: 32 vertices.",
                         duoprism(cube(4), std::vector<std::vector<double>>{{-0.5},{0.5}})));
    return out;
}

} // namespace gen