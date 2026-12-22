#!/usr/bin/env python3
"""Append P13-system rows that pass check.log to checks.tsv and proof.tsv (idempotent; under the ratchet lock).
checks.tsv: p13-<id> -> rows/P13-system/check.log, pass_regex ^PASS <id> ; proof.tsv: <id> check:p13-<id>."""
import fcntl, os, re, sys, datetime
H = os.path.dirname(os.path.abspath(__file__)); L = os.path.abspath(os.path.join(H, '..', '..'))
rows = {l.split('\t')[0]: l.split('\t') for l in open(os.path.join(H, 'rows.tsv')).read().split('\n')[1:] if l.strip()}
passed = set(re.findall(r'^PASS (\S+) ', open(os.path.join(H, 'check.log')).read(), re.M))
lock = open(os.path.join(L, '.ratchet.lock'), 'w'); fcntl.flock(lock, fcntl.LOCK_EX)
checks = open(os.path.join(L, 'checks.tsv')).read(); proofs = open(os.path.join(L, 'proof.tsv')).read()
have_c = set(re.findall(r'^(\S+)\t', checks, re.M)); have_p = set(re.findall(r'^(\S+)\t', proofs, re.M))
add_c, add_p, today = [], [], datetime.date.today().isoformat()
for i, r in rows.items():
    if i not in passed or i.startswith('probe-'):
        continue
    name = 'p13-' + i
    if name not in have_c:
        add_c.append('\t'.join([name, 'logs/hd-parity/rows/P13-system/check.log', '^PASS ' + re.escape(i) + ' ',
                                f'P13-system: {r[1]} ({r[2]}) {r[5][:150]}']))
    if i not in have_p:
        add_p.append('\t'.join([i, 'check:' + name, 'P13-system (Claude)', today, f'{r[1]}: {r[5][:150]}']))
for f, add in (('checks.tsv', add_c), ('proof.tsv', add_p)):
    if add:
        with open(os.path.join(L, f), 'a') as o:
            o.write(('' if open(os.path.join(L, f)).read().endswith('\n') else '\n') + '\n'.join(add) + '\n')
print(f'ledger: +{len(add_c)} checks, +{len(add_p)} proofs')
