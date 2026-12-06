// Safe recursive-descent mathematical expression compiler -> GLSL ES 3.00.
// Never uses eval() or new Function().

export const CUSTOM_FORMULA_PRESETS = [
  { name: 'Cubic Nova-like', expr: 'z^3 - z + c' },
  { name: 'Complex Sine', expr: 'sin(z) + c' },
  { name: 'Gaussian Exp', expr: 'exp(z^2) + c' },
  { name: 'Conjugate Hybrid', expr: 'conj(z)^2 + c' },
  { name: 'Ship-Cubic', expr: 'abs(z)^3 + c' },
  { name: 'Rational Pole', expr: 'z^2 + c / (z + 0.35)' },
];

const FUNCTIONS = {
  sin: (x) => `csin(${x})`,
  cos: (x) => `ccos(${x})`,
  tan: (x) => `ctan(${x})`,
  sinh: (x) => `csinh(${x})`,
  cosh: (x) => `ccosh(${x})`,
  exp: (x) => `cexp(${x})`,
  log: (x) => `clog(${x})`,
  sqrt: (x) => `csqrt(${x})`,
  abs: (x) => `abs(${x})`,
  cabs: (x) => `vec2(length(${x}), 0.0)`,
  conj: (x) => `vec2((${x}).x, -(${x}).y)`,
  re: (x) => `vec2((${x}).x, 0.0)`,
  im: (x) => `vec2((${x}).y, 0.0)`,
  inv: (x) => `cdiv(vec2(1.0, 0.0), ${x})`,
  sq: (x) => `cmul(${x}, ${x})`,
};

function tokenize(src) {
  const tokens = [];
  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      const start = i;
      const slice = src.slice(i);
      const m = slice.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
      if (!m) {
        return { ok: false, error: `Malformed number at column ${start + 1}`, position: start };
      }
      const numVal = Number(m[0]);
      if (!Number.isFinite(numVal)) {
        return { ok: false, error: `Number out of range at column ${start + 1}`, position: start };
      }
      tokens.push({ type: 'num', value: m[0], numVal, pos: start });
      i += m[0].length;
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      const m = src.slice(i).match(/^[a-zA-Z_][a-zA-Z0-9_]*/);
      tokens.push({ type: 'ident', value: m[0].toLowerCase(), pos: start });
      i += m[0].length;
      continue;
    }

    if ('+-*/^()'.includes(ch)) {
      tokens.push({ type: ch, value: ch, pos: i });
      i++;
      continue;
    }

    return { ok: false, error: `Unexpected character "${ch}" at column ${i + 1}`, position: i };
  }

  tokens.push({ type: 'eof', value: '', pos: len });
  return { ok: true, tokens };
}

function formatFloat(n) {
  const s = String(n);
  return s.includes('.') || s.includes('e') || s.includes('E') ? s : `${s}.0`;
}

/**
 * Compile a complex expression string (in z, c, i, pi, e) into a GLSL ES 3.00 vec2 expression.
 * Returns { ok: true, glslExpr, normalized } or { ok: false, error, position }.
 */
export function compileFormulaToGLSL(expr) {
  const trimmed = String(expr ?? '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Expression cannot be empty.', position: 0 };
  }
  if (trimmed.length > 300) {
    return { ok: false, error: 'Expression exceeds 300 character limit.', position: 300 };
  }

  const lex = tokenize(trimmed);
  if (!lex.ok) return lex;
  const tokens = lex.tokens;

  let cursor = 0;
  let nodeCount = 0;

  const peek = () => tokens[cursor];
  const bump = () => tokens[cursor++];

  function guardNodes(pos) {
    nodeCount++;
    if (nodeCount > 128) {
      throw { error: 'Expression is too complex (max 128 operations).', position: pos };
    }
  }

  function parseExpr() {
    let left = parseTerm();
    while (peek().type === '+' || peek().type === '-') {
      const op = bump();
      guardNodes(op.pos);
      const right = parseTerm();
      left = {
        glsl: `(${left.glsl} ${op.type} ${right.glsl})`,
        norm: `(${left.norm} ${op.type} ${right.norm})`,
        intConst: null,
      };
    }
    return left;
  }

  function needsImplicitMul() {
    const t = peek();
    return t.type === 'ident' || t.type === '(';
  }

  function parseTerm() {
    let left = parsePower();
    while (true) {
      const t = peek();
      if (t.type === '*' || t.type === '/') {
        const op = bump();
        guardNodes(op.pos);
        const right = parsePower();
        left = op.type === '*'
          ? { glsl: `cmul(${left.glsl}, ${right.glsl})`, norm: `${left.norm}*${right.norm}`, intConst: null }
          : { glsl: `cdiv(${left.glsl}, ${right.glsl})`, norm: `${left.norm}/${right.norm}`, intConst: null };
      } else if (left.allowImplicit && needsImplicitMul()) {
        guardNodes(t.pos);
        const right = parsePower();
        left = { glsl: `cmul(${left.glsl}, ${right.glsl})`, norm: `${left.norm}*${right.norm}`, intConst: null };
      } else {
        break;
      }
    }
    return left;
  }

  function parsePower() {
    const base = parseUnary();
    if (peek().type === '^') {
      const op = bump();
      guardNodes(op.pos);
      const exp = parsePower(); // right-associative
      if (exp.intConst !== null && Number.isInteger(exp.intConst) && exp.intConst >= 0 && exp.intConst <= 8) {
        if (exp.intConst === 0) {
          return { glsl: 'vec2(1.0, 0.0)', norm: '1', intConst: 1 };
        }
        if (exp.intConst === 1) {
          return base;
        }
        if (exp.intConst === 2) {
          return { glsl: `cmul(${base.glsl}, ${base.glsl})`, norm: `${base.norm}^2`, intConst: null };
        }
        return {
          glsl: `cpow_int(${base.glsl}, ${exp.intConst})`,
          norm: `${base.norm}^${exp.intConst}`,
          intConst: null,
        };
      }
      return {
        glsl: `cpow(${base.glsl}, ${exp.glsl})`,
        norm: `${base.norm}^${exp.norm}`,
        intConst: null,
      };
    }
    return base;
  }

  function parseUnary() {
    if (peek().type === '+') {
      bump();
      return parseUnary();
    }
    if (peek().type === '-') {
      const op = bump();
      guardNodes(op.pos);
      const inner = parseUnary();
      return {
        glsl: `(-(${inner.glsl}))`,
        norm: `(-${inner.norm})`,
        intConst: inner.intConst !== null ? -inner.intConst : null,
      };
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const t = peek();
    guardNodes(t.pos);

    if (t.type === 'num') {
      bump();
      const intConst = Number.isInteger(t.numVal) ? t.numVal : null;
      return {
        glsl: `vec2(${formatFloat(t.numVal)}, 0.0)`,
        norm: t.value,
        intConst,
        allowImplicit: true,
      };
    }

    if (t.type === '(') {
      bump();
      const inner = parseExpr();
      if (peek().type !== ')') {
        throw { error: `Expected ")" at column ${peek().pos + 1}`, position: peek().pos };
      }
      bump();
      return {
        glsl: `(${inner.glsl})`,
        norm: `(${inner.norm})`,
        intConst: inner.intConst,
        allowImplicit: true,
      };
    }

    if (t.type === 'ident') {
      bump();
      const name = t.value;
      if (peek().type === '(') {
        const fn = FUNCTIONS[name];
        if (!fn) {
          throw { error: `Unknown function "${name}" at column ${t.pos + 1}`, position: t.pos };
        }
        bump(); // consume '('
        const arg = parseExpr();
        if (peek().type !== ')') {
          throw { error: `Expected ")" after ${name}(...) at column ${peek().pos + 1}`, position: peek().pos };
        }
        bump();
        return {
          glsl: fn(arg.glsl),
          norm: `${name}(${arg.norm})`,
          intConst: null,
        };
      }

      if (name === 'z') return { glsl: 'z', norm: 'z', intConst: null };
      if (name === 'c') return { glsl: 'c', norm: 'c', intConst: null };
      if (name === 'i') return { glsl: 'vec2(0.0, 1.0)', norm: 'i', intConst: null };
      if (name === 'pi') return { glsl: 'vec2(3.141592653589793, 0.0)', norm: 'pi', intConst: null };
      if (name === 'e') return { glsl: 'vec2(2.718281828459045, 0.0)', norm: 'e', intConst: null };

      throw { error: `Unknown identifier "${name}" at column ${t.pos + 1}`, position: t.pos };
    }

    throw { error: `Unexpected token "${t.value || 'end of input'}" at column ${t.pos + 1}`, position: t.pos };
  }

  try {
    const ast = parseExpr();
    if (peek().type !== 'eof') {
      return {
        ok: false,
        error: `Unexpected trailing "${peek().value}" at column ${peek().pos + 1}`,
        position: peek().pos,
      };
    }
    return {
      ok: true,
      glslExpr: ast.glsl,
      normalized: ast.norm,
    };
  } catch (err) {
    return {
      ok: false,
      error: err.error || 'Failed to parse expression.',
      position: err.position ?? 0,
    };
  }
}
