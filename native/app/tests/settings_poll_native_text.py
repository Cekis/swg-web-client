"""Print a source file as a compiler without __EMSCRIPTEN__ keeps it (only the two plain #if forms on that name)."""
import sys,re
keep=[]; st=[]
for l in open(sys.argv[1],encoding='latin-1'):
    m=re.match(r'\s*#\s*(ifdef|ifndef|if|elif|else|endif)\b(.*)',l); on=all(x is not False for x in st)
    if m:
        k,r=m[1],m[2].split('//')[0].strip()
        if k in('if','ifdef','ifndef'):
            v={'defined(__EMSCRIPTEN__)':False,'!defined(__EMSCRIPTEN__)':True}.get(r) if k=='if' else {('ifdef','__EMSCRIPTEN__'):False,('ifndef','__EMSCRIPTEN__'):True}.get((k,r))
            st.append(v)
            if v is not None: continue
        elif k=='else' and st[-1] is not None: st[-1]=not st[-1]; continue
        elif k=='elif' and st[-1] is not None: sys.exit('elif on __EMSCRIPTEN__: not handled')
        elif k=='endif':
            v=st.pop()
            if v is not None: continue
    if on: keep.append(l)
sys.stdout.write(''.join(keep))
