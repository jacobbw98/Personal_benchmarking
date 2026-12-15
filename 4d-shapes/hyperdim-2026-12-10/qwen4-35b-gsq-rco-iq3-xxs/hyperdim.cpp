// Hypersection — higher-dimensional objects passing through 3D space.
// Zero-dependency ANSI terminal demo.  Build: g++ -O2 hyperdim.cpp -o hyperdim
#include <cmath>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include <unistd.h>
#include <termios.h>
#include <sys/ioctl.h>
#include <fcntl.h>
#include <signal.h>
#include <execinfo.h>

// ---------------------------------------------------------------- shapes
// Predicate f(x,y,z,w) <= 0 means "inside". Conventional shapes ignore w.
using Pred = double (*)(double, double, double, double);

static double sq(double v) { return v * v; }
static double dm(double a, double b) { return a > b ? a : b; }
static double ab(double v) { return v < 0 ? -v : v; }
static double max4(double x, double y, double z, double w) {
    double m = dm(ab(x), ab(y)); m = dm(m, ab(z)); return dm(m, ab(w));
}

static double p_sphere(double x, double y, double z, double) { return sq(x)+sq(y)+sq(z)-1; }
static double p_cube(double x, double y, double z, double) { return dm(dm(ab(x),ab(y)),ab(z))-1; }
static double p_cyl(double x, double y, double z, double) { return dm(sq(x)+sq(y)-1, ab(z)-1); }
static double p_cone(double x, double y, double z, double) { return std::hypot(x,y) - (1-ab(z)); }
static double p_torus(double x, double y, double z, double) { double r=std::hypot(x,y)-0.7; return sq(r)+sq(z)-0.05; }

static double p_hypersphere(double x, double y, double z, double w) { return sq(x)+sq(y)+sq(z)+sq(w)-1; }
static double p_tesseract(double x, double y, double z, double w) { return max4(x,y,z,w)-1; }
static double p_16cell(double x, double y, double z, double w) { return ab(x)+ab(y)+ab(z)+ab(w)-1; }
static double p_5cell(double x, double y, double z, double w) {
    const double V[5][4] = {{1,1,1,1},{1,-1,-1,-1},{-1,1,-1,-1},{-1,-1,1,-1},{-1,-1,-1,1}};
    double p[4] = {x,y,z,w}, m = -1e9;
    for (int i = 0; i < 5; ++i)
        m = dm(m, -(p[0]*V[i][0]+p[1]*V[i][1]+p[2]*V[i][2]+p[3]*V[i][3]));
    return m - 1;
}
static double p_cone4(double x, double y, double z, double w) { return std::hypot(std::hypot(x,y),z) - (1-ab(w)); }
static double p_hypershell(double x, double y, double z, double w) {
    double r2 = sq(x)+sq(y)+sq(z)+sq(w);
    return dm(r2-1, 0.49-r2);
}
static double p_torus4(double x, double y, double z, double w) { double r=std::hypot(x,y)-0.7; return sq(r)+sq(z)+sq(w)-0.05; }
static double p_super4(double x, double y, double z, double w) {
    return sq(sq(x))+sq(sq(y))+sq(sq(z))+sq(sq(w)) - 1;   // unit L4 ball
}
static double p_lens(double x, double y, double z, double w) {
    return dm(sq(x)+sq(y)+sq(z)+sq(w-0.6)-1, sq(x)+sq(y)+sq(z)+sq(w+0.6)-1);
}
static double p_cubeshell(double x, double y, double z, double w) {
    double m = max4(x,y,z,w);
    return dm(m-1, 0.8-m);
}

struct Shape { const char* name; const char* desc; int dim; Pred f; };
static const Shape SHAPES[] = {
    {"Sphere",      "3D ball. No extra dimension: slice never changes.", 3, p_sphere},
    {"Cube",        "3D box. Slice is constant through w.",              3, p_cube},
    {"Cylinder",    "3D can. Slice is constant through w.",              3, p_cyl},
    {"Cone",        "3D cone. Slice is constant through w.",             3, p_cone},
    {"Torus",       "3D ring. Slice is constant through w.",             3, p_torus},
    {"Hypersphere", "4-ball. Slice: sphere of radius sqrt(1-w^2).",      4, p_hypersphere},
    {"Tesseract",   "4-hypercube. Slice: cube of half-size 1-|w|.",      4, p_tesseract},
    {"16-cell",     "4D cross-polytope. Slice: octahedron of size 1-|w|.",4, p_16cell},
    {"5-cell",      "4D simplex. Slice: tetrahedron-like polygon.",      4, p_5cell},
    {"4D cone",     "Cone over a 3-ball. Slice: sphere of radius 1-|w|.",4, p_cone4},
    {"Hyper-shell", "Hollow 4-ball. Slice: spherical shell.",            4, p_hypershell},
    {"4D torus",    "Tube around a 4D circle. Slice: concentric rings.", 4, p_torus4},
    {"Supersphere", "Unit L4 ball. Slice: cube-sphere hybrid.",          4, p_super4},
    {"Hyper-lens",  "Two overlapping 4-balls. Slice: lens region.",      4, p_lens},
    {"Cube shell",  "Hollow tesseract. Slice: cube shell.",              4, p_cubeshell},
};
static const int NSHAPES = (int)(sizeof(SHAPES)/sizeof(SHAPES[0]));

// ---------------------------------------------------------------- state
static int COLS = 100, ROWS = 32;
static double yaw = 0.6, pitch = 0.35, zoom = 1.0;
static double wpos = 0.0;
static int shapeIdx = 5;
static bool playing = false, ghost = false, shadow = false, help = false;
static int colorMode = 0;
static int density = 1;
static double animT = 0;
static const char* COLOR_NAMES[] = {"depth","height","radius","mono"};
static const double DENSITIES[] = {0.060, 0.046, 0.036, 0.029};

static std::string OUT, LAST_FRAME;
static void put(const char* s) { OUT += s; }
static void putf(const char* f, ...) { char b[512]; va_list a; va_start(a,f); vsnprintf(b,sizeof b,f,a); va_end(a); OUT += b; }

struct Cell { float z; uint8_t r,g,b; bool on; };
static std::vector<Cell> cells;

static void resetCells() { for (auto& c : cells) { c.on = false; c.z = 1e9f; } }

static void plotPoint(double px, double py, double depth, uint8_t r, uint8_t g, uint8_t b) {
    int col = (int)llround(px), row = (int)llround(py);
    if (col < 0 || col >= COLS || row < 1 || row >= ROWS - 4) return;
    int i = row * COLS + col;
    if (depth < cells[i].z) cells[i] = { (float)depth, r, g, b, true };
}

static void colorFor(double x, double y, double z, double bright, uint8_t& r, uint8_t& g, uint8_t& b) {
    double t;
    switch (colorMode) {
        case 0: t = z * 0.5 + 0.5; break;
        case 1: t = y * 0.5 + 0.5; break;
        case 2: t = std::hypot(std::hypot(x,y),z) * 0.5; break;
        default: t = bright; break;
    }
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    double h = (1 - t) * 0.66;
    int hh = (int)(h * 6); double f = h * 6 - hh;
    double rr, gg, bb;
    switch (hh % 6) {
        case 0: rr=1; gg=f; bb=0; break;
        case 1: rr=1-f; gg=1; bb=0; break;
        case 2: rr=0; gg=1; bb=f; break;
        case 3: rr=0; gg=1-f; bb=1; break;
        case 4: rr=f; gg=0; bb=1; break;
        default: rr=1; gg=0; bb=1-f; break;
    }
    double m = 0.35 + 0.65 * bright;
    r = (uint8_t)(255 * rr * m); g = (uint8_t)(255 * gg * m); b = (uint8_t)(255 * bb * m);
}

static void project(double x, double y, double z, double cy, double sy, double cp, double sp,
                    double& px, double& py, double& zc) {
    double x1 = x*cy + z*sy, z1 = -x*sy + z*cy;
    double y1 = y*cp - z1*sp, z2 = y*sp + z1*cp;
    zc = z2 + 3.4;
    double s = zoom * COLS * 0.8;
    px = COLS * 0.5 + (x1 / zc) * s;
    py = (ROWS - 4) * 0.5 + 0.5 - (y1 / zc) * s * 0.5;
}

static void renderSlice(const Shape& sh, double sw, double brightScale) {
    double d = DENSITIES[density];
    double eps = 2.2 * d;
    double cy = std::cos(yaw), sy = std::sin(yaw), cp = std::cos(pitch), sp = std::sin(pitch);
    for (double x = -1.25; x <= 1.25; x += d)
        for (double y = -1.25; y <= 1.25; y += d)
            for (double z = -1.25; z <= 1.25; z += d) {
                double f = sh.f(x, y, z, sw);
                if (fabs(f) > eps) continue;
                double e = 0.01;
                double nx = sh.f(x+e,y,z,sw) - sh.f(x-e,y,z,sw);
                double ny = sh.f(x,y+e,z,sw) - sh.f(x,y-e,z,sw);
                double nz = sh.f(x,y,z+e,sw) - sh.f(x,y,z-e,sw);
                double nl = std::hypot(std::hypot(nx,ny),nz);
                double bright = 0.6;
                if (nl > 1e-9) {
                    double lx=0.4, ly=0.7, lz=0.6;
                    double ll = std::hypot(std::hypot(lx,ly),lz);
                    bright = (nx*lx+ny*ly+nz*lz)/(nl*ll);
                    if (bright < 0) bright = 0;
                    bright = 0.25 + 0.75 * bright;
                }
                bright *= brightScale;
                double px, py, zc;
                project(x, y, z, cy, sy, cp, sp, px, py, zc);
                if (zc < 0.2) continue;
                uint8_t r,g,b; colorFor(x,y,zc-3.4,bright,r,g,b);
                plotPoint(px, py, zc, r, g, b);
            }
}

static void renderShadow(const Shape& sh) {
    double d = DENSITIES[density] * 1.7;
    double cy = std::cos(yaw), sy = std::sin(yaw), cp = std::cos(pitch), sp = std::sin(pitch);
    for (double x = -1.2; x <= 1.2; x += d)
        for (double y = -1.2; y <= 1.2; y += d)
            for (double z = -1.2; z <= 1.2; z += d) {
                bool inside = false;
                for (double sw = -1; sw <= 1.001; sw += 0.25)
                    if (sh.f(x,y,z,sw) <= 0) { inside = true; break; }
                if (!inside) continue;
                double px, py, zc;
                project(x, y, z, cy, sy, cp, sp, px, py, zc);
                if (zc < 0.2) continue;
                plotPoint(px, py, zc, 42, 46, 56);
            }
}

static void drawHud(const Shape& sh) {
    putf("\x1b[1;1H \x1b[1m\x1b[36mHYPERSECTION\x1b[0m  shape[\x1b[33m%d\x1b[0m/%d] \x1b[1m%s\x1b[0m  dim=%d  w=\x1b[32m%+.2f\x1b[0m  color=%s  %s",
          shapeIdx+1, NSHAPES, sh.name, sh.dim, wpos, COLOR_NAMES[colorMode],
          playing ? "[AUTO]" : (ghost ? "[GHOST]" : (shadow ? "[SHADOW]" : "")));
    int trackW = COLS - 18; if (trackW < 10) trackW = 10;
    int row = ROWS - 3;
    putf("\x1b[%d;1H\x1b[2mextra-dim w:\x1b[0m ", row);
    std::string line = "[";
    for (int i = 0; i < trackW; ++i) {
        double ww = i / (double)(trackW - 1) * 2 - 1;
        char c = ' ';
        if (sh.dim == 4 ? ab(ww) <= 1.0 : ab(ww - wpos) < 0.05) c = '=';
        if (ab(ww - wpos) < 0.05) c = '#';
        line += c;
    }
    line += "]";
    putf("%s", line.c_str());
    row = ROWS - 2;
    int handle = (int)((wpos + 1) * 0.5 * (trackW - 1) + 0.5);
    std::string tr = "[";
    for (int i = 0; i < trackW; ++i) tr += (i == handle) ? 'O' : '-';
    tr += "]";
    putf("\x1b[%d;1H\x1b[33mSLIDER\x1b[0m %s  w=%+.2f  (Left/Right, Space=auto)", row, tr.c_str(), wpos);
    row = ROWS - 1;
    putf("\x1b[%d;1H\x1b[2m%s\x1b[0m", row, sh.desc);
    if (help) {
        putf("\n      \x1b[1mHELP\x1b[0m Left/Right=slider Up/Down=pitch a/d=yaw +/-=zoom\n");
        putf("      [ / ]=shape Space=auto c=color g=ghost v=shadow s=save h=help q=quit\n");
    }
}

static void flushFrame() {
    for (int row = 1; row < ROWS - 4; ++row) {
        putf("\x1b[%d;1H", row);
        int lr = -1, lg = -1, lb = -1;
        for (int col = 0; col < COLS; ++col) {
            Cell& c = cells[row * COLS + col];
            if (!c.on) { put(" "); continue; }
            if (c.r != lr || c.g != lg || c.b != lb) {
                putf("\x1b[38;2;%d;%d;%dm", c.r, c.g, c.b);
                lr = c.r; lg = c.g; lb = c.b;
            }
            put("\xe2\x96\x88");
        }
        put("\x1b[0m");
    }
    drawHud(SHAPES[shapeIdx]);
    LAST_FRAME = OUT;
    fwrite(OUT.data(), 1, OUT.size(), stdout);
    OUT.clear();
    fflush(stdout);
}

// ---------------------------------------------------------------- input
enum { KEY_NONE=0, KEY_UP=256, KEY_DOWN, KEY_LEFT, KEY_RIGHT };
static termios g_saved; static bool g_savedOk = false;
static void restoreTerm() { if (g_savedOk) { tcsetattr(STDIN_FILENO, TCSANOW, &g_saved); g_savedOk = false; } }
static void onSignal(int) { restoreTerm(); printf("\x1b[0m\x1b[%d;1H\n", ROWS); fflush(stdout); _exit(0); }
static void setRaw() {
    termios t; tcgetattr(STDIN_FILENO, &t);
    g_saved = t; g_savedOk = true;
    t.c_lflag &= ~(ICANON | ECHO); t.c_cc[VMIN] = 0; t.c_cc[VTIME] = 0;
    tcsetattr(STDIN_FILENO, TCSANOW, &t);
    fcntl(STDIN_FILENO, F_SETFL, O_NONBLOCK);
    atexit(restoreTerm);
}
static bool readKey(int& key) {
    unsigned char buf[64];
    ssize_t n = read(STDIN_FILENO, buf, sizeof buf);
    if (n <= 0) return false;
    key = KEY_NONE;
    for (ssize_t i = 0; i < n; ++i) {
        unsigned char c = buf[i];
        if (c == 27) {
            if (i + 2 < n && buf[i+1] == '[') {
                switch (buf[i+2]) {
                    case 'A': key = KEY_UP; i += 2; continue;
                    case 'B': key = KEY_DOWN; i += 2; continue;
                    case 'C': key = KEY_RIGHT; i += 2; continue;
                    case 'D': key = KEY_LEFT; i += 2; continue;
                }
            }
            continue;
        }
        key = c;
    }
    return true;
}

static void onSegv(int) {
    void* bt[64]; int n = backtrace(bt, 64);
    fprintf(stderr, "SEGV:\n");
    backtrace_symbols_fd(bt, n, 2);
    _exit(139);
}

// ---------------------------------------------------------------- main
int main() {
    signal(SIGINT, onSignal); signal(SIGTERM, onSignal); signal(SIGSEGV, onSegv);
    struct winsize ws;
    if (ioctl(STDOUT_FILENO, TIOCGWINSZ, &ws) == 0 && ws.ws_col > 20 && ws.ws_row > 10) {
        COLS = ws.ws_col; ROWS = ws.ws_row;
    }
    cells.assign(COLS * ROWS, {1e9f,0,0,0,false});
    setRaw();
    printf("\x1b[2J\x1b[H");

    while (true) {
        int key;
        while (readKey(key)) {
            switch (key) {
                case 'q': case 3: restoreTerm(); printf("\x1b[0m\x1b[%d;1H\n", ROWS); fflush(stdout); return 0;
                case KEY_LEFT:  wpos -= 0.05; break;
                case KEY_RIGHT: wpos += 0.05; break;
                case KEY_UP:    pitch += 0.08; break;
                case KEY_DOWN:  pitch -= 0.08; break;
                case 'a': yaw -= 0.1; break;
                case 'd': yaw += 0.1; break;
                case '+': case '=': zoom *= 1.1; break;
                case '-': case '_': zoom /= 1.1; break;
                case '[': shapeIdx = (shapeIdx + NSHAPES - 1) % NSHAPES; break;
                case ']': shapeIdx = (shapeIdx + 1) % NSHAPES; break;
                case ' ': playing = !playing; break;
                case 'c': colorMode = (colorMode + 1) % 4; break;
                case 'g': ghost = !ghost; break;
                case 'v': shadow = !shadow; break;
                case 'h': help = !help; break;
                case 's': { FILE* fp = fopen("frame.ansi", "wb"); if (fp) { fwrite(LAST_FRAME.data(),1,LAST_FRAME.size(),fp); fclose(fp);} break; }
                default: break;
            }
            if (wpos > 1) wpos = 1;
            if (wpos < -1) wpos = -1;
            if (pitch > 1.5) pitch = 1.5;
            if (pitch < -1.5) pitch = -1.5;
        }
        if (playing) { animT += 0.03; wpos = std::sin(animT) * 0.95; }

        resetCells();
        const Shape& sh = SHAPES[shapeIdx];
        if (shadow && sh.dim == 4) renderShadow(sh);
        if (ghost && sh.dim == 4) { renderSlice(sh, wpos - 0.15, 0.35); renderSlice(sh, wpos + 0.15, 0.35); }
        renderSlice(sh, wpos, 1.0);
        flushFrame();
        usleep(33000);
    }
}