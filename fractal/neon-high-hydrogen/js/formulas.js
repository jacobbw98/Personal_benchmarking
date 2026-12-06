(function (global) {
  'use strict';

  const FractalApp = (global.FractalApp = global.FractalApp || {});

  // ---------------------------------------------------------------------------
  // Complex arithmetic helpers for JS evaluation
  // ---------------------------------------------------------------------------
  function cMul(ar, ai, br, bi) {
    return [ar * br - ai * bi, ar * bi + ai * br];
  }

  function cDiv(ar, ai, br, bi) {
    const d = br * br + bi * bi;
    if (d < 1e-30) return [0, 0];
    return [(ar * br + ai * bi) / d, (ai * br - ar * bi) / d];
  }

  function cInv(ar, ai) {
    const d = ar * ar + ai * ai;
    if (d < 1e-30) return [0, 0];
    return [ar / d, -ai / d];
  }

  function cExp(ar, ai) {
    const clamped = Math.max(-80, Math.min(80, ar));
    const ex = Math.exp(clamped);
    return [ex * Math.cos(ai), ex * Math.sin(ai)];
  }

  function cLog(ar, ai) {
    const r = Math.max(Math.hypot(ar, ai), 1e-30);
    return [Math.log(r), Math.atan2(ai, ar)];
  }

  function cPow(ar, ai, br, bi) {
    if (ar === 0 && ai === 0) {
      return br === 0 && bi === 0 ? [1, 0] : [0, 0];
    }
    if (bi === 0) {
      if (br === 0) return [1, 0];
      if (br === 1) return [ar, ai];
      if (br === 2) return [ar * ar - ai * ai, 2 * ar * ai];
      if (br === 3) {
        return [
          ar * ar * ar - 3 * ar * ai * ai,
          3 * ar * ar * ai - ai * ai * ai,
        ];
      }
      if (br === 4) {
        const x2 = ar * ar;
        const y2 = ai * ai;
        return [x2 * x2 - 6 * x2 * y2 + y2 * y2, 4 * ar * ai * (x2 - y2)];
      }
    }
    const [lr, li] = cLog(ar, ai);
    const [pr, pi] = cMul(br, bi, lr, li);
    return cExp(pr, pi);
  }

  function cSin(ar, ai) {
    const cy = Math.max(-40, Math.min(40, ai));
    return [Math.sin(ar) * Math.cosh(cy), Math.cos(ar) * Math.sinh(cy)];
  }

  function cCos(ar, ai) {
    const cy = Math.max(-40, Math.min(40, ai));
    return [Math.cos(ar) * Math.cosh(cy), -Math.sin(ar) * Math.sinh(cy)];
  }

  function cTan(ar, ai) {
    const [sr, si] = cSin(ar, ai);
    const [cr, ci] = cCos(ar, ai);
    return cDiv(sr, si, cr, ci);
  }

  function cSinh(ar, ai) {
    const cx = Math.max(-40, Math.min(40, ar));
    return [Math.sinh(cx) * Math.cos(ai), Math.cosh(cx) * Math.sin(ai)];
  }

  function cCosh(ar, ai) {
    const cx = Math.max(-40, Math.min(40, ar));
    return [Math.cosh(cx) * Math.cos(ai), Math.sinh(cx) * Math.sin(ai)];
  }

  function cTanh(ar, ai) {
    const [sr, si] = cSinh(ar, ai);
    const [cr, ci] = cCosh(ar, ai);
    return cDiv(sr, si, cr, ci);
  }

  function cSqrt(ar, ai) {
    const r = Math.hypot(ar, ai);
    if (r === 0) return [0, 0];
    const t = Math.sqrt(0.5 * (r + Math.abs(ar)));
    if (ar >= 0) return [t, ai / (2 * t)];
    return [Math.abs(ai) / (2 * t), ai >= 0 ? t : -t];
  }

  // ---------------------------------------------------------------------------
  // Built-in presets (10 presets + custom)
  // ---------------------------------------------------------------------------
  const PRESET_LIST = [
    {
      id: 'mandelbrot',
      name: 'Mandelbrot',
      formula: 'z^2 + c',
      perturbation: true,
      usesPrevZ: false,
      convergent: false,
      defaultCenter: [-0.5, 0],
      defaultZoom: 1,
      defaultParam: 0,
      defaultBailout: 16,
      degree: 2,
    },
    {
      id: 'burning_ship',
      name: 'Burning Ship',
      formula: 'abs(z)^2 + c',
      perturbation: true,
      usesPrevZ: false,
      convergent: false,
      defaultCenter: [-0.4, -0.5],
      defaultZoom: 0.9,
      defaultParam: 0,
      defaultBailout: 16,
      degree: 2,
    },
    {
      id: 'tricorn',
      name: 'Tricorn (Mandelbar)',
      formula: 'conj(z)^2 + c',
      perturbation: true,
      usesPrevZ: false,
      convergent: false,
      defaultCenter: [-0.3, 0],
      defaultZoom: 0.9,
      defaultParam: 0,
      defaultBailout: 16,
      degree: 2,
    },
    {
      id: 'multibrot3',
      name: 'Multibrot (d=3)',
      formula: 'z^3 + c',
      perturbation: true,
      usesPrevZ: false,
      convergent: false,
      defaultCenter: [0, 0],
      defaultZoom: 1,
      defaultParam: 0,
      defaultBailout: 16,
      degree: 3,
    },
    {
      id: 'multibrot4',
      name: 'Multibrot (d=4)',
      formula: 'z^4 + c',
      perturbation: true,
      usesPrevZ: false,
      convergent: false,
      defaultCenter: [0, 0],
      defaultZoom: 1,
      defaultParam: 0,
      defaultBailout: 16,
      degree: 4,
    },
    {
      id: 'celtic',
      name: 'Celtic Mandelbrot',
      formula: '(abs(re(z^2)) + i*im(z^2)) + c',
      perturbation: true,
      usesPrevZ: false,
      convergent: false,
      defaultCenter: [-0.4, 0],
      defaultZoom: 0.95,
      defaultParam: 0,
      defaultBailout: 16,
      degree: 2,
    },
    {
      id: 'buffalo',
      name: 'Buffalo',
      formula: 'abs(z^2) + c',
      perturbation: true,
      usesPrevZ: false,
      convergent: false,
      defaultCenter: [-0.3, -0.3],
      defaultZoom: 0.95,
      defaultParam: 0,
      defaultBailout: 16,
      degree: 2,
    },
    {
      id: 'phoenix',
      name: 'Phoenix',
      formula: 'z^2 + c + p*z_prev',
      perturbation: false,
      usesPrevZ: true,
      convergent: false,
      defaultCenter: [0, 0],
      defaultZoom: 1,
      defaultParam: -0.5,
      defaultBailout: 16,
      degree: 2,
    },
    {
      id: 'newton',
      name: 'Newton (z^3 - 1)',
      formula: 'z - p*(z^3 - 1)/(3*z^2)',
      perturbation: false,
      usesPrevZ: false,
      convergent: true,
      defaultCenter: [0, 0],
      defaultZoom: 0.85,
      defaultParam: 1,
      defaultBailout: 16,
      degree: 2,
    },
    {
      id: 'nova',
      name: 'Nova',
      formula: 'z - (z^3 - 1)/(3*z^2) + c',
      perturbation: false,
      usesPrevZ: false,
      convergent: false,
      defaultCenter: [-0.2, 0],
      defaultZoom: 0.85,
      defaultParam: 0,
      defaultBailout: 16,
      degree: 2,
    },
    {
      id: 'custom',
      name: 'Custom Formula',
      formula: 'z^2 + c',
      perturbation: false,
      usesPrevZ: false,
      convergent: false,
      defaultCenter: [-0.5, 0],
      defaultZoom: 1,
      defaultParam: 0,
      defaultBailout: 16,
      degree: 2,
    },
  ];

  const PRESETS = Object.create(null);
  for (let i = 0; i < PRESET_LIST.length; i++) {
    PRESETS[PRESET_LIST[i].id] = PRESET_LIST[i];
  }

  function getPreset(id) {
    if (typeof id === 'string' && Object.prototype.hasOwnProperty.call(PRESETS, id)) {
      return PRESETS[id];
    }
    return null;
  }

  function getPresetList() {
    return PRESET_LIST.slice();
  }

  // ---------------------------------------------------------------------------
  // Tokenizer & Recursive-Descent Parser for Custom Complex Formulas
  // ---------------------------------------------------------------------------
  const FUNCTIONS = {
    sin: true,
    cos: true,
    tan: true,
    sinh: true,
    cosh: true,
    tanh: true,
    exp: true,
    log: true,
    ln: true,
    sqrt: true,
    abs: true,
    mag: true,
    conj: true,
    re: true,
    im: true,
    arg: true,
    inv: true,
  };

  const CONSTANTS = {
    i: true,
    pi: true,
    e: true,
  };

  const VARIABLES = {
    z: true,
    c: true,
    p: true,
    t: true,
  };

  function tokenize(input) {
    const tokens = [];
    const len = input.length;
    let idx = 0;

    while (idx < len) {
      const ch = input[idx];

      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        idx++;
        continue;
      }

      // Number literal: digits or leading dot followed by digits
      if (
        (ch >= '0' && ch <= '9') ||
        (ch === '.' && idx + 1 < len && input[idx + 1] >= '0' && input[idx + 1] <= '9')
      ) {
        const start = idx;
        let seenDot = false;
        while (idx < len) {
          const c = input[idx];
          if (c >= '0' && c <= '9') {
            idx++;
          } else if (c === '.' && !seenDot) {
            seenDot = true;
            idx++;
          } else {
            break;
          }
        }
        // Only treat 'e'/'E' as scientific exponent if followed by optional +- and digits
        if (idx < len && (input[idx] === 'e' || input[idx] === 'E')) {
          let look = idx + 1;
          if (look < len && (input[look] === '+' || input[look] === '-')) {
            look++;
          }
          if (look < len && input[look] >= '0' && input[look] <= '9') {
            idx = look;
            while (idx < len && input[idx] >= '0' && input[idx] <= '9') {
              idx++;
            }
          }
        }
        const raw = input.slice(start, idx);
        const val = Number(raw);
        if (!Number.isFinite(val)) {
          return { ok: false, error: 'Invalid number "' + raw + '" at position ' + start };
        }
        tokens.push({ type: 'NUMBER', value: val, pos: start });
        continue;
      }

      // Identifier (variable, constant, function)
      if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
        const start = idx;
        idx++;
        while (idx < len) {
          const c = input[idx];
          if (
            (c >= 'a' && c <= 'z') ||
            (c >= 'A' && c <= 'Z') ||
            (c >= '0' && c <= '9') ||
            c === '_'
          ) {
            idx++;
          } else {
            break;
          }
        }
        const raw = input.slice(start, idx);
        const name = raw.toLowerCase();
        if (!FUNCTIONS[name] && !CONSTANTS[name] && !VARIABLES[name]) {
          return { ok: false, error: 'Unknown identifier "' + raw + '" at position ' + start };
        }
        tokens.push({ type: 'IDENT', value: name, raw: raw, pos: start });
        continue;
      }

      // Operators and punctuation
      if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
        tokens.push({ type: 'OP', value: ch, pos: idx });
        idx++;
        continue;
      }

      if (ch === '(') {
        tokens.push({ type: 'LPAREN', value: '(', pos: idx });
        idx++;
        continue;
      }

      if (ch === ')') {
        tokens.push({ type: 'RPAREN', value: ')', pos: idx });
        idx++;
        continue;
      }

      if (ch === ',') {
        tokens.push({ type: 'COMMA', value: ',', pos: idx });
        idx++;
        continue;
      }

      return { ok: false, error: 'Unexpected character "' + ch + '" at position ' + idx };
    }

    return { ok: true, tokens: tokens };
  }

  function insertImplicitMultiplication(tokens) {
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const curr = tokens[i];
      if (i > 0) {
        const prev = tokens[i - 1];
        const prevIsValueEnd =
          prev.type === 'NUMBER' ||
          prev.type === 'RPAREN' ||
          (prev.type === 'IDENT' && !FUNCTIONS[prev.value]);
        const currIsValueStart =
          curr.type === 'NUMBER' ||
          curr.type === 'LPAREN' ||
          curr.type === 'IDENT';

        if (prevIsValueEnd && currIsValueStart) {
          // Special case: IDENT followed by IDENT or LPAREN when prev is not a function
          out.push({ type: 'OP', value: '*', pos: curr.pos, implicit: true });
        }
      }
      out.push(curr);
    }
    return out;
  }

  function parseExpressionTokens(tokens) {
    let pos = 0;

    function peek() {
      return pos < tokens.length ? tokens[pos] : null;
    }

    function consume() {
      return tokens[pos++];
    }

    function parseAddSub() {
      let left = parseMulDiv();
      while (true) {
        const tok = peek();
        if (tok && tok.type === 'OP' && (tok.value === '+' || tok.value === '-')) {
          consume();
          const right = parseMulDiv();
          left = { type: 'BINOP', op: tok.value, left: left, right: right };
        } else {
          break;
        }
      }
      return left;
    }

    function parseMulDiv() {
      let left = parseUnary();
      while (true) {
        const tok = peek();
        if (tok && tok.type === 'OP' && (tok.value === '*' || tok.value === '/')) {
          consume();
          const right = parseUnary();
          left = { type: 'BINOP', op: tok.value, left: left, right: right };
        } else {
          break;
        }
      }
      return left;
    }

    function parseUnary() {
      const tok = peek();
      if (tok && tok.type === 'OP' && (tok.value === '-' || tok.value === '+')) {
        consume();
        const operand = parseUnary();
        if (tok.value === '+') return operand;
        return { type: 'UNARY', op: '-', arg: operand };
      }
      return parsePower();
    }

    function parsePower() {
      const base = parsePrimary();
      const tok = peek();
      if (tok && tok.type === 'OP' && tok.value === '^') {
        consume();
        // Right-associative; allows unary exponent like z^-2
        const exponent = parseUnary();
        return { type: 'BINOP', op: '^', left: base, right: exponent };
      }
      return base;
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) {
        throw new Error('Unexpected end of expression');
      }

      if (tok.type === 'NUMBER') {
        consume();
        return { type: 'NUMBER', value: tok.value };
      }

      if (tok.type === 'IDENT') {
        consume();
        if (FUNCTIONS[tok.value]) {
          const open = peek();
          if (!open || open.type !== 'LPAREN') {
            throw new Error('Expected "(" after function "' + tok.value + '" at position ' + tok.pos);
          }
          consume(); // '('
          const closeCheck = peek();
          if (closeCheck && closeCheck.type === 'RPAREN') {
            throw new Error('Function "' + tok.value + '" expects 1 argument at position ' + tok.pos);
          }
          const arg = parseAddSub();
          const next = peek();
          if (next && next.type === 'COMMA') {
            throw new Error('Function "' + tok.value + '" expects 1 argument at position ' + next.pos);
          }
          if (!next || next.type !== 'RPAREN') {
            throw new Error('Missing closing ")" for function "' + tok.value + '"');
          }
          consume(); // ')'
          return { type: 'CALL', fn: tok.value, arg: arg };
        }
        if (CONSTANTS[tok.value]) {
          return { type: 'CONST', name: tok.value };
        }
        return { type: 'VAR', name: tok.value };
      }

      if (tok.type === 'LPAREN') {
        consume();
        const expr = parseAddSub();
        const close = peek();
        if (!close || close.type !== 'RPAREN') {
          throw new Error('Missing closing ")" for "(" at position ' + tok.pos);
        }
        consume();
        return expr;
      }

      throw new Error('Unexpected token "' + tok.value + '" at position ' + tok.pos);
    }

    const ast = parseAddSub();
    if (pos < tokens.length) {
      const rem = tokens[pos];
      throw new Error('Unexpected token "' + rem.value + '" at position ' + rem.pos);
    }
    return ast;
  }

  function formatGlslFloat(n) {
    if (n === 0) return '0.0';
    let s = String(n);
    if (s.indexOf('.') === -1 && s.indexOf('e') === -1 && s.indexOf('E') === -1) {
      s += '.0';
    }
    return s;
  }

  function astToGLSL(node) {
    switch (node.type) {
      case 'NUMBER':
        return 'vec2(' + formatGlslFloat(node.value) + ', 0.0)';
      case 'CONST':
        if (node.name === 'i') return 'vec2(0.0, 1.0)';
        if (node.name === 'pi') return 'vec2(3.141592653589793, 0.0)';
        return 'vec2(2.718281828459045, 0.0)';
      case 'VAR':
        if (node.name === 'z') return 'z';
        if (node.name === 'c') return 'c';
        if (node.name === 'p') return 'vec2(u_param, 0.0)';
        return 'vec2(u_time, 0.0)';
      case 'UNARY':
        return '(-(' + astToGLSL(node.arg) + '))';
      case 'BINOP': {
        const l = astToGLSL(node.left);
        const r = astToGLSL(node.right);
        if (node.op === '+') return '(' + l + ' + ' + r + ')';
        if (node.op === '-') return '(' + l + ' - ' + r + ')';
        if (node.op === '*') return 'cmul(' + l + ', ' + r + ')';
        if (node.op === '/') return 'cdiv(' + l + ', ' + r + ')';
        return 'cpow(' + l + ', ' + r + ')';
      }
      case 'CALL': {
        const a = astToGLSL(node.arg);
        switch (node.fn) {
          case 'sin':
            return 'csin(' + a + ')';
          case 'cos':
            return 'ccos(' + a + ')';
          case 'tan':
            return 'ctan(' + a + ')';
          case 'sinh':
            return 'csinh(' + a + ')';
          case 'cosh':
            return 'ccosh(' + a + ')';
          case 'tanh':
            return 'ctanh(' + a + ')';
          case 'exp':
            return 'cexp(' + a + ')';
          case 'log':
          case 'ln':
            return 'clog(' + a + ')';
          case 'sqrt':
            return 'csqrt(' + a + ')';
          case 'abs':
            return 'cabs_comp(' + a + ')';
          case 'mag':
            return 'cmag(' + a + ')';
          case 'conj':
            return 'cconj(' + a + ')';
          case 're':
            return 'vec2((' + a + ').x, 0.0)';
          case 'im':
            return 'vec2((' + a + ').y, 0.0)';
          case 'arg':
            return 'carg(' + a + ')';
          case 'inv':
            return 'cinv(' + a + ')';
          default:
            throw new Error('Unsupported function "' + node.fn + '"');
        }
      }
      default:
        throw new Error('Unknown AST node "' + node.type + '"');
    }
  }

  function compileAstToEvaluator(node) {
    switch (node.type) {
      case 'NUMBER': {
        const v = node.value;
        return function () {
          return [v, 0];
        };
      }
      case 'CONST': {
        if (node.name === 'i') {
          return function () {
            return [0, 1];
          };
        }
        if (node.name === 'pi') {
          return function () {
            return [Math.PI, 0];
          };
        }
        return function () {
          return [Math.E, 0];
        };
      }
      case 'VAR': {
        if (node.name === 'z') {
          return function (zr, zi) {
            return [zr, zi];
          };
        }
        if (node.name === 'c') {
          return function (zr, zi, cr, ci) {
            return [cr, ci];
          };
        }
        if (node.name === 'p') {
          return function (zr, zi, cr, ci, p) {
            return [p || 0, 0];
          };
        }
        return function (zr, zi, cr, ci, p, t) {
          return [t || 0, 0];
        };
      }
      case 'UNARY': {
        const inner = compileAstToEvaluator(node.arg);
        return function (zr, zi, cr, ci, p, t) {
          const [ar, ai] = inner(zr, zi, cr, ci, p, t);
          return [-ar, -ai];
        };
      }
      case 'BINOP': {
        const leftFn = compileAstToEvaluator(node.left);
        const rightFn = compileAstToEvaluator(node.right);
        const op = node.op;
        if (op === '+') {
          return function (zr, zi, cr, ci, p, t) {
            const [ar, ai] = leftFn(zr, zi, cr, ci, p, t);
            const [br, bi] = rightFn(zr, zi, cr, ci, p, t);
            return [ar + br, ai + bi];
          };
        }
        if (op === '-') {
          return function (zr, zi, cr, ci, p, t) {
            const [ar, ai] = leftFn(zr, zi, cr, ci, p, t);
            const [br, bi] = rightFn(zr, zi, cr, ci, p, t);
            return [ar - br, ai - bi];
          };
        }
        if (op === '*') {
          return function (zr, zi, cr, ci, p, t) {
            const [ar, ai] = leftFn(zr, zi, cr, ci, p, t);
            const [br, bi] = rightFn(zr, zi, cr, ci, p, t);
            return cMul(ar, ai, br, bi);
          };
        }
        if (op === '/') {
          return function (zr, zi, cr, ci, p, t) {
            const [ar, ai] = leftFn(zr, zi, cr, ci, p, t);
            const [br, bi] = rightFn(zr, zi, cr, ci, p, t);
            return cDiv(ar, ai, br, bi);
          };
        }
        return function (zr, zi, cr, ci, p, t) {
          const [ar, ai] = leftFn(zr, zi, cr, ci, p, t);
          const [br, bi] = rightFn(zr, zi, cr, ci, p, t);
          return cPow(ar, ai, br, bi);
        };
      }
      case 'CALL': {
        const argFn = compileAstToEvaluator(node.arg);
        switch (node.fn) {
          case 'sin':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cSin(ar, ai);
            };
          case 'cos':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cCos(ar, ai);
            };
          case 'tan':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cTan(ar, ai);
            };
          case 'sinh':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cSinh(ar, ai);
            };
          case 'cosh':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cCosh(ar, ai);
            };
          case 'tanh':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cTanh(ar, ai);
            };
          case 'exp':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cExp(ar, ai);
            };
          case 'log':
          case 'ln':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cLog(ar, ai);
            };
          case 'sqrt':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cSqrt(ar, ai);
            };
          case 'abs':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return [Math.abs(ar), Math.abs(ai)];
            };
          case 'mag':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return [Math.hypot(ar, ai), 0];
            };
          case 'conj':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return [ar, -ai];
            };
          case 're':
            return function (zr, zi, cr, ci, p, t) {
              const [ar] = argFn(zr, zi, cr, ci, p, t);
              return [ar, 0];
            };
          case 'im':
            return function (zr, zi, cr, ci, p, t) {
              const [, ai] = argFn(zr, zi, cr, ci, p, t);
              return [ai, 0];
            };
          case 'arg':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return [Math.atan2(ai, ar), 0];
            };
          case 'inv':
            return function (zr, zi, cr, ci, p, t) {
              const [ar, ai] = argFn(zr, zi, cr, ci, p, t);
              return cInv(ar, ai);
            };
          default:
            throw new Error('Unsupported function "' + node.fn + '"');
        }
      }
      default:
        throw new Error('Unknown AST node "' + node.type + '"');
    }
  }

  function compileFormula(exprStr) {
    try {
      if (typeof exprStr !== 'string') {
        return { ok: false, error: 'Formula expression must be a string' };
      }
      const trimmed = exprStr.trim();
      if (!trimmed) {
        return { ok: false, error: 'Formula expression is empty' };
      }

      const lexResult = tokenize(trimmed);
      if (!lexResult.ok) {
        return { ok: false, error: lexResult.error };
      }

      const tokens = insertImplicitMultiplication(lexResult.tokens);
      const ast = parseExpressionTokens(tokens);
      const glsl = astToGLSL(ast);
      const evalRaw = compileAstToEvaluator(ast);

      const evalJS = function (zr, zi, cr, ci, p, t) {
        return evalRaw(
          zr || 0,
          zi || 0,
          cr || 0,
          ci || 0,
          p || 0,
          t || 0
        );
      };

      return { ok: true, glsl: glsl, evalJS: evalJS };
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : 'Invalid formula expression',
      };
    }
  }

  // ---------------------------------------------------------------------------
  // Preset step evaluators & getStepEvaluator
  // ---------------------------------------------------------------------------
  const BUILTIN_EVALUATORS = {
    mandelbrot: function (zr, zi, cr, ci) {
      return [zr * zr - zi * zi + cr, 2 * zr * zi + ci];
    },
    burning_ship: function (zr, zi, cr, ci) {
      const ax = Math.abs(zr);
      const ay = Math.abs(zi);
      return [ax * ax - ay * ay + cr, 2 * ax * ay + ci];
    },
    tricorn: function (zr, zi, cr, ci) {
      return [zr * zr - zi * zi + cr, -2 * zr * zi + ci];
    },
    multibrot3: function (zr, zi, cr, ci) {
      const x2 = zr * zr;
      const y2 = zi * zi;
      return [zr * (x2 - 3 * y2) + cr, zi * (3 * x2 - y2) + ci];
    },
    multibrot4: function (zr, zi, cr, ci) {
      const x2 = zr * zr;
      const y2 = zi * zi;
      return [
        x2 * x2 - 6 * x2 * y2 + y2 * y2 + cr,
        4 * zr * zi * (x2 - y2) + ci,
      ];
    },
    celtic: function (zr, zi, cr, ci) {
      return [Math.abs(zr * zr - zi * zi) + cr, 2 * zr * zi + ci];
    },
    buffalo: function (zr, zi, cr, ci) {
      return [Math.abs(zr * zr - zi * zi) + cr, Math.abs(2 * zr * zi) + ci];
    },
    phoenix: function (zr, zi, cr, ci, p, t, prevZr, prevZi) {
      const param = p || 0;
      const pzr = prevZr || 0;
      const pzi = prevZi || 0;
      return [
        zr * zr - zi * zi + cr + param * pzr,
        2 * zr * zi + ci + param * pzi,
      ];
    },
    newton: function (zr, zi, cr, ci, p) {
      const param = p === undefined || p === null ? 1 : p;
      const z2r = zr * zr - zi * zi;
      const z2i = 2 * zr * zi;
      const z3r = z2r * zr - z2i * zi;
      const z3i = z2r * zi + z2i * zr;
      const [qr, qi] = cDiv(z3r - 1, z3i, 3 * z2r, 3 * z2i);
      return [zr - param * qr, zi - param * qi];
    },
    nova: function (zr, zi, cr, ci) {
      const z2r = zr * zr - zi * zi;
      const z2i = 2 * zr * zi;
      const z3r = z2r * zr - z2i * zi;
      const z3i = z2r * zi + z2i * zr;
      const [qr, qi] = cDiv(z3r - 1, z3i, 3 * z2r, 3 * z2i);
      return [zr - qr + cr, zi - qi + ci];
    },
  };

  function resolveSingleEvaluator(formulaId, customExpr) {
    if (formulaId === 'custom') {
      const compiled = compileFormula(customExpr);
      if (compiled.ok) {
        return function (zr, zi, cr, ci, p, t) {
          return compiled.evalJS(zr, zi, cr, ci, p, t);
        };
      }
      return BUILTIN_EVALUATORS.mandelbrot;
    }
    return BUILTIN_EVALUATORS[formulaId] || BUILTIN_EVALUATORS.mandelbrot;
  }

  function getStepEvaluator(
    formulaId,
    customExpr,
    morphFormulaId,
    morphCustomExpr,
    morphAlpha
  ) {
    const evalA = resolveSingleEvaluator(formulaId, customExpr);
    const alpha = typeof morphAlpha === 'number' ? morphAlpha : 0;

    if (alpha > 0.0001 && morphFormulaId) {
      const clampedAlpha = Math.max(0, Math.min(1, alpha));
      const evalB = resolveSingleEvaluator(morphFormulaId, morphCustomExpr);
      return function (zr, zi, cr, ci, p, t, prevZr, prevZi) {
        const [ar, ai] = evalA(zr, zi, cr, ci, p, t, prevZr, prevZi);
        const [br, bi] = evalB(zr, zi, cr, ci, p, t, prevZr, prevZi);
        return [
          ar + (br - ar) * clampedAlpha,
          ai + (bi - ai) * clampedAlpha,
        ];
      };
    }

    return evalA;
  }

  FractalApp.Formulas = {
    PRESETS: PRESETS,
    getPreset: getPreset,
    getPresetList: getPresetList,
    compileFormula: compileFormula,
    getStepEvaluator: getStepEvaluator,
  };
})(typeof window !== 'undefined' ? window : globalThis);
