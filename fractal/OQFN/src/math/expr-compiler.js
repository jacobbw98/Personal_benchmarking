/**
 * Safe recursive-descent complex expression compiler.
 * Compiles mathematical expressions into both GLSL ES 3.00 (`vec2` complex math)
 * and fast JS evaluators without `eval()` or `new Function()`.
 */

export const CUSTOM_PRESETS = [
  {
    name: 'Mandelbrot',
    expr: 'z^2 + c',
    isConvergent: false,
    defaultCx: -0.5,
    defaultCy: 0,
    defaultZoom: 0,
    description: 'Classic quadratic escape-time fractal',
  },
  {
    name: 'Sine Fractal',
    expr: 'sin(z) + c',
    isConvergent: false,
    defaultCx: 0,
    defaultCy: 0,
    defaultZoom: -1.2,
    description: 'Transcendental trigonometric waves',
  },
  {
    name: 'Cosine Wave',
    expr: 'cos(z^2) + c',
    isConvergent: false,
    defaultCx: 0,
    defaultCy: 0,
    defaultZoom: -0.8,
    description: 'Hyperbolic cosine interference field',
  },
  {
    name: 'Cubic Parameter',
    expr: 'z^3 - p*z + c',
    isConvergent: false,
    defaultCx: 0,
    defaultCy: 0,
    defaultZoom: -0.4,
    description: 'Tunable cubic polynomial with parameter p',
  },
  {
    name: 'Exponential',
    expr: 'exp(z) + c',
    isConvergent: false,
    defaultCx: -0.8,
    defaultCy: 0,
    defaultZoom: -1.4,
    description: 'Cantor bouquets under exponential mapping',
  },
  {
    name: 'Tricorn',
    expr: 'conj(z)^2 + c',
    isConvergent: false,
    defaultCx: -0.3,
    defaultCy: 0,
    defaultZoom: -0.4,
    description: 'Anti-holomorphic Mandelbar set',
  },
  {
    name: 'Newton Cubic',
    expr: 'z - (z^3 - 1) / (3 * z^2)',
    isConvergent: true,
    defaultCx: 0,
    defaultCy: 0,
    defaultZoom: -0.3,
    description: 'Newton-Raphson root basins for z³ - 1 = 0',
  },
  {
    name: 'Nova Fractal',
    expr: 'z - p * (z^3 - 1) / (3 * z^2) + c',
    isConvergent: true,
    defaultCx: 0,
    defaultCy: 0,
    defaultZoom: -0.4,
    description: 'Relaxed Newton fractal perturbed by c and p',
  },
  {
    name: 'Magnet I',
    expr: '((z^2 + c - 1) / (2*z + c - 2))^2',
    isConvergent: false,
    defaultCx: 0.4,
    defaultCy: 0,
    defaultZoom: -1.2,
    description: 'Ising renormalization group fractal',
  },
];

export const GLSL_COMPLEX_HELPERS = /* glsl */ `
vec2 cadd(vec2 a, vec2 b) { return a + b; }
vec2 csub(vec2 a, vec2 b) { return a - b; }
vec2 cmul(vec2 a, vec2 b) {
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}
vec2 cdiv(vec2 a, vec2 b) {
  float d = dot(b, b);
  if (d < 1e-30) return vec2(1e12, 0.0);
  return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d;
}
vec2 cinv(vec2 a) {
  float d = dot(a, a);
  if (d < 1e-30) return vec2(1e12, 0.0);
  return vec2(a.x, -a.y) / d;
}
vec2 cconj(vec2 a) { return vec2(a.x, -a.y); }
vec2 cabs_comp(vec2 a) { return abs(a); }
vec2 cmag(vec2 a) { return vec2(length(a), 0.0); }
vec2 carg(vec2 a) { return vec2(atan(a.y, a.x), 0.0); }
vec2 cre(vec2 a) { return vec2(a.x, 0.0); }
vec2 cim(vec2 a) { return vec2(a.y, 0.0); }
vec2 cexp(vec2 a) {
  float ex = exp(clamp(a.x, -40.0, 40.0));
  return vec2(ex * cos(a.y), ex * sin(a.y));
}
vec2 clog(vec2 a) {
  float r2 = max(dot(a, a), 1e-30);
  return vec2(0.5 * log(r2), atan(a.y, a.x));
}
vec2 csqrt(vec2 a) {
  float r = length(a);
  if (r < 1e-30) return vec2(0.0);
  float re = sqrt(0.5 * (r + a.x));
  float im = sqrt(0.5 * max(0.0, r - a.x)) * (a.y >= 0.0 ? 1.0 : -1.0);
  return vec2(re, im);
}
vec2 csin(vec2 a) {
  float cy = clamp(a.y, -20.0, 20.0);
  return vec2(sin(a.x) * cosh(cy), cos(a.x) * sinh(cy));
}
vec2 ccos(vec2 a) {
  float cy = clamp(a.y, -20.0, 20.0);
  return vec2(cos(a.x) * cosh(cy), -sin(a.x) * sinh(cy));
}
vec2 ctan(vec2 a) {
  return cdiv(csin(a), ccos(a));
}
vec2 csinh(vec2 a) {
  float cx = clamp(a.x, -20.0, 20.0);
  return vec2(sinh(cx) * cos(a.y), cosh(cx) * sin(a.y));
}
vec2 ccosh(vec2 a) {
  float cx = clamp(a.x, -20.0, 20.0);
  return vec2(cosh(cx) * cos(a.y), sinh(cx) * sin(a.y));
}
vec2 ctanh(vec2 a) {
  return cdiv(csinh(a), ccosh(a));
}
vec2 cpow(vec2 a, vec2 b) {
  // Fast real-integer fast path when imaginary part of exponent is 0
  if (abs(b.y) < 1e-6) {
    if (abs(b.x - 2.0) < 1e-6) return cmul(a, a);
    if (abs(b.x - 3.0) < 1e-6) return cmul(cmul(a, a), a);
    if (abs(b.x - 4.0) < 1e-6) { vec2 a2 = cmul(a, a); return cmul(a2, a2); }
    if (abs(b.x) < 1e-6) return vec2(1.0, 0.0);
    if (abs(b.x - 1.0) < 1e-6) return a;
  }
  float r2 = dot(a, a);
  if (r2 < 1e-30) return vec2(0.0);
  float lr = 0.5 * log(r2);
  float th = atan(a.y, a.x);
  float mag = exp(clamp(b.x * lr - b.y * th, -40.0, 40.0));
  float ang = b.x * th + b.y * lr;
  return vec2(mag * cos(ang), mag * sin(ang));
}
`;

const FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'sinh', 'cosh', 'tanh',
  'exp', 'log', 'sqrt', 'abs', 'mag', 'arg',
  'conj', 're', 'im', 'inv',
]);

const CONSTANTS = {
  pi: Math.PI,
  e: Math.E,
};

function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const start = i;
      while (i < src.length && /[0-9.]/.test(src[i])) i++;
      if (i < src.length && (src[i] === 'e' || src[i] === 'E') && /[0-9+-]/.test(src[i + 1] || '')) {
        i++;
        if (src[i] === '+' || src[i] === '-') i++;
        while (i < src.length && /[0-9]/.test(src[i])) i++;
      }
      const numStr = src.slice(start, i);
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error(`Invalid number "${numStr}"`);
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) i++;
      const ident = src.slice(start, i).toLowerCase();
      tokens.push({ type: 'ident', value: ident });
      continue;
    }
    if ('+-*/^()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" at position ${i + 1}`);
  }

  // Insert implicit multiplication where appropriate:
  // (num | ident-non-func | ')') followed by (num | ident | '(')
  const out = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    out.push(cur);
    const next = tokens[k + 1];
    if (!next) continue;
    const curEndsAtom =
      cur.type === 'num' ||
      cur.value === ')' ||
      (cur.type === 'ident' && !(FUNCTIONS.has(cur.value) && next.value === '('));
    const nextStartsAtom =
      next.type === 'num' ||
      next.type === 'ident' ||
      next.value === '(';
    if (curEndsAtom && nextStartsAtom) {
      out.push({ type: 'op', value: '*' });
    }
  }
  return out;
}

function parseAST(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseAdd() {
    let left = parseMul();
    while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMul();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  }

  function parseMul() {
    let left = parseUnary();
    while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parseUnary();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  }

  function parseUnary() {
    if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const arg = parseUnary();
      return op === '-' ? { kind: 'neg', arg } : arg;
    }
    return parsePow();
  }

  function parsePow() {
    const base = parsePrimary();
    if (peek() && peek().type === 'op' && peek().value === '^') {
      consume();
      const exp = parseUnary();
      return { kind: 'bin', op: '^', left: base, right: exp };
    }
    return base;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.type === 'num') {
      consume();
      return { kind: 'num', value: tok.value };
    }
    if (tok.value === '(') {
      consume();
      const inner = parseAdd();
      if (!peek() || peek().value !== ')') throw new Error('Missing closing ")"');
      consume();
      return inner;
    }
    if (tok.type === 'ident') {
      consume();
      const name = tok.value;
      if (FUNCTIONS.has(name)) {
        if (!peek() || peek().value !== '(') {
          throw new Error(`Function "${name}" requires parentheses, e.g. ${name}(z)`);
        }
        consume();
        const arg = parseAdd();
        if (!peek() || peek().value !== ')') throw new Error(`Missing ")" after ${name}(...)`);
        consume();
        return { kind: 'call', fn: name, arg };
      }
      if (name === 'z' || name === 'c' || name === 'i' || name === 'p') {
        return { kind: 'var', name };
      }
      if (name in CONSTANTS) {
        return { kind: 'num', value: CONSTANTS[name] };
      }
      throw new Error(`Unknown identifier "${name}". Allowed: z, c, i, p, pi, e, and complex functions.`);
    }
    throw new Error(`Unexpected token "${tok.value}"`);
  }

  const ast = parseAdd();
  if (pos < tokens.length) {
    throw new Error(`Unexpected token "${tokens[pos].value}"`);
  }
  return ast;
}

function fmtFloat(n) {
  const s = Number(n).toString();
  return s.includes('.') || s.includes('e') || s.includes('E') ? s : `${s}.0`;
}

function astToGLSL(node) {
  switch (node.kind) {
    case 'num':
      return `vec2(${fmtFloat(node.value)}, 0.0)`;
    case 'var':
      if (node.name === 'z') return 'z';
      if (node.name === 'c') return 'c';
      if (node.name === 'i') return 'vec2(0.0, 1.0)';
      if (node.name === 'p') return 'vec2(uParamP, 0.0)';
      break;
    case 'neg':
      return `(-(${astToGLSL(node.arg)}))`;
    case 'bin': {
      const l = astToGLSL(node.left);
      const r = astToGLSL(node.right);
      if (node.op === '+') return `(${l} + ${r})`;
      if (node.op === '-') return `(${l} - ${r})`;
      if (node.op === '*') return `cmul(${l}, ${r})`;
      if (node.op === '/') return `cdiv(${l}, ${r})`;
      if (node.op === '^') return `cpow(${l}, ${r})`;
      break;
    }
    case 'call': {
      const a = astToGLSL(node.arg);
      if (node.fn === 'abs') return `cabs_comp(${a})`;
      return `c${node.fn}(${a})`;
    }
  }
  throw new Error(`Unsupported AST node: ${node.kind}`);
}

function evalAST(node, zr, zi, cr, ci, p) {
  switch (node.kind) {
    case 'num':
      return [node.value, 0];
    case 'var':
      if (node.name === 'z') return [zr, zi];
      if (node.name === 'c') return [cr, ci];
      if (node.name === 'i') return [0, 1];
      if (node.name === 'p') return [p, 0];
      return [0, 0];
    case 'neg': {
      const [x, y] = evalAST(node.arg, zr, zi, cr, ci, p);
      return [-x, -y];
    }
    case 'bin': {
      const [ax, ay] = evalAST(node.left, zr, zi, cr, ci, p);
      const [bx, by] = evalAST(node.right, zr, zi, cr, ci, p);
      if (node.op === '+') return [ax + bx, ay + by];
      if (node.op === '-') return [ax - bx, ay - by];
      if (node.op === '*') return [ax * bx - ay * by, ax * by + ay * bx];
      if (node.op === '/') {
        const d = bx * bx + by * by;
        if (d < 1e-30) return [1e12, 0];
        return [(ax * bx + ay * by) / d, (ay * bx - ax * by) / d];
      }
      if (node.op === '^') {
        if (Math.abs(by) < 1e-12 && Number.isInteger(bx) && bx >= 0 && bx <= 6) {
          let rx = 1, ry = 0;
          for (let k = 0; k < bx; k++) {
            const nx = rx * ax - ry * ay;
            const ny = rx * ay + ry * ax;
            rx = nx; ry = ny;
          }
          return [rx, ry];
        }
        const r2 = ax * ax + ay * ay;
        if (r2 < 1e-30) return [0, 0];
        const lr = 0.5 * Math.log(r2);
        const th = Math.atan2(ay, ax);
        const mag = Math.exp(Math.max(-40, Math.min(40, bx * lr - by * th)));
        const ang = bx * th + by * lr;
        return [mag * Math.cos(ang), mag * Math.sin(ang)];
      }
      return [0, 0];
    }
    case 'call': {
      const [x, y] = evalAST(node.arg, zr, zi, cr, ci, p);
      switch (node.fn) {
        case 'conj': return [x, -y];
        case 'abs': return [Math.abs(x), Math.abs(y)];
        case 'mag': return [Math.hypot(x, y), 0];
        case 'arg': return [Math.atan2(y, x), 0];
        case 're': return [x, 0];
        case 'im': return [y, 0];
        case 'inv': {
          const d = x * x + y * y;
          return d < 1e-30 ? [1e12, 0] : [x / d, -y / d];
        }
        case 'exp': {
          const ex = Math.exp(Math.max(-40, Math.min(40, x)));
          return [ex * Math.cos(y), ex * Math.sin(y)];
        }
        case 'log': {
          const r2 = Math.max(x * x + y * y, 1e-30);
          return [0.5 * Math.log(r2), Math.atan2(y, x)];
        }
        case 'sqrt': {
          const r = Math.hypot(x, y);
          if (r < 1e-30) return [0, 0];
          return [
            Math.sqrt(0.5 * (r + x)),
            Math.sqrt(0.5 * Math.max(0, r - x)) * (y >= 0 ? 1 : -1),
          ];
        }
        case 'sin': {
          const cy = Math.max(-20, Math.min(20, y));
          return [Math.sin(x) * Math.cosh(cy), Math.cos(x) * Math.sinh(cy)];
        }
        case 'cos': {
          const cy = Math.max(-20, Math.min(20, y));
          return [Math.cos(x) * Math.cosh(cy), -Math.sin(x) * Math.sinh(cy)];
        }
        case 'tan': {
          const [sx, sy] = evalAST({ kind: 'call', fn: 'sin', arg: node.arg }, zr, zi, cr, ci, p);
          const [cx, cy] = evalAST({ kind: 'call', fn: 'cos', arg: node.arg }, zr, zi, cr, ci, p);
          const d = cx * cx + cy * cy;
          return d < 1e-30 ? [1e12, 0] : [(sx * cx + sy * cy) / d, (sy * cx - sx * cy) / d];
        }
        case 'sinh': {
          const cx = Math.max(-20, Math.min(20, x));
          return [Math.sinh(cx) * Math.cos(y), Math.cosh(cx) * Math.sin(y)];
        }
        case 'cosh': {
          const cx = Math.max(-20, Math.min(20, x));
          return [Math.cosh(cx) * Math.cos(y), Math.sinh(cx) * Math.sin(y)];
        }
        case 'tanh': {
          const cx = Math.max(-20, Math.min(20, x));
          const sx = Math.sinh(cx) * Math.cos(y);
          const sy = Math.cosh(cx) * Math.sin(y);
          const kx = Math.cosh(cx) * Math.cos(y);
          const ky = Math.sinh(cx) * Math.sin(y);
          const d = kx * kx + ky * ky;
          return d < 1e-30 ? [1e12, 0] : [(sx * kx + sy * ky) / d, (sy * kx - sx * ky) / d];
        }
      }
      return [0, 0];
    }
  }
  return [0, 0];
}

/**
 * Compile a complex formula string into GLSL + JS evaluator.
 * @param {string} src
 * @returns {{ ok: boolean, glsl?: string, evaluate?: (zr:number, zi:number, cr:number, ci:number, p?:number)=>[number,number], powerHint?: number, error?: string }}
 */
export function compileExpression(src) {
  try {
    const trimmed = String(src || '').trim();
    if (!trimmed) return { ok: false, error: 'Expression cannot be empty' };
    const tokens = tokenize(trimmed);
    const ast = parseAST(tokens);
    const glsl = astToGLSL(ast);
    const evaluate = (zr, zi, cr, ci, p = 1.0) => evalAST(ast, zr, zi, cr, ci, p);
    // Estimate polynomial degree for smooth coloring hint
    let powerHint = 2;
    if (ast.kind === 'bin' && ast.op === '^' && ast.right.kind === 'num' && ast.right.value > 1) {
      powerHint = ast.right.value;
    }
    return { ok: true, glsl, evaluate, powerHint };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
