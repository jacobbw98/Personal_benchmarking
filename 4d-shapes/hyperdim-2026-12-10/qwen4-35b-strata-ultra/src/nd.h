// nd.h — minimal N-D vector math for the hyperdimensional demo.
// Vectors are fixed at 5 components; coordinates beyond an object's dimension
// are kept at 0 and ignored by the rotation/projection code paths.
#pragma once
#include <cmath>
#include <algorithm>

struct V {
    double c[5]{0, 0, 0, 0, 0};
    double& operator[](int i) { return c[i]; }
    double  operator[](int i) const { return c[i]; }
    double* data() { return c; }
    const double* data() const { return c; }
};

// Five-component factory (V's member is an array, so brace-init is not usable).
inline V mkv(double a, double b, double c, double d=0, double e=0) {
    V v; v[0]=a; v[1]=b; v[2]=c; v[3]=d; v[4]=e; return v;
}

inline V operator+(const V& a, const V& b) { V r; for (int i=0;i<5;++i) r.c[i]=a.c[i]+b.c[i]; return r; }
inline V operator-(const V& a, const V& b) { V r; for (int i=0;i<5;++i) r.c[i]=a.c[i]-b.c[i]; return r; }
inline V operator-(const V& a)             { V r; for (int i=0;i<5;++i) r.c[i]=-a.c[i];     return r; }
inline V operator*(const V& a, double s)   { V r; for (int i=0;i<5;++i) r.c[i]=a.c[i]*s;    return r; }
inline V operator*(double s, const V& a)   { return a*s; }
inline V operator/(const V& a, double s)   { return a*(1.0/s); }
inline double dot(const V& a, const V& b)  { double s=0; for (int i=0;i<5;++i) s+=a.c[i]*b.c[i]; return s; }
inline double len2(const V& a)             { return dot(a,a); }
inline double len(const V& a)              { return std::sqrt(dot(a,a)); }
inline V normalize(const V& a)             { double n=len(a); return n>1e-12 ? a*(1.0/n) : a; }
inline V lerp(const V& a, const V& b, double t) { return a + (b-a)*t; }

// Givens rotation inside the coordinate plane (i,j) by `ang` radians.
inline V rot(const V& v, int i, int j, double ang) {
    V r = v;
    double s = std::sin(ang), c = std::cos(ang);
    double x = r.c[i], y = r.c[j];
    r.c[i] = x*c - y*s;
    r.c[j] = x*s + y*c;
    return r;
}

// 3x3 rotation helpers used for the on-screen view spin (yaw about Y, pitch about X).
struct Mat3 { double m[3][3]{}; };
inline Mat3 mat3_identity() { Mat3 r; r.m[0][0]=r.m[1][1]=r.m[2][2]=1; return r; }
inline V mul3(const Mat3& a, const V& v) {
    V r;
    r.c[0]=a.m[0][0]*v.c[0]+a.m[0][1]*v.c[1]+a.m[0][2]*v.c[2];
    r.c[1]=a.m[1][0]*v.c[0]+a.m[1][1]*v.c[1]+a.m[1][2]*v.c[2];
    r.c[2]=a.m[2][0]*v.c[0]+a.m[2][1]*v.c[1]+a.m[2][2]*v.c[2];
    return r;
}
inline Mat3 mul3(const Mat3& a, const Mat3& b) {
    Mat3 r;
    for (int i=0;i<3;++i) for (int j=0;j<3;++j) {
        double s=0; for (int k=0;k<3;++k) s+=a.m[i][k]*b.m[k][j]; r.m[i][j]=s;
    }
    return r;
}
inline Mat3 rotX(double t){ Mat3 r=mat3_identity(); double s=std::sin(t),c=std::cos(t); r.m[1][1]=c; r.m[1][2]=-s; r.m[2][1]=s; r.m[2][2]=c; return r; }
inline Mat3 rotY(double t){ Mat3 r=mat3_identity(); double s=std::sin(t),c=std::cos(t); r.m[0][0]=c; r.m[0][2]=s; r.m[2][0]=-s; r.m[2][2]=c; return r; }