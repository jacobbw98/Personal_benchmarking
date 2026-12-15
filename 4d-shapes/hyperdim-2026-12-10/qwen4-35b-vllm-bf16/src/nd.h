// nd.h — dimension-agnostic math for the hyperdimensional demo.
// Pure C++20, no dependencies. Everything the GUI shows is computed here,
// which is what makes the whole app headlessly testable.
#pragma once
#include <array>
#include <cmath>
#include <vector>
#include <utility>
#include <algorithm>

template <int D>
struct Vec {
    std::array<double, D> a{};
    double& operator[](int i) { return a[i]; }
    double  operator[](int i) const { return a[i]; }
    Vec operator+(const Vec& o) const { Vec r; for (int i=0;i<D;i++) r.a[i]=a[i]+o.a[i]; return r; }
    Vec operator-(const Vec& o) const { Vec r; for (int i=0;i<D;i++) r.a[i]=a[i]-o.a[i]; return r; }
    Vec operator*(double s)    const { Vec r; for (int i=0;i<D;i++) r.a[i]=a[i]*s;    return r; }
    double dot(const Vec& o)   const { double s=0; for (int i=0;i<D;i++) s+=a[i]*o.a[i]; return s; }
    double len()               const { return std::sqrt(dot(*this)); }
    Vec normalized()           const { double l=len(); return l>1e-12 ? (*this)*(1.0/l) : Vec{}; }
};

using Vec2 = Vec<2>;
using Vec3 = Vec<3>;
using Vec4 = Vec<4>;
using Vec5 = Vec<5>;

inline Vec3 cross(const Vec3& a, const Vec3& b) {
    return { { a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0] } };
}

// Givens rotation in the (i,j) plane.
inline void rot_plane(Vec4& v, int i, int j, double ang) {
    double c = std::cos(ang), s = std::sin(ang);
    double x = v[i], y = v[j];
    v[i] = c*x - s*y;
    v[j] = s*x + c*y;
}
inline void rot_plane(Vec5& v, int i, int j, double ang) {
    double c = std::cos(ang), s = std::sin(ang);
    double x = v[i], y = v[j];
    v[i] = c*x - s*y;
    v[j] = s*x + c*y;
}

// ---- projections D -> 3 ----------------------------------------------------
// All take a point in D dims plus per-mode parameters and return Vec3.
// Extra axes beyond the first dropped one are handled as follows:
//  - dim 4: axis 3 (w) is the "extra" one.
//  - dim 5: axis 3 (w) gets the perspective treatment, axis 4 (v) is
//    orthographically flattened (or stereographically folded, see below).

struct ProjParams {
    enum Mode { PERSPECTIVE, ORTHO, STEREO } mode = PERSPECTIVE;
    double dist  = 4.0;   // camera distance along +w for perspective
    double scale = 1.0;   // global zoom factor
};

inline Vec3 project(const Vec4& p, const ProjParams& pp) {
    switch (pp.mode) {
    case ProjParams::ORTHO:
        return { { p[0]*pp.scale, p[1]*pp.scale, p[2]*pp.scale } };
    case ProjParams::PERSPECTIVE: {
        double denom = pp.dist - p[3];
        if (denom < 0.05) denom = 0.05;             // keep finite past the camera
        double k = pp.scale * pp.dist / denom;
        return { { p[0]*k, p[1]*k, p[2]*k } };
    }
    case ProjParams::STEREO: {
        // Radially normalize onto the unit S^3, then stereographic-project
        // from the north pole (0,0,0,1) onto the w=0 hyperplane.
        double r = p.len();
        if (r < 1e-9) return { {0,0,0} };
        Vec4 q = p * (1.0 / r);
        double denom = 1.0 - q[3];
        if (denom < 0.08) denom = 0.08;             // clamp the singularity
        double k = pp.scale * 2.0 / denom;
        return { { q[0]*k, q[1]*k, q[2]*k } };
    }
    }
    return { {0,0,0} };
}

inline Vec3 project(const Vec5& p, const ProjParams& pp) {
    // 5D -> 4D: fold the v axis (index 4) with a mild perspective so it is
    // visible, then hand off to the 4D projection.
    Vec4 q;
    double denom = pp.dist + 1.0 - p[4];
    if (denom < 0.2) denom = 0.2;
    double k = (pp.dist + 1.0) / denom;
    for (int i = 0; i < 4; i++) q[i] = p[i] * k;
    return project(q, pp);
}

// ---- generic mesh types ----------------------------------------------------
struct Edge { int a, b; };
struct Tri  { int a, b, c; };

inline double dist2(const Vec4& a, const Vec4& b) {
    double s = 0; for (int i=0;i<4;i++) { double d=a[i]-b[i]; s+=d*d; } return s;
}
inline double dist2(const Vec5& a, const Vec5& b) {
    double s = 0; for (int i=0;i<5;i++) { double d=a[i]-b[i]; s+=d*d; } return s;
}
inline double dist2(const Vec3& a, const Vec3& b) {
    double s = 0; for (int i=0;i<3;i++) { double d=a[i]-b[i]; s+=d*d; } return s;
}
