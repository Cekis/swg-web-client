const $ = id => document.getElementById(id);
const reasons = {
  occupied:'Another structure already uses part of this footprint.',
  noBuild:'Part of this footprint is inside a no-build area.',
  water:'Part of this footprint is in water.',
  slope:'The ground is too uneven for this footprint.',
  noTerrain:'Ground height is not available here yet.',
};
const names = ['North', 'East', 'South', 'West'];

// Overhead lot map in place of the native StructurePlacementCamera. The
// gateway evaluates every lot with the native footprint and terrain rules;
// the server decides again when the request arrives.
export function placementPanel({ signal, action, notice }) {
  const dialog = $('placement'), canvas = $('place-map'), status = $('place-status');
  const confirm = $('place-confirm');
  const g = canvas.getContext('2d');
  let session, rotation = 0, hover, result, asking = false, queued, view = 0;

  const scale = () => canvas.width / (2 * session.range);
  const toWorld = (px, py) => [session.origin[0] + (px - canvas.width / 2) / scale(), session.origin[2] - (py - canvas.height / 2) / scale()];
  const toMap = (x, z) => [canvas.width / 2 + (x - session.origin[0]) * scale(), canvas.height / 2 - (z - session.origin[2]) * scale()];

  function lot(x, z, fill, stroke) {
    const c = session.chunk, [px, py] = toMap(x * c, (z + 1) * c), size = c * scale();
    g.fillStyle = fill;
    g.fillRect(px, py, size, size);
    if (stroke) { g.strokeStyle = stroke; g.strokeRect(px + 0.5, py + 0.5, size - 1, size - 1); }
  }

  function draw() {
    if (!session) return;
    const { chunk, origin } = session;
    g.fillStyle = '#1b2026';
    g.fillRect(0, 0, canvas.width, canvas.height);
    // Lot grid
    g.strokeStyle = 'rgba(255,255,255,0.06)';
    const [x0, z1] = toWorld(0, 0), [x1, z0] = toWorld(canvas.width, canvas.height);
    for (let x = Math.floor(x0 / chunk) * chunk; x <= x1; x += chunk) { const [px] = toMap(x, 0); g.beginPath(); g.moveTo(px, 0); g.lineTo(px, canvas.height); g.stroke(); }
    for (let z = Math.floor(z0 / chunk) * chunk; z <= z1; z += chunk) { const [, py] = toMap(0, z); g.beginPath(); g.moveTo(0, py); g.lineTo(canvas.width, py); g.stroke(); }
    for (const [cx, cz, r] of session.circles) {
      const [px, py] = toMap(cx, cz);
      g.fillStyle = 'rgba(200,60,60,0.12)';
      g.beginPath(); g.arc(px, py, r * scale(), 0, Math.PI * 2); g.fill();
    }
    for (const [x, z, type] of session.lots) lot(x, z, type === 2 ? 'rgba(230,200,90,0.45)' : 'rgba(230,200,90,0.2)');
    if (result) {
      for (const [x, z, type, blocked] of result.lots) {
        const ok = result.ok && !blocked;
        lot(x, z, ok ? (type === 2 ? 'rgba(80,200,120,0.55)' : 'rgba(80,200,120,0.25)')
          : blocked ? 'rgba(230,70,60,0.7)' : 'rgba(230,70,60,0.35)', ok ? '#5c8' : '#e64');
      }
      const [px, py] = toMap(result.at[0], result.at[2]);
      g.strokeStyle = '#fff';
      g.beginPath(); g.arc(px, py, 4, 0, Math.PI * 2); g.stroke();
    }
    const [mx, my] = toMap(origin[0], origin[2]);
    g.fillStyle = '#7cf';
    g.beginPath(); g.arc(mx, my, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.font = '13px system-ui';
    g.fillText('N ↑', canvas.width - 40, 22);
  }

  function describe() {
    if (!result) { status.textContent = 'Move over the map to choose a lot.'; return; }
    const where = Math.round(result.at[0]) + ', ' + Math.round(result.at[2]);
    const rise = result.rise != null ? ' · rise ' + result.rise.toFixed(1) + ' m' : '';
    status.textContent = (result.ok ? 'Lot available' : reasons[result.reason] || 'This lot is not available.') +
      ' · ' + where + ' · facing ' + names[rotation] + rise;
    confirm.disabled = !result.ok || asking;
  }

  async function check() {
    if (!session || !hover) return;
    if (asking) { queued = true; return; }
    asking = true;
    const ticket = view;
    try {
      const r = await action({ kind:'placementCheck', x:hover[0], z:hover[1], rotation });
      if (ticket === view && session) result = r;
    } catch (e) {
      if (ticket === view && session) { result = undefined; status.textContent = e.message === 'range' ? 'Stay within ' + session.range + ' m of your character.' : 'Could not check this lot.'; }
    } finally {
      asking = false;
      draw();
      if (result) describe();
      if (queued) { queued = false; check(); }
    }
  }

  function rotate() {
    rotation = (rotation + 1) % 4;
    check();
  }

  async function place() {
    if (!session || !result?.ok || asking) return;
    asking = true;
    confirm.disabled = true;
    try {
      const r = await action({ kind:'place', x:hover[0], z:hover[1], rotation });
      if (r.placed) {
        notice?.('Placement requested. Construction status will appear in chat.');
        close(false);
        return;
      }
      result = r.result;
    } catch { status.textContent = 'The placement request was not accepted. Try again.'; }
    finally { asking = false; draw(); if (session) describe(); }
  }

  function close(cancel = true) {
    if (cancel && session) action({ kind:'cancelPlacement' }).catch(() => {});
    session = undefined;
    result = hover = undefined;
    view++;
    if (dialog.open) dialog.close();
  }

  function open(event) {
    session = event;
    rotation = 0;
    result = hover = undefined;
    view++;
    $('place-title').textContent = 'Choose a lot';
    if (!dialog.open) dialog.showModal();
    draw();
    describe();
  }

  const at = e => {
    const r = canvas.getBoundingClientRect();
    return toWorld((e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height);
  };
  let pending;
  canvas.addEventListener('pointermove', e => {
    if (!session) return;
    hover = at(e);
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(check);
  }, { signal });
  canvas.addEventListener('click', e => { if (!session) return; hover = at(e); place(); }, { signal });
  canvas.addEventListener('contextmenu', e => { e.preventDefault(); rotate(); }, { signal });
  dialog.addEventListener('keydown', e => { if (e.key === 'r' || e.key === 'R') { e.preventDefault(); rotate(); } }, { signal });
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); }, { signal });
  $('place-close').addEventListener('click', () => close(), { signal });
  $('place-rotate').addEventListener('click', rotate, { signal });
  confirm.addEventListener('click', place, { signal });
  return { open, close, get active() { return Boolean(session); } };
}
