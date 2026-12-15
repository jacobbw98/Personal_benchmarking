#!/usr/bin/env python3
"""Retry failed benchmark models: feed the prior failure back to omp so it fixes it, record attempts=2."""
import json, os, shutil, subprocess, sys, time
from datetime import datetime
from pathlib import Path
import urllib.request, urllib.error

BASE = Path("/home/jovn1234567890/benchmarks/hyperdim-2026-12-10")
STUDIO = "http://127.0.0.1:8090"
ROUTER = "http://127.0.0.1:8081"
OMP_MODEL = "local-router/local-primary"
PROMPT = ("Create a demo app in c++ that shows how higher dimensinal objects pass through 3 dimentional space. "
          "include 5 traditional shapes, and 10 higher dimensional shapes. Inlcude a slider to move the object "
          "thorugh the extra dimention. and incldue 10 novel features")
RESTORE_MODEL = "qwen4-35b-gsq-rco-iq3-xxs"

os.environ["NO_PROXY"] = "127.0.0.1,localhost"
os.environ["no_proxy"] = "127.0.0.1,localhost"
for k in ("NODE_EXTRA_CA_CERTS", "NODE_OPTIONS"):
    if os.environ.get(k, "").find("proxy_cert") >= 0 or k == "NODE_EXTRA_CA_CERTS":
        os.environ.pop(k, None)

def http(method, url, body=None, timeout=30):
    req = urllib.request.Request(url, method=method)
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, data, timeout=timeout) as r:
            return r.status, r.read().decode(errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="replace")
    except Exception as e:
        return -1, str(e)

def log(msg):
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}", flush=True)

def router_alias():
    code, text = http("GET", f"{ROUTER}/v1/models", timeout=15)
    try:
        ids = [m["id"] for m in json.loads(text).get("data", [])]
        return ids[0] if ids else None
    except Exception:
        return None

def wait_served(model_id, timeout=10800):
    t0 = time.time()
    last = ""
    while time.time() - t0 < timeout:
        st, body = http("GET", f"{STUDIO}/api/status", timeout=10)
        try:
            status = json.loads(body)
        except Exception:
            status = {}
        active = status.get("active_model_id")
        state = status.get("state")
        last = f"active={active} state={state}"
        if active == model_id and state != "offline":
            alias = router_alias()
            if alias:
                omp_model = OMP_MODEL if alias == "local-primary" else f"local-router/{alias}"
                code, text = http("POST", f"{ROUTER}/v1/chat/completions",
                                  {"model": alias, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 4},
                                  timeout=300)
                if code == 200:
                    return True, f"ready in {int(time.time()-t0)}s", omp_model
                last = f"serving but completion failed: {code} {text[:200]}"
            else:
                last = "serving but router exposes no aliases"
        time.sleep(10)
    return False, f"timeout: {last}", None

def build_fix_note(prev):
    """Construct the feedback telling omp what failed on attempt 1."""
    if not prev.get("serve_ok"):
        return ("NOTE: This is attempt 2. Your previous attempt failed to serve/run: "
                f"{prev.get('serve_note','unknown')}. Produce the complete C++ demo app and verify it builds.")
    note = (prev.get("build", {}) or {}).get("note", "")
    if not prev.get("build", {}).get("build_ok"):
        if note.startswith("no C++ sources"):
            return ("NOTE: This is attempt 2. Your previous attempt produced NO C++ source files, so nothing could be "
                    "built. Write the complete C++ demo app now (all source files), then build and verify it compiles "
                    "before finishing.")
        return ("NOTE: This is attempt 2. Your previous attempt produced C++ code but the build FAILED with this error:\n"
                f"{note[:500]}\n\nFix the problem so the project compiles and links cleanly. If you depend on a "
                "bundled library (e.g. raylib under deps/), make sure the build can find it — provide a correct "
                "CMakeLists.txt (or Makefile) with the right include/link paths, or restructure the code so the "
                "standard g++/cmake build succeeds. Verify the build before finishing.")
    return ""

def run_omp(workdir: Path, omp_model=OMP_MODEL, fix_note=""):
    t0 = time.time()
    autonomy = ("Work fully autonomously to completion. Never stop to ask for approval, confirmation, or feedback. "
                "Implement the complete task, create all files, build and verify it, and only finish when the app is done.")
    prompt = PROMPT + (("\n\n" + fix_note) if fix_note else "")
    cmd = ["omp", "--cwd", str(workdir), "-p", "--auto-approve",
           "--append-system-prompt", autonomy,
           "--model", omp_model, prompt]
    try:
        p = subprocess.run(cmd, cwd=str(workdir), capture_output=True, text=True)
        out, err, rc = p.stdout, p.stderr, p.returncode
    except subprocess.TimeoutExpired as e:
        out = (e.stdout or b"").decode(errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
        err = "driver timeout"
        rc = -1
    dur = time.time() - t0
    (workdir / "omp-run-retry.log").write_text(out)
    (workdir / "omp-run-retry.err").write_text(err)
    return rc, dur, out

def build_check(workdir: Path):
    srcs = sorted(p for p in workdir.rglob("*") if p.suffix in (".cpp", ".cc", ".cxx") and "build" not in p.parts)
    info = {"sources": [str(p.relative_to(workdir)) for p in srcs], "build_ok": False, "method": None, "note": ""}
    if not srcs:
        info["note"] = "no C++ sources produced"
        return info
    env = dict(os.environ)
    cml = workdir / "CMakeLists.txt"
    if cml.exists():
        b = workdir / "build"
        r1 = subprocess.run(["cmake", "-B", str(b), "-S", str(workdir)], cwd=workdir, capture_output=True, text=True, timeout=600, env=env)
        if r1.returncode == 0:
            r2 = subprocess.run(["cmake", "--build", str(b), "-j", "8"], cwd=workdir, capture_output=True, text=True, timeout=900, env=env)
            if r2.returncode == 0:
                info.update(build_ok=True, method="cmake")
                return info
            info["note"] = "cmake build failed: " + (r2.stdout + r2.stderr)[-400:]
        else:
            info["note"] = "cmake configure failed: " + (r1.stdout + r1.stderr)[-400:]
    pkgcfg = lambda name: subprocess.run(["pkg-config", f"--cflags", f"--libs", name], capture_output=True, text=True).stdout.strip() \
        if shutil.which("pkg-config") and subprocess.run(["pkg-config", "--exists", name]).returncode == 0 else ""
    variants = [
        ("sdl2", pkgcfg("sdl2")),
        ("glfw3", pkgcfg("glfw3")),
        ("raylib", pkgcfg("raylib")),
        ("gl-x11", "-lGL -lX11"),
        ("plain", ""),
    ]
    main_srcs = [str(p) for p in srcs]
    errs = []
    for name, flags in variants:
        try:
            r = subprocess.run(["g++", "-std=c++20", *main_srcs, "-o", str(workdir/"app-bench")] + flags.split(),
                               cwd=workdir, capture_output=True, text=True, timeout=900, env=env)
        except subprocess.TimeoutExpired:
            errs.append(f"{name}: timeout")
            continue
        if r.returncode == 0:
            info.update(build_ok=True, method=f"g++ {name}")
            return info
        errs.append(f"{name}: {r.stderr.strip()[-200:]}")
    info["note"] = " | ".join(errs)[:600]
    return info

def main():
    results = json.loads((BASE / "results.json").read_text())
    by_model = {r["model"]: r for r in results}
    failed = [r["model"] for r in results if not r.get("serve_ok") or not r.get("build", {}).get("build_ok")]
    if not failed:
        log("no failed models to retry")
        return
    log(f"retrying {len(failed)} failed models: {failed}")

    for mid in failed:
        prev = by_model[mid]
        fix_note = build_fix_note(prev)
        wd = BASE / mid
        wd.mkdir(parents=True, exist_ok=True)
        log(f"=== {mid}: retry starting model ===")
        t0 = time.time()
        code, text = http("POST", f"{STUDIO}/api/models/{mid}/start", timeout=60)
        log(f"start -> {code}")
        ok, why, omp_model = wait_served(mid, timeout=10800)
        load_s = round(time.time() - t0, 1)
        if not ok:
            log(f"{mid} retry FAILED to serve: {why}")
            prev.update({"serve_ok": False, "serve_note": why, "load_s": load_s, "attempts": 2})
            (BASE / "results.json").write_text(json.dumps(results, indent=2))
            continue
        log(f"{mid} served ({load_s}s, omp model={omp_model}). running omp retry...")
        rc, run_s, out = run_omp(wd, omp_model, fix_note)
        log(f"{mid} omp retry done rc={rc} in {round(run_s,1)}s")
        build = build_check(wd)
        files = [str(p.relative_to(wd)) for p in wd.rglob("*") if p.is_file() and p.suffix in (".cpp",".cc",".h",".hpp",".md",".txt","CMakeLists.txt") and "build" not in p.parts]
        loc = 0
        for f in wd.rglob("*"):
            if f.is_file() and f.suffix in (".cpp",".cc",".h",".hpp") and "build" not in f.parts:
                try: loc += sum(1 for _ in f.open(errors="replace"))
                except Exception: pass
        prev.update({
            "model": mid, "serve_ok": True, "load_s": load_s,
            "omp_rc": rc, "omp_run_s": round(run_s, 1),
            "out_chars": len(out), "cpp_loc": loc, "files": files,
            "build": build, "attempts": 2,
        })
        (BASE / "results.json").write_text(json.dumps(results, indent=2))
        log(f"{mid} retry recorded: build_ok={build['build_ok']} method={build['method']} attempts=2")

    # mark first-pass-only models as attempts=1
    for r in results:
        r.setdefault("attempts", 1)
    (BASE / "results.json").write_text(json.dumps(results, indent=2))

    log(f"restoring {RESTORE_MODEL}")
    http("POST", f"{STUDIO}/api/models/{RESTORE_MODEL}/start", timeout=60)
    ok, why, _ = wait_served(RESTORE_MODEL, timeout=1800)
    log(f"restore {'ok' if ok else 'FAILED: ' + why}")

    lines = ["# Hyperdimensional C++ Benchmark — 2026-12-10 (retry pass)", "", f"Prompt: `{PROMPT}`", "",
             "| Model | Serve | Load (s) | omp rc | Run (s) | Build | Method | C++ LoC | Attempts |",
             "|---|---|---|---|---|---|---|---|---|"]
    for r in results:
        att = r.get("attempts", 1)
        if r.get("serve_ok"):
            lines.append(f"| {r['model']} | ok | {r['load_s']} | {r['omp_rc']} | {r['omp_run_s']} | "
                         f"{'✅' if r['build']['build_ok'] else '❌'} | {r['build']['method'] or '-'} | {r['cpp_loc']} | {att} |")
        else:
            lines.append(f"| {r['model']} | ❌ {r.get('serve_note','')[:80]} | {r['load_s']} | - | - | - | - | - | {att} |")
    (BASE / "report.md").write_text("\n".join(lines) + "\n")
    log("DONE. report at " + str(BASE / "report.md"))

if __name__ == "__main__":
    main()