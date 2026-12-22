"""R1-ui normalizer: undo the wasm64 W64 printf-width macros so an abi-only patch compares equal to native."""
import re

PRE = re.compile(r'#ifndef SWG_W64_FMT\n(?://[^\n]*\n)*#if defined\(__wasm64__\)\n(?:#define SWG_W64_FMT[^\n]*\n){3}#else\n'
                 r'(?:#define SWG_W64_FMT[^\n]*\n){3}#endif\n#endif\n#line \d+\n')
MAC = re.compile(r'\bSWG_W64_FMT([LP]?)\s*\(')


def _args(s, i):
    """s[i] is just past '('. Return (list of top-level args, index past ')')."""
    depth, start, out = 0, i, []
    while i < len(s):
        c = s[i]
        if c in '([{':
            depth += 1
        elif c in ')]}':
            if depth == 0:
                out.append(s[start:i]); return out, i + 1
            depth -= 1
        elif c == ',' and depth == 0:
            out.append(s[start:i]); start = i + 1
        elif c in '"\'':
            q = c; i += 1
            while i < len(s) and s[i] != q:
                i += 2 if s[i] == '\\' else 1
        i += 1
    raise ValueError('unbalanced SWG_W64_FMT')


def unw64(s):
    s = PRE.sub('', s)
    while True:
        m = MAC.search(s)
        if not m:
            return s
        args, end = _args(s, m.end())
        want = {'': 2, 'L': 3, 'P': 2}[m.group(1)]
        if len(args) != want:
            raise ValueError('SWG_W64_FMT%s arity %d' % (m.group(1), len(args)))
        s = s[:m.start()] + args[-1].strip() + s[end:]


TOK = re.compile(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|[A-Za-z_]\w*|\d[\w.]*|::|->|<<|>>|[^\s\w]')


def tokens(s):
    return TOK.findall(s)
