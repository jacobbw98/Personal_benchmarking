// hyperdim-demo: watch 4D objects pass through 3D space, in your terminal.
// Zero deps: C++17 + POSIX terminal (truecolor ANSI + SGR mouse).
// Build: g++ -O2 -std=c++17 -o hyperdim main.cpp
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <csignal>
#include <string>
#include <unistd.h>
#include <termios.h>
#include <sys/ioctl.h>
#include <sys/time.h>
#include <cstdint>

// ---------- tiny vec math ----------
struct vec2 { float x, y; };
struct vec3 { float x, y, z; };
struct vec4 { float x, y, z, w; };
static vec3 operator+(vec3 a, vec3 b) { return {a.x+b.x, a.y+b.y, a.z+b.z}; }
static vec3 operator-(vec3 a, vec3 b) { return {a.x-b.x, a.y-b.y, a.z-b.z}; }
static vec3 operator*(vec3 a, float s) { return {a.x*s, a.y*s, a.z*s}; }
static float dot(vec3 a, vec3 b) { return a.x*b.x + a.y*b.y + a.z*b.z; }
static float length(vec3 a) { return sqrtf(dot(a, a)); }
static vec3 normalize(vec3 a) { float l = length(a); return l > 1e-9f ? a * (1.f/l) : vec3{0,0,1}; }
static float dot4(vec4 a, vec4 b) { return a.x*b.x + a.y*b.y + a.z*b.z + a.w*b.w; }
static float length4(vec4 a) { return sqrtf(dot4(a, a)); }

// ---------- 4D rotations ----------
// Rxw/Ryw: rotate in the x-w / y-w planes. M = Ryw(b)*Rxw(a) maps object -> preslice.
// Slice = hyperplane w'=s; evaluating needs the inverse: Rxw(-a)*Ryw(-b).
static vec4 invRot4(vec3 q, float s, float a, float b) {
    // Ryw(-b) on (q, s)
    float cb = cosf(-b), sb = sinf(-b);
    float y = q.y * cb - s * sb;
    float w = q.y * sb + s * cb;
    // Rxw(-a)
    float ca = cosf(-a), sa = sinf(-a);
    float x = q.x * ca - w * sa;
    float ww = q.x * sa + w * ca;
    return {x, y, q.z, ww};
}

// 3D view rotation R3 (yaw about y, pitch about x): world -> preslice (transpose).
static vec3 invRot3(vec3 p, float yaw, float pitch) {
    float cy = cosf(yaw), sy = sinf(yaw), cp = cosf(pitch), sp = sinf(pitch);
    // R3 = Rx(pitch)*Ry(yaw); transpose = Ry(-yaw)*Rx(-pitch)
    float x1 = p.x, y1 = p.y * cp - p.z * -sp, z1 = p.y * -sp + p.z * cp; // Rx(-pitch)... careful signs below
    // Rx(-pitch): y' = y c + z s? For R(θ): y'=y cθ - z sθ. θ=-pitch: c=cp, s=-sp -> y1=y*cp - z*(-sp)=y*cp+z*sp
    y1 = p.y * cp + p.z * sp;
    z1 = -p.y * sp + p.z * cp;
    float x = x1 * cy + z1 * sy; // Ry(-yaw)
    float z = -x1 * sy + z1 * cy;
    return {x, y1, z};
}

// ---------- SDFs: 5 traditional (3D, ignore w) + 10 higher-dimensional ----------
static float sdSphere4(vec4 p) { return length(vec3{p.x, p.y, p.z}) - 1.0f; }
static float sdBox3(vec4 p) { vec3 q{fabsf(p.x) - 0.75f, fabsf(p.y) - 0.75f, fabsf(p.z) - 0.75f};
    return length(vec3{fmaxf(q.x, 0), fmaxf(q.y, 0), fmaxf(q.z, 0)}) + fminf(fmaxf(q.x, fmaxf(q.y, q.z)), 0.f); }
static vec2 operator-(vec2 a, vec2 b) { return {a.x-b.x, a.y-b.y}; }
static float length(vec2 a) { return sqrtf(a.x*a.x + a.y*a.y); }
static float sdTorus3(vec4 p) { float rr = sqrtf(p.x*p.x + p.y*p.y) - 0.75f; return sqrtf(rr*rr + p.z*p.z) - 0.3f; }
static float sdCyl3(vec4 p) { // capped cylinder, IQ form
    vec2 d = vec2{length(vec3{p.x, p.y, 0.f}), fabsf(p.z)} - vec2{0.7f, 0.8f};
    return fminf(fmaxf(d.x, d.y), 0.f) + length(vec2{fmaxf(d.x, 0.f), fmaxf(d.y, 0.f)});
}
static float sdCone3(vec4 p) { // capped cone (base r=0.8 at y=-1, apex at +1), IQ form
    vec2 q = vec2{0.8f, 1.f} - vec2{length(vec3{p.x, p.y, 0.f}), p.z};
    return fminf(fmaxf(q.x, q.y), 0.f) + length(vec2{fmaxf(q.x, 0.f), fmaxf(q.y, 0.f)});
}
// --- 4D SDFs (object space, radius ~1). Conservative bounds are fine for marching. ---
static float sdGlome(vec4 p) { return length4(p) - 1.0f; }
static float sdTesseract(vec4 p) {
    vec4 q = {fabsf(p.x) - 0.7f, fabsf(p.y) - 0.7f, fabsf(p.z) - 0.7f, fabsf(p.w) - 0.7f};
    float o = fmaxf(q.x, fmaxf(q.y, fmaxf(q.z, q.w)));
    return o; // max-of-faces: <= true distance everywhere, safe for marching
}
// 5-cell: 5 facet halfspaces. Unit vertices, inradius 1/4.
static float sd5Cell(vec4 p) {
    const float t = 0.5773503f; // 1/sqrt(3)
    float al = sqrtf(15.f) / 4.f, be = -0.25f;
    vec4 v[5] = {
        {0, 0, 0, 1},
        {al * t, al * t, al * t, be},
        {al * t, -al * t, -al * t, be},
        {-al * t, al * t, -al * t, be},
        {-al * t, -al * t, al * t, be},
    };
    float d = -dot4(v[0], p) - 0.25f;
    for (int i = 1; i < 5; i++) d = fmaxf(d, -dot4(v[i], p) - 0.25f);
    return d * 1.4f;
}
static float sd16Cell(vec4 p) { // 4D cross polytope: L1 ball; facet normal length 2
    return (fabsf(p.x) + fabsf(p.y) + fabsf(p.z) + fabsf(p.w)) * 0.5f - 1.0f;
}
static float sd24Cell(vec4 p) { // tesseract ∩ 16-cell(2): 8 + 16 = 24 facets
    float ma = fmaxf(fmaxf(fabsf(p.x), fabsf(p.y)), fmaxf(fabsf(p.z), fabsf(p.w)));
    float l1 = (fabsf(p.x) + fabsf(p.y) + fabsf(p.z) + fabsf(p.w) - 2.f) * 0.5f;
    return fmaxf(ma - 1.0f, l1) * 1.2f;
}
static float sdDuocylinder(vec4 p) {
    return fmaxf(sqrtf(p.x*p.x + p.y*p.y) - 0.8f, sqrtf(p.z*p.z + p.w*p.w) - 0.8f);
}
static float sdSpherinder(vec4 p) { // sphere × segment
    return fmaxf(length(vec3{p.x, p.y, p.z}) - 0.85f, fabsf(p.w) - 0.5f);
}
static float sdTorinder(vec4 p) { // torus × segment
    float tor = sqrtf(powf(sqrtf(p.x*p.x + p.y*p.y) - 0.7f, 2.f) + p.z*p.z) - 0.28f;
    return fmaxf(tor, fabsf(p.w) - 0.5f);
}
static float sdDitorus(vec4 p) { // torus swept along a 4th-dim circle-ish (w-clifford)
    float ring = fabsf(sqrtf(powf(sqrtf(p.x*p.x + p.y*p.y) - 0.7f, 2.f) + p.z*p.z) - 0.35f);
    return fmaxf(ring, fabsf(p.w)) - 0.18f;
}
static float sdDuotorus(vec4 p) { // Clifford duotorus S1(R1)×S1(R2), thin tube
    return fabsf(sqrtf(powf(sqrtf(p.x*p.x + p.y*p.y) - 0.75f, 2.f) +
                       powf(sqrtf(p.z*p.z + p.w*p.w) - 0.75f, 2.f))) - 0.12f;
}

struct Shape { const char* name; int dim; float (*sdf)(vec4); };
static Shape shapes[] = {
    {"sphere", 3, sdSphere4}, {"cube", 3, sdBox3}, {"torus", 3, sdTorus3},
    {"cylinder", 3, sdCyl3}, {"cone", 3, sdCone3},
    {"glome (3-sphere)", 4, sdGlome}, {"tesseract", 4, sdTesseract},
    {"5-cell", 4, sd5Cell}, {"16-cell", 4, sd16Cell}, {"24-cell", 4, sd24Cell},
    {"duocylinder", 4, sdDuocylinder}, {"spherinder", 4, sdSpherinder},
    {"torinder", 4, sdTorinder}, {"ditorus", 4, sdDitorus}, {"duotorus", 4, sdDuotorus},
};
static const int N_SHAPES = (int)(sizeof(shapes) / sizeof(shapes[0]));

// ---------- state ----------
static struct State {
    float w = 0.f, w2Off = 0.6f;      // slider + split second plane offset
    float yaw = 0.5f, pitch = 0.3f;   // 3D view orbit
    float a4 = 0.4f, b4 = 0.2f;       // 4D hyper-rotation (xw, yw)
    int shape = 6;                    // tesseract
    int hold = -1;                    // morph: held shape A
    float blend = 0.f;                // 0=A .. 1=current
    bool autoSweep = true;
    float sweepSpeed = 0.5f;
    int colorMode = 0;                // 0 normal, 1 w-heat, 2 depth, 3 xray
    bool split = false, ghost = true, persp = false;
    bool mouseDown = false;
    int mx = 0, my = 0;
    int cols = 100, rows = 40;
} st;

static volatile sig_atomic_t g_quit = 0;
static void onInt(int) { g_quit = 1; }

static float shapeSdf(const Shape& s, vec4 p) { return s.sdf(p); }
static float worldSdf(vec3 pw) { // world point -> preslice -> obj -> SDF at slice w
    vec3 q = invRot3(pw, st.yaw, st.pitch);
    vec4 o = invRot4(q, st.w, st.a4, st.b4);
    float f = shapeSdf(shapes[st.shape], o);
    if (st.hold >= 0 && st.blend < 1.f) {
        float g = shapeSdf(shapes[st.hold], o);
        f = g * (1.f - st.blend) + f * st.blend; // shortcut: linear SDF blend, approx near crossover
    }
    return f;
}
static float objW(vec3 pw) {
    vec3 q = invRot3(pw, st.yaw, st.pitch);
    return invRot4(q, st.w, st.a4, st.b4).w;
}
// ---------- raymarch + shading ----------
struct RGB { int r, g, b; };
static inline uint32_t hsv2rgb(float h, float s, float v) {
    h = h - floorf(h);
    float r = fmaxf(fabsf(h * 6 - 3) - 1.f, 0.f) * v;
    float g = fmaxf(2.f - fabsf(h * 6 - 2), 0.f) * v;
    float b = fmaxf(2.f - fabsf(h * 6 - 4), 0.f) * v;
    (void)s;
    return ((uint32_t)(r * 255) << 16) | ((uint32_t)(g * 255) << 8) | (uint32_t)(b * 255);
}

static vec3 camPos() {
    return vec3{0, 0, 3.6f}; // eye fixed; yaw/pitch rotate the object in worldSdf
}

static RGB march(vec2 uv, float wOverride, float* objWOut) {
    float wSave = st.w;
    if (wOverride != 1e9f) st.w = wOverride;
    vec3 ro = camPos();
    vec3 rd = normalize(vec3{uv.x, uv.y * 2.f, -(st.persp ? 1.6f : 2.2f)}); // cell aspect 2:1
    float t = 0.05f, f;
    int steps = 0;
    const int MAXS = st.colorMode == 3 ? 64 : 96;
    RGB col = {0, 0, 0};
    float accumR = 0, accumG = 0, accumB = 0;
    for (; steps < MAXS && t < 7.f; steps++) {
        vec3 p = ro + rd * t;
        f = worldSdf(p);
        if (st.colorMode == 3) { // xray: additive glowing shell
            float glow = expf(-fabsf(f) * 14.f);
            accumR += glow * 0.9f; accumG += glow * 0.55f; accumB += glow * 1.3f;
            t += fmaxf(fabsf(f), 0.02f) + 0.008f;
            continue;
        }
        if (f < 0.002f) {
            vec3 n = normalize(vec3{
                worldSdf(p + vec3{0.002f, 0, 0}) - worldSdf(p - vec3{0.002f, 0, 0}),
                worldSdf(p + vec3{0, 0.002f, 0}) - worldSdf(p - vec3{0, 0.002f, 0}),
                worldSdf(p + vec3{0, 0, 0.002f}) - worldSdf(p - vec3{0, 0, 0.002f})});
            float dif = fmaxf(dot(n, normalize(vec3{0.6f, 0.8f, -0.4f})), 0.f);
            float amb = 0.25f + 0.2f * n.y;
            float lig = amb + dif * 0.9f;
            float ow = objW(p); // object-space w at hit: where inside the 4D body we cut
            if (st.colorMode == 1) {
                uint32_t c = hsv2rgb(0.66f - ow * 0.45f, 1.f, 1.f);
                col = {(int)(((c >> 16) & 255) * lig), (int)(((c >> 8) & 255) * lig), (int)((c & 255) * lig)};
            } else if (st.colorMode == 2) {
                float d = 1.f - t / 5.f;
                col = {(int)(255 * d * lig * 0.7f), (int)(180 * d * lig), (int)(255 * lig)};
            } else {
                col = {(int)(90 * lig + 40 * n.x * lig), (int)(160 * lig), (int)(230 * lig + 30 * n.z)};
            }
            if (objWOut) *objWOut = ow;
            break;
        }
        t += fmaxf(f, 0.01f);
    }
    if (st.colorMode == 3 && steps >= MAXS) {
        col = {(int)fminf(accumR, 1.f) * 255, (int)fminf(accumG, 1.f) * 255, (int)fminf(accumB, 1.f) * 255};
    }
    st.w = wSave;
    return col;
}

// ghost contour: is the NEXT slice (w+dw) growing (+) or shrinking (-) at this hit?
static int ghostSign(vec2 uv, float wplane) {
    vec3 ro = camPos();
    vec3 rd = normalize(vec3{uv.x, uv.y * 2.f, -(st.persp ? 1.6f : 2.2f)});
    float t = 0.05f, f;
    for (int i = 0; i < 96 && t < 7.f; i++) {
        vec3 p = ro + rd * t;
        f = worldSdf(p);
        if (f < 0.002f) {
            vec3 q = invRot3(p, st.yaw, st.pitch);
            vec4 o = invRot4(q, wplane + 0.1f, st.a4, st.b4);
            return shapeSdf(shapes[st.shape], o) < 0 ? 1 : -1;
        }
        t += fmaxf(f, 0.01f);
    }
    return 0;
}

// ---------- section volume meter (voxel count of the 3D slice) ----------
static float sectionVolume() {
    int n = 18, in = 0;
    float lo = -1.9f, hi = 1.9f, h = (hi - lo) / n;
    for (int x = 0; x < n; x++) for (int y = 0; y < n; y++) for (int z = 0; z < n; z++) {
        vec3 p{(lo + (x + 0.5f) * h) * 1.f, lo + (y + 0.5f) * h, lo + (z + 0.5f) * h};
        if (worldSdf(p) < 0) in++;
    }
    return (float)in / (n * n * n) * (hi - lo) * (hi - lo) * (hi - lo);
}
// ---------- terminal ----------
static struct termios g_orig;
static struct RawMode {
    RawMode() { if (isatty(0)) { tcgetattr(0, &g_orig); struct termios r = g_orig;
        r.c_lflag &= ~(ICANON | ECHO | ISIG); r.c_iflag &= ~(IXON | ICRNL);
        r.c_cc[VMIN] = 0; r.c_cc[VTIME] = 0; tcsetattr(0, TCSAFLUSH, &r); } }
    ~RawMode() { if (isatty(0)) { tcsetattr(0, TCSAFLUSH, &g_orig); (void)!write(1, "\x1b[?1006l\x1b[?1002l\x1b[?1000l\x1b[?25h\x1b[2J\x1b[H", 27); } }
} g_raw;

static void getTermSize() {
    struct winsize ws;
    if (ioctl(1, TIOCGWINSZ, &ws) == 0 && ws.ws_col > 0) { st.cols = ws.ws_col; st.rows = ws.ws_row; }
}

// returns key char, or: MOUSE events via out params; 0 = nothing
static int readKey(int* mx, int* my, int* mb) {
    static char buf[64]; static int len = 0, pos = 0;
    if (pos >= len) { len = (int)read(0, buf, sizeof(buf)); pos = 0; if (len <= 0) return 0; }
    unsigned char c = buf[pos++];
    if (c != 27) return c;
    if (pos >= len) return 27;
    if (buf[pos] == '[') {
        pos++; char b = 0; int vals[3] = {0,0,0}, vi = 0;
        while (pos < len) {
            char d = buf[pos++];
            if (d >= '0' && d <= '9') vals[vi] = vals[vi] * 10 + (d - '0');
            else if (d == ';') { if (vi < 2) vi++; }
            else { b = d; break; }
        }
        if (b == 'M' || b == 'm') { *mx = vals[1] - 1; *my = vals[0] - 1; *mb = (b == 'M') ? vals[0] | 0x100 : vals[0]; return -1; }
        return -2; // other escape: ignore
    }
    return 27;
}

static const char* FG(int r, int g, int b) { static char s[32]; snprintf(s, sizeof(s), "\x1b[38;2;%d;%d;%dm", r, g, b); return s; }
static void appendColorStr(std::string& out, RGB c, const char* ch) { out += FG(c.r, c.g, c.b); out += ch; }

// ---------- frame ----------
static void drawRow(std::string& out, int row, int cols, float wplane) {
    for (int c = 0; c < cols; c++) {
        float u = ((float)c - cols * 0.5f + 0.5f) / (2.f * st.rows);
        float v = -((float)row - (st.rows - 4) * 0.5f + 0.5f) / (2.f * st.rows);
        float ow = 0;
        RGB col = march(vec2{u, v}, wplane, &ow);
        float bgv = 8.f + 6.f * (1.f - v); // subtle space gradient
        if (col.r == 0 && col.g == 0 && col.b == 0) {
            char g2[32]; snprintf(g2, sizeof(g2), "\x1b[38;2;%d;%d;%dm.", (int)bgv, (int)bgv, (int)bgv + 10);
            out += g2;
        } else {
            const char* ch = "\xe2\x96\x88"; // full block
            if (st.ghost) { int g = ghostSign(vec2{u, v}, wplane); if (g > 0) ch = "+"; else if (g < 0) ch = "-"; }
            appendColorStr(out, col, ch);
        }
    }
}

static void drawFrame() {
    std::string out = "\x1b[H";
    int visRows = st.rows - 4;
    int half = st.split ? st.cols / 2 : st.cols;
    for (int r = 0; r < visRows; r++) {
        if (r == 0) {
            out += FG(255, 220, 120);
            char hdr[160]; snprintf(hdr, sizeof(hdr), " 4D -> 3D slice: %s  [dim %d]  w=%+.2f%s",
                shapes[st.shape].name, shapes[st.shape].dim, st.w, st.autoSweep ? "  (auto)" : "");
            out += hdr;
            if (st.split) out += std::string(half > (int)strlen(hdr) ? half - (int)strlen(hdr) + 1 : 0, ' ');
            if (st.split) { out += FG(150, 255, 180); snprintf(hdr, sizeof(hdr), "slice B w=%+.2f", st.w + st.w2Off); out += hdr; }
            out += "\x1b[K\r\n";
            continue;
        }
        drawRow(out, r - 1, half, st.w);
        if (st.split) drawRow(out, r - 1, st.cols - half, st.w + st.w2Off);
        out += "\x1b[K\r\n";
    }
    // volume meter (feature 4)
    float vol = sectionVolume();
    int bar = (int)fminf(vol / 6.f, 1.f) * 30;
    out += FG(120, 255, 160);
    char vm[128]; snprintf(vm, sizeof(vm), " 3D cross-section volume: %5.2f  ", vol);
    out += vm; out += std::string(bar, '#') + std::string(30 - bar, '.') + "\x1b[K\r\n";
    // slider (the core control)
    int sw = (int)((st.w + 2.f) / 4.f * (st.cols - 12));
    out += FG(255, 150, 90); out += " w [";
    for (int i = 0; i < st.cols - 12; i++) out += (i == sw) ? '>' : (i < sw ? '-' : ' ');
    out += "] ";
    char ws2[64]; snprintf(ws2, sizeof(ws2), "w=%+.2f  hyperplane x,y,z | w", st.w);
    out += ws2; out += "\x1b[K\r\n";
    // help
    out += FG(140, 140, 160);
    out += " arrows/L-R:w | SPACE:auto | 1-9,0,z..b:shape | [ ]:cycle/blend | Q/A W/S:4D rot | drag:orbit "
           "| wheel:scrub w | N:color | B:split | G:ghost | O:persp | M:morph | F:save PPM | +/-:speed | ?:help | ESC:quit";
    out += "\x1b[K\r\n";
    (void)!write(1, out.data(), out.size());
}

static void drawHelp() {
    const char* lines[] = {
        " 10 NOVEL FEATURES:",
        " 1. Auto-sweep ping-pong animation (SPACE, +/- speed)",
        " 2. 4D hyper-rotation Q/A (x-w) W/S (y-w): tumble in 4D before slicing",
        " 3. Split dual-slice view: two hyperplanes at once (B)",
        " 4. Live 3D cross-section VOLUME meter (# bar)",
        " 5. Ghost contour: is next-w slice growing here? (G)",
        " 6. Mouse: drag scene to orbit, click slider row to scrub w",
        " 7. Color modes N: normals / W-heat / depth / x-ray shell",
        " 8. Shape morph: M holds shape A, [ ] blend into shape B",
        " 9. Perspective <-> orthographic camera (O)",
        "10. One-key PPM frame export (F) + exact w readout",
        "",
        " ESC to resume",
    };
    std::string out = "\x1b[2J";
    for (auto l : lines) { out += FG(200, 200, 230); out += l; out += "\x1b[K\r\n"; }
    (void)!write(1, out.data(), out.size());
}

// ---------- PPM export (feature 10) ----------
static void exportPPM(const char* path) {
    const int W = 320, H = 200;
    FILE* fp = fopen(path, "wb");
    if (!fp) return;
    fprintf(fp, "P6\n%d %d\n255\n", W, H);
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
        float u = ((float)x - W * 0.5f) / (2.f * H);
        float v = -((float)y - H * 0.5f) / (2.f * H);
        RGB c = march(vec2{u, v}, st.w, nullptr);
        unsigned char px[3] = {(unsigned char)c.r, (unsigned char)c.g, (unsigned char)c.b};
        fwrite(px, 1, 3, fp);
    }
    fclose(fp);
}

// ---------- main ----------
static void selectShape(int i) { if (i >= 0 && i < N_SHAPES) { st.shape = i; st.hold = -1; st.blend = 0; } }

int main(int argc, char** argv) {
    signal(SIGINT, onInt);
    bool selftest = argc > 1 && !strcmp(argv[1], "--selftest");
    if (selftest) { // headless deterministic checks, no tty needed
        int fails = 0;
        selectShape(6); // tesseract
        float v0 = sectionVolume();
        st.w = 2.5f; float vFar = sectionVolume();
        if (!(v0 > 1.0f && vFar < 0.01f)) { printf("FAIL tesseract volume %f/%f\n", v0, vFar); fails++; }
        selectShape(5); // glome
        st.w = 0.f; float vg = sectionVolume();
        st.w = 1.5f; float vg2 = sectionVolume();
        if (!(vg > 1.0f && vg2 < vg)) { printf("FAIL glome volume %f/%f\n", vg, vg2); fails++; }
        selectShape(2); // traditional torus: invariant along w
        st.w = -1.5f; float t1 = sectionVolume(); st.w = 1.5f; float t2 = sectionVolume();
        if (!(fabsf(t1 - t2) < 0.05f * t1 + 0.01f)) { printf("FAIL 3D invariance %f/%f\n", t1, t2); fails++; }
        st.shape = 6; st.w = 0.f;
        exportPPM("slice.ppm");
        FILE* fp = fopen("slice.ppm", "rb"); char hdr[16] = {0};
        int got = fp ? (int)fread(hdr, 1, 2, fp) : 0;
        if (fp) fclose(fp);
        if (got != 2 || hdr[0] != 'P' || hdr[1] != '6') { printf("FAIL ppm export\n"); fails++; }
        printf(fails ? "SELFTEST FAILED (%d)\n" : "selftest ok\n", fails);
        return fails != 0;
    }
    getTermSize();
    (void)!write(1, "\x1b[2J\x1b[?25l\x1b[?1000h\x1b[?1002h\x1b[?1006h", 31);
    struct timeval tv; float last = (gettimeofday(&tv, 0), tv.tv_sec + tv.tv_usec * 1e-6f);
    bool help = false;
    while (!g_quit) {
        int mx = 0, my = 0, mb = 0, k;
        while ((k = readKey(&mx, &my, &mb)) != 0) {
            if (k == -1) { // SGR mouse: 0x100 = 'M' press, 32 = drag, 64 = wheel
                int btn = mb & 3;
                bool press = (mb & 0x100) != 0;
                bool drag = (mb & 32) != 0;
                bool wheel = (mb & 64) != 0;
                int sliderRow = st.rows - 3;
                if (wheel) st.w += (mb & 1) ? -0.08f : 0.08f;
                else if (my == sliderRow && btn == 0) st.w = -2.f + (float)mx / (st.cols - 12) * 4.f;
                else if (press && btn == 0) { st.mouseDown = true; st.mx = mx; st.my = my; }
                else if (!press && !drag) st.mouseDown = false; // release
                else if (drag && st.mouseDown && btn == 0) {
                    st.yaw += (mx - st.mx) * 0.01f; st.pitch += (my - st.my) * 0.01f;
                    st.mx = mx; st.my = my;
                }
                st.w = fmaxf(-2.f, fminf(st.w, 2.f));
                continue;
            }
            if (k == -2) continue;
            switch (k) {
                case 27: g_quit = 1; break;
                case ' ': st.autoSweep = !st.autoSweep; break;
                case 67: st.w = fminf(st.w + 0.05f, 2.f); break;  // right
                case 68: st.w = fmaxf(st.w - 0.05f, -2.f); break; // left
                case 65: st.pitch += 0.05f; break;
                case 66: st.pitch -= 0.05f; break;
                case 'q': st.a4 -= 0.08f; break; case 'a': st.a4 += 0.08f; break;
                case 'w': st.b4 -= 0.08f; break; case 's': st.b4 += 0.08f; break;
                case '[': if (st.hold >= 0) st.blend = fmaxf(st.blend - 0.1f, 0.f); else selectShape((st.shape + N_SHAPES - 1) % N_SHAPES); break;
                case ']': if (st.hold >= 0) st.blend = fminf(st.blend + 0.1f, 1.f); else selectShape((st.shape + 1) % N_SHAPES); break;
                case 'n': st.colorMode = (st.colorMode + 1) % 4; break;
                case 'b': st.split = !st.split; break;
                case 'g': st.ghost = !st.ghost; break;
                case 'o': st.persp = !st.persp; break;
                case 'm': st.hold = (st.hold == st.shape) ? -1 : st.shape; break;
                case 'f': exportPPM("slice.ppm"); break;
                case '?': help = !help; if (help) drawHelp(); break;
                case '+': case '=': st.sweepSpeed = fminf(st.sweepSpeed + 0.1f, 2.f); break;
                case '-': st.sweepSpeed = fmaxf(st.sweepSpeed - 0.1f, 0.05f); break;
                default: {
                    static const char keys[] = "1234567890zxcvb"; // shapes 1..15
                    const char* p = strchr(keys, k);
                    if (p) selectShape((int)(p - keys));
                }
            }
        }
        struct timeval tv2; gettimeofday(&tv2, 0);
        float now = tv2.tv_sec + tv2.tv_usec * 1e-6f, dt = fminf(now - last, 0.1f); last = now;
        if (st.autoSweep) {
            st.w += st.sweepSpeed * dt;
            if (st.w > 2.f) { st.w = 2.f; st.sweepSpeed = -fabsf(st.sweepSpeed); }
            if (st.w < -2.f) { st.w = -2.f; st.sweepSpeed = fabsf(st.sweepSpeed); }
        }
        getTermSize();
        if (!help) drawFrame();
        usleep(16000);
    }
    return 0;
}
