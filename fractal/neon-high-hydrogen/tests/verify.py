#!/usr/bin/env python3
"""Standalone verification suite for Fractal Observatory."""

import http.server
import os
import re
import sys
import threading
import urllib.request

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

REQUIRED_FILES = [
    "index.html",
    "style.css",
    "js/bigfloat.js",
    "js/palettes.js",
    "js/formulas.js",
    "js/shader.js",
    "js/audio.js",
    "js/features.js",
    "js/app.js",
]

EXPECTED_SCRIPTS = [
    "js/bigfloat.js",
    "js/palettes.js",
    "js/formulas.js",
    "js/shader.js",
    "js/audio.js",
    "js/features.js",
    "js/app.js",
]

FEATURE_IDS = [
    # Stage & Canvases
    "stage",
    "fractal-canvas",
    "nebula-canvas",
    "orbit-canvas",
    # HUD
    "hud-top",
    "hud-formula",
    "hud-zoom",
    "hud-engine",
    "hud-prec",
    "hud-iter",
    "hud-fps",
    "hud-coords",
    # Julia Portal
    "julia-portal",
    "julia-coords",
    "btn-julia-close",
    "julia-canvas",
    "btn-julia-dive",
    # Quick Dock
    "quick-dock",
    "btn-autopilot",
    "btn-surprise",
    "btn-julia-portal",
    "btn-orbit",
    "btn-audio",
    "audio-scope",
    "btn-nebula",
    "btn-screenshot",
    "btn-record",
    "btn-reset",
    "btn-hide-hud",
    "btn-drawer-toggle",
    "btn-show-hud",
    # Formula Tab
    "inspector-drawer",
    "tab-formula",
    "preset-grid",
    "custom-expr",
    "btn-compile-custom",
    "custom-status",
    "param-p",
    "val-param-p",
    "max-iter",
    "val-max-iter",
    "auto-iter",
    "morph-formula",
    "morph-alpha",
    "val-morph-alpha",
    "morph-animate",
    "julia-mode",
    "julia-re-input",
    "julia-im-input",
    "btn-apply-julia",
    # Colors Tab
    "tab-colors",
    "palette-grid",
    "color-mode",
    "stripe-amt",
    "val-stripe-amt",
    "palette-scale",
    "cycle-speed",
    "custom-stops-panel",
    "stop-0",
    "stop-1",
    "stop-2",
    "stop-3",
    "stop-4",
    "cosine-panel",
    "cos-r-d",
    "cos-g-d",
    "cos-b-d",
    "cos-freq",
    # Novel Lab Tab
    "tab-novel",
    "sun-pad",
    "light-strength",
    "light-relief",
    "light-gloss",
    "light-auto",
    "trap-type",
    "trap-scale",
    "trap-rotate",
    "trap-blend",
    "warp-mode",
    "warp-param",
    "nebula-opacity",
    "nebula-blend",
    "btn-nebula-reset",
    "nebula-samples",
    "audio-scale",
    "audio-volume",
    "audio-tempo",
    # Cinema Tab
    "tab-cinema",
    "landmarks-list",
    "btn-kf-add",
    "btn-kf-play",
    "btn-kf-clear",
    "tour-duration",
    "kf-list",
    "btn-copy-url",
    "btn-export-4k",
    "btn-self-test",
    "self-test-output",
    "toast",
]


def read_text(rel_path):
    path = os.path.join(ROOT_DIR, rel_path)
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def check_required_files():
    for rel in REQUIRED_FILES:
        path = os.path.join(ROOT_DIR, rel)
        if not os.path.isfile(path):
            raise AssertionError(f"Missing required file: {rel}")
        if os.path.getsize(path) == 0:
            raise AssertionError(f"Required file is empty: {rel}")


def check_script_order(html):
    script_tags = re.findall(r"<script\b([^>]*)>", html, flags=re.IGNORECASE)
    found = []
    for attrs in script_tags:
        src_m = re.search(r'\bsrc\s*=\s*["\']([^"\']+)["\']', attrs, flags=re.IGNORECASE)
        if src_m:
            src = src_m.group(1)
            has_defer = bool(re.search(r"\bdefer\b", attrs, flags=re.IGNORECASE))
            if not has_defer:
                raise AssertionError(f"Script tag missing defer: {src}")
            found.append(src)
    if found != EXPECTED_SCRIPTS:
        raise AssertionError(f"Script load order mismatch.\nExpected: {EXPECTED_SCRIPTS}\nFound:    {found}")


def check_dom_ids(html, app_js):
    html_ids = set(re.findall(r'\bid\s*=\s*["\']([^"\']+)["\']', html))
    missing_features = [fid for fid in FEATURE_IDS if fid not in html_ids]
    if missing_features:
        raise AssertionError(f"Missing required feature IDs in index.html: {missing_features}")

    referenced_ids = set(re.findall(r'(?:document\.getElementById|getEl)\(\s*["\']([^"\']+)["\']\s*\)', app_js))
    missing_refs = sorted(rid for rid in referenced_ids if rid not in html_ids)
    if missing_refs:
        raise AssertionError(f"IDs referenced in js/app.js missing from index.html: {missing_refs}")

    for tab in ("formula", "colors", "novel", "cinema"):
        if f'data-tab="{tab}"' not in html and f"data-tab='{tab}'" not in html:
            raise AssertionError(f"Missing inspector tab button data-tab={tab}")


def check_js_syntax_and_modules(rel_path, src):
    """Verify balanced brackets/strings/templates/comments and zero ES import/export."""
    n = len(src)
    i = 0
    stack = []
    # Track template literal nesting: each entry is brace depth when `${` opened
    template_expr_depths = []
    in_regex_allowed = True

    def is_ident_char(ch):
        return ch.isalnum() or ch in ("_", "$")

    # Strip comments/strings for ES module keyword check
    code_tokens = []

    while i < n:
        ch = src[i]

        # Line comment
        if ch == "/" and i + 1 < n and src[i + 1] == "/":
            i += 2
            while i < n and src[i] != "\n":
                i += 1
            continue

        # Block comment
        if ch == "/" and i + 1 < n and src[i + 1] == "*":
            end = src.find("*/", i + 2)
            if end == -1:
                raise AssertionError(f"{rel_path}: Unterminated block comment at offset {i}")
            i = end + 2
            continue

        # Single or double quoted string
        if ch in ("'", '"'):
            quote = ch
            start = i
            i += 1
            while i < n:
                c = src[i]
                if c == "\\":
                    i += 2
                    continue
                if c == quote:
                    i += 1
                    break
                if c == "\n":
                    raise AssertionError(f"{rel_path}: Unterminated string literal at offset {start}")
                i += 1
            else:
                raise AssertionError(f"{rel_path}: Unterminated string literal at offset {start}")
            in_regex_allowed = False
            continue

        # Template literal
        if ch == "`":
            start = i
            i += 1
            while i < n:
                c = src[i]
                if c == "\\":
                    i += 2
                    continue
                if c == "`":
                    i += 1
                    break
                if c == "$" and i + 1 < n and src[i + 1] == "{":
                    stack.append("{")
                    template_expr_depths.append(len(stack))
                    i += 2
                    in_regex_allowed = True
                    break
                i += 1
            else:
                raise AssertionError(f"{rel_path}: Unterminated template literal at offset {start}")
            if i <= n and src[i - 1] == "`":
                in_regex_allowed = False
            continue

        # Regex literal
        if ch == "/" and in_regex_allowed:
            start = i
            i += 1
            in_class = False
            while i < n:
                c = src[i]
                if c == "\\":
                    i += 2
                    continue
                if c == "[":
                    in_class = True
                    i += 1
                    continue
                if c == "]" and in_class:
                    in_class = False
                    i += 1
                    continue
                if c == "/" and not in_class:
                    i += 1
                    while i < n and src[i].isalpha():
                        i += 1
                    break
                if c == "\n":
                    raise AssertionError(f"{rel_path}: Unterminated regex literal at offset {start}")
                i += 1
            else:
                raise AssertionError(f"{rel_path}: Unterminated regex literal at offset {start}")
            in_regex_allowed = False
            continue

        if ch in ("(", "[", "{"):
            stack.append(ch)
            i += 1
            in_regex_allowed = True
            continue

        if ch in (")", "]", "}"):
            expected = {"(": ")", "[": "]", "{": "}"}
            if not stack or expected[stack[-1]] != ch:
                raise AssertionError(f"{rel_path}: Unmatched closing '{ch}' at offset {i}")
            if ch == "}" and template_expr_depths and len(stack) == template_expr_depths[-1]:
                stack.pop()
                template_expr_depths.pop()
                i += 1
                # Resume scanning inside template literal
                start = i
                while i < n:
                    c = src[i]
                    if c == "\\":
                        i += 2
                        continue
                    if c == "`":
                        i += 1
                        in_regex_allowed = False
                        break
                    if c == "$" and i + 1 < n and src[i + 1] == "{":
                        stack.append("{")
                        template_expr_depths.append(len(stack))
                        i += 2
                        in_regex_allowed = True
                        break
                    i += 1
                else:
                    raise AssertionError(f"{rel_path}: Unterminated template literal after interpolation at {start}")
                continue
            stack.pop()
            i += 1
            in_regex_allowed = False
            continue

        if is_ident_char(ch) or ch.isdigit():
            start = i
            while i < n and (is_ident_char(src[i]) or src[i].isdigit()):
                i += 1
            word = src[start:i]
            code_tokens.append(word)
            in_regex_allowed = word in ("return", "throw", "case", "else", "typeof", "void", "delete", "in", "instanceof", "new")
            continue

        if not ch.isspace():
            if ch in (",", ";", ":", "=", "!", "&", "|", "?", "+", "-", "*", "%", "<", ">", "^", "~"):
                in_regex_allowed = True
            elif ch == ".":
                in_regex_allowed = False
        i += 1

    if stack:
        raise AssertionError(f"{rel_path}: Unclosed delimiters remaining: {stack}")

    # Check for ES module import/export statements outside strings/comments
    stripped_no_comments = re.sub(r"//[^\n]*|/\*[\s\S]*?\*/", "", src)
    for m in re.finditer(r"(?m)^[ \t]*(import|export)\b", stripped_no_comments):
        raise AssertionError(f"{rel_path}: Found forbidden ES module '{m.group(1)}' statement")


def check_shader_uniforms(shader_js):
    # Extract UNIFORM_NAMES array entries and u.u_* accesses
    arr_m = re.search(r"const UNIFORM_NAMES\s*=\s*\[([\s\S]*?)\];", shader_js)
    if not arr_m:
        raise AssertionError("Could not find UNIFORM_NAMES in js/shader.js")
    uniform_names = set(re.findall(r"'(u_[A-Za-z0-9_]+)'", arr_m.group(1)))
    accessed = set(re.findall(r"\bu\.(u_[A-Za-z0-9_]+)\b", shader_js))
    all_looked_up = uniform_names | accessed

    declared = set(re.findall(r"\buniform\s+\w+\s+(u_[A-Za-z0-9_]+)\s*;", shader_js))
    missing = sorted(u for u in all_looked_up if u not in declared)
    if missing:
        raise AssertionError(f"Uniforms looked up in js/shader.js missing from fragment shader: {missing}")


def check_http_serving():
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=ROOT_DIR, **kwargs)

        def log_message(self, format, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    try:
        paths = ["/", "/style.css"] + ["/" + s for s in EXPECTED_SCRIPTS]
        for p in paths:
            url = f"http://127.0.0.1:{port}{p}"
            with opener.open(url, timeout=5) as resp:
                if resp.status != 200:
                    raise AssertionError(f"HTTP {resp.status} for {p}")
                body = resp.read()
                if not body:
                    raise AssertionError(f"Empty HTTP body for {p}")
    finally:
        server.shutdown()
        server.server_close()


def main():
    checks = []
    html = ""
    app_js = ""
    shader_js = ""

    def run_check(label, fn):
        try:
            fn()
            print(f"[PASS] {label}")
            checks.append(True)
        except Exception as exc:
            print(f"[FAIL] {label}: {exc}", file=sys.stderr)
            checks.append(False)

    run_check("Required files exist and are non-empty", check_required_files)

    if os.path.isfile(os.path.join(ROOT_DIR, "index.html")):
        html = read_text("index.html")
    if os.path.isfile(os.path.join(ROOT_DIR, "js/app.js")):
        app_js = read_text("js/app.js")
    if os.path.isfile(os.path.join(ROOT_DIR, "js/shader.js")):
        shader_js = read_text("js/shader.js")

    run_check("Script tag order & defer attributes in index.html", lambda: check_script_order(html))
    run_check("All js/app.js DOM IDs & feature controls exist in index.html", lambda: check_dom_ids(html, app_js))

    for js_file in EXPECTED_SCRIPTS:
        run_check(
            f"JS syntax & zero ES import/export in {js_file}",
            (lambda p: lambda: check_js_syntax_and_modules(p, read_text(p)))(js_file),
        )

    run_check("Shader uniform lookups match fragment shader declarations", lambda: check_shader_uniforms(shader_js))
    run_check("Live HTTP serving test (200 OK & non-empty bodies)", check_http_serving)

    passed = sum(1 for c in checks if c)
    total = len(checks)
    print(f"\nVerification summary: {passed}/{total} checks passed.")
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
