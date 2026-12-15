// Shape generators: 5 traditional 3D shapes + 10 higher-dimensional polytopes.
#pragma once
#include <array>
#include <vector>
#include <string>
#include <cmath>
#include <utility>

using Pt = std::array<float, 8>;   // max dimension supported: 8

struct Shape {
    std::string name;
    int dim = 3;
    std::vector<Pt> v;
    std::vector<std::pair<int, int>> e;
};

// Edges = all vertex pairs at the minimum pairwise distance (works for
// hypercubes, simplices, orthoplex, 24-cell; parametric shapes build edges manually).
inline Shape byMinDist(const std::string& name, int dim, std::vector<Pt> v) {
    Shape s{name, dim, std::move(v), {}};
    auto d2 = [&](size_t i, size_t j) {
        float d = 0;
        for (int k = 0; k < dim; ++k) { float t = s.v[i][k] - s.v[j][k]; d += t * t; }
        return d;
    };
    float best = 1e30f;
    for (size_t i = 0; i < s.v.size(); ++i)
        for (size_t j = i + 1; j < s.v.size(); ++j) best = std::min(best, d2(i, j));
    for (size_t i = 0; i < s.v.size(); ++i)
        for (size_t j = i + 1; j < s.v.size(); ++j)
            if (d2(i, j) < best + 1e-4f) s.e.push_back({(int)i, (int)j});
    return s;
}

inline Shape hypercube(int dim, const std::string& name) {
    std::vector<Pt> v;
    for (int m = 0; m < (1 << dim); ++m) {
        Pt p{};
        for (int k = 0; k < dim; ++k) p[k] = (m >> k) & 1 ? 1.f : -1.f;
        v.push_back(p);
    }
    return byMinDist(name, dim, std::move(v));
}

// n-simplex: n+1 vertices in n dims, centered at origin.
inline Shape simplex(int dim, const std::string& name) {
    std::vector<Pt> v(dim + 1);
    for (int i = 0; i <= dim; ++i) { Pt p{}; p[i] = 1.f; v[i] = p; }
    float c = 1.f / (dim + 1);
    for (auto& p : v) for (int k = 0; k <= dim; ++k) p[k] -= c;
    return byMinDist(name, dim, std::move(v));
}

// Cross-polytope: +/- unit axes.
inline Shape orthoplex(int dim, const std::string& name) {
    std::vector<Pt> v;
    for (int k = 0; k < dim; ++k)
        for (int s = -1; s <= 1; s += 2) { Pt p{}; p[k] = (float)s; v.push_back(p); }
    return byMinDist(name, dim, std::move(v));
}

// 24-cell: all permutations of (+-1, +-1, 0, 0).
inline Shape cell24() {
    std::vector<Pt> v;
    for (int a = 0; a < 4; ++a)
        for (int b = a + 1; b < 4; ++b)
            for (int sa = -1; sa <= 1; sa += 2)
                for (int sb = -1; sb <= 1; sb += 2) {
                    Pt p{}; p[a] = (float)sa; p[b] = (float)sb; v.push_back(p);
                }
    return byMinDist("24-cell", 4, std::move(v));
}

inline Shape gridShape(const std::string& name, int nu, int nv,
                       std::vector<Pt> v) {
    Shape s{name, 3, std::move(v), {}};
    int n = (int)s.v.size();
    for (int i = 0; i < nv; ++i)          // rings (latitude / around major axis)
        for (int j = 0; j < nu; ++j)
            s.e.push_back({i * nu + j, i * nu + (j + 1) % nu});
    for (int i = 0; i < nv - 1; ++i)      // meridians
        for (int j = 0; j < nu; ++j)
            s.e.push_back({i * nu + j, (i + 1) * nu + j});
    (void)n;
    return s;
}

inline Shape makeSphere() {
    const int nu = 20, nv = 12, R = 1.f;
    std::vector<Pt> v;
    for (int i = 0; i < nv; ++i) {
        float phi = -static_cast<float>(M_PI) / 2 + static_cast<float>(M_PI) * (i + 0.5f) / nv;
        for (int j = 0; j < nu; ++j) {
            float th = 2 * static_cast<float>(M_PI) * j / nu;
            Pt p{};
            p[0] = R * std::cos(phi) * std::cos(th);
            p[1] = R * std::cos(phi) * std::sin(th);
            p[2] = R * std::sin(phi);
            v.push_back(p);
        }
    }
    return gridShape("Sphere", nu, nv, std::move(v));
}

inline Shape makeCylinder() {
    const int nu = 18;
    std::vector<Pt> v;
    for (float z : {-0.85f, 0.f, 0.85f})
        for (int j = 0; j < nu; ++j) {
            float th = 2 * static_cast<float>(M_PI) * j / nu;
            Pt p{}; p[0] = 0.7f * std::cos(th); p[1] = 0.7f * std::sin(th); p[2] = z;
            v.push_back(p);
        }
    Shape s{"Cylinder", 3, std::move(v), {}};
    int nu_ = nu;
    for (int i = 0; i < 2; ++i)
        for (int j = 0; j < nu_; ++j) {
            s.e.push_back({i * nu_ + j, i * nu_ + (j + 1) % nu_});          // rings
            s.e.push_back({i * nu_ + j, (i + 1) * nu_ + j});                // sides
        }
    return s;
}

inline Shape makeTorus() {
    const int nu = 24, nv = 12, R = 0.72f, r = 0.28f;
    std::vector<Pt> v;
    for (int i = 0; i < nv; ++i) {
        float th = 2 * static_cast<float>(M_PI) * i / nv;
        for (int j = 0; j < nu; ++j) {
            float ph = 2 * static_cast<float>(M_PI) * j / nu;
            Pt p{};
            float rr = R + r * std::cos(ph);
            p[0] = rr * std::cos(th);
            p[1] = rr * std::sin(th);
            p[2] = r * std::sin(ph);
            v.push_back(p);
        }
    }
    return gridShape("Torus", nu, nv, std::move(v));
}

inline std::vector<Shape> allShapes() {
    std::vector<Shape> s;
    // 5 traditional 3D shapes
    s.push_back(makeSphere());
    s.push_back(hypercube(3, "Cube"));
    s.push_back(simplex(3, "Tetrahedron"));
    s.push_back(makeCylinder());
    s.push_back(makeTorus());
    // 10 higher-dimensional shapes
    s.push_back(hypercube(4, "Tesseract"));
    s.push_back(simplex(4, "5-cell"));
    s.push_back(orthoplex(4, "16-cell"));
    s.push_back(cell24());
    s.push_back(hypercube(5, "Penteract"));
    s.push_back(simplex(5, "5-simplex"));
    s.push_back(orthoplex(5, "5-orthoplex"));
    s.push_back(hypercube(6, "Hexeract"));
    s.push_back(simplex(6, "6-simplex"));
    s.push_back(hypercube(7, "7-cube"));
    return s;
}