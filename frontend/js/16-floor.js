/* ====================================================================
   Universal Cashier — frontend
   16-floor.js
   Service package: live stations, sessions, extend/move/stop
   ==================================================================== */

/* =====================================================================
   SERVICE PACKAGE — live stations
   ===================================================================== */
const sessOf = (stId) => S.sessions.find((s) => s.stationId === stId);
const endAt = (s) => s.startAt + s.hours * HOUR + s.ext.reduce((a, e) => a + e.min * MIN, 0);
function stStatus(st) {
  if (st.maint) return 'maint';
  const s = sessOf(st.id); if (!s) return 'free';
  if (s.mode === 'open') return 'active';
  const rem = endAt(s) - Date.now();
  return rem <= 0 ? 'over' : rem <= 10 * MIN ? 'soon' : 'active';
}
const ST_LABEL = { free: 'Tersedia', active: 'Aktif', soon: 'Hampir habis', over: 'Overtime', maint: 'Perbaikan' };
/* stations the owner has not put a price on yet — they would bill Rp 0 */
const unpriced = () => S.stations.filter((st) => !rateOf(st));
/* the station photo, where there is one; same 22px thumb the product list uses */
const stThumb = (st) => (st.img ? `<img src="${esc(st.img)}" alt="" style="width:22px;height:22px;border-radius:5px;object-fit:cover;vertical-align:-6px;margin-right:6px">` : '');
/* The package was priced when the session started and that price is stored
   on it, so raising a station's rate never moves a bill already running.
   Extensions are pro-rata on the locked hourly rate — extra time, not a
   longer package, so they get no package discount. */
function sessionBill(s, at = Date.now()) {
  const st = S.stations.find((x) => x.id === s.stationId); const lines = [];
  let minutes;
  if (s.mode === 'prepaid') {
    // sessions started before the package price was stored fall back to rate x hours
    const base = Number.isFinite(s.pkgPrice) ? s.pkgPrice : r100(s.rate * s.hours);
    lines.push({ name: `Paket ${s.hours} jam · ${st.name}`, qty: 1, price: base });
    s.ext.forEach((e) => lines.push({ name: `Perpanjang ${e.min} mnt`, qty: 1, price: r100(s.rate * e.min / 60) }));
    const over = at - endAt(s);
    if (over > 30000) { const b = Math.ceil(over / Q); lines.push({ name: `Overtime ${b * 15} mnt (per 15 mnt)`, qty: 1, price: r100(b * s.rate / 4) }); }
    minutes = Math.round((Math.max(at, endAt(s)) - s.startAt) / MIN);
  } else {
    const el = at - s.startAt; const b = Math.max(1, Math.ceil(el / Q));
    lines.push({ name: `Open billing ${b * 15} mnt · ${st.name}`, qty: 1, price: r100(b * s.rate / 4) });
    minutes = Math.round(el / MIN);
  }
  s.tab.forEach((t) => lines.push({ itemId: t.itemId, name: t.name, qty: t.qty, price: t.price }));
  const sub = lines.reduce((a, l) => a + l.price * l.qty, 0);
  return { lines, sub, minutes };
}
function floorPage() {
  const counts = { free: 0, active: 0, soon: 0, over: 0, maint: 0 };
  S.stations.forEach((st) => counts[stStatus(st)]++);
  const list = S.stations.filter((st) => UI.stFilter === 'all' || st.kind === UI.stFilter);
  const free0 = unpriced();
  return `
    <div class="row between wrap mb">
      <div class="row wrap"><button class="chip ${UI.stFilter === 'all' ? 'on' : ''}" onclick="UI.stFilter='all';renderPage()">Semua (${S.stations.length})</button><button class="chip ${UI.stFilter === 'ps' ? 'on' : ''}" onclick="UI.stFilter='ps';renderPage()">PlayStation</button><button class="chip ${UI.stFilter === 'billiard' ? 'on' : ''}" onclick="UI.stFilter='billiard';renderPage()">Biliar</button></div>
      <div class="legend">${['free', 'active', 'soon', 'over', 'maint'].map((k) => `<span style="color:var(--${{ free: 'ok', active: 'info', soon: 'warn', over: 'danger', maint: 'off' }[k]})"><span class="dot"></span><span class="muted">${ST_LABEL[k]} ${counts[k]}</span></span>`).join('')}</div>
    </div>
    ${S.stations.length ? '' : `<div class="empty">Belum ada stasiun PS / meja biliar.<br><span class="small">Owner menambahkannya di menu Produk & Harga → Stasiun.</span></div>`}
    ${free0.length ? `<div class="note small mb">Tarif per jam masih Rp 0 untuk ${free0.map((st) => esc(st.name)).join(', ')}. Owner bisa mengaturnya di Produk & Harga.</div>` : ''}
    <div class="stations" id="stgrid">${list.map(stCard).join('')}</div>`;
}
function stCard(st) {
  const k = stStatus(st), s = sessOf(st.id);
  let timer = '—', sub = '';
  if (s) {
    if (s.mode === 'open') { timer = dur(Date.now() - s.startAt); sub = 'Open billing · berjalan'; }
    else { const rem = endAt(s) - Date.now(); timer = rem >= 0 ? dur(rem) : dur(rem); sub = `Paket ${s.hours + s.ext.reduce((a, e) => a + e.min, 0) / 60} jam · selesai ${hm(endAt(s))}`; }
  }
  const est = s ? sessionBill(s).sub : 0;
  return `<div class="st ${k}" data-st="${st.id}" onclick="stClick('${st.id}')" role="button" tabindex="0" onkeydown="if(event.key==='Enter')stClick('${st.id}')">
    <div class="row between"><b>${stThumb(st)}${esc(st.name)}</b><span class="badge">${st.kind === 'ps' ? 'PS' : 'Biliar'}</span></div>
    <div class="stat"><span class="dot"></span><span data-lbl>${ST_LABEL[k]}</span></div>
    <div class="timer" data-timer>${k === 'free' ? `<span class="muted" style="font-size:15px;font-weight:550">${rp(rateOf(st))}/jam</span>` : k === 'maint' ? '<span class="muted" style="font-size:15px;font-weight:550">Tidak bisa dipakai</span>' : timer}</div>
    <div class="small muted" data-sub>${s ? esc(s.customer || 'Tanpa nama') + ' · ' + sub : k === 'free' ? 'Tap untuk mulai sesi' : ''}</div>
    ${s ? `<div class="row between small" style="margin-top:auto"><span class="muted">${s.tab.reduce((a, t) => a + t.qty, 0)} item di tab</span><b class="money" data-est>${rp(est)}</b></div>` : ''}
  </div>`;
}
function stClick(id) { const st = S.stations.find((x) => x.id === id); const k = stStatus(st); if (k === 'maint') { toast(`${st.name} sedang perbaikan (diatur Owner)`, 'warn'); return; } if (k === 'free') openStart(id); else openSession(id); }
function tickFloor() {
  document.querySelectorAll('[data-st]').forEach((el) => {
    const st = S.stations.find((x) => x.id === el.dataset.st); const k = stStatus(st); const s = sessOf(st.id);
    if (!el.classList.contains(k)) { el.outerHTML = stCard(st); return; }
    if (s) { const t = el.querySelector('[data-timer]'); t.textContent = s.mode === 'open' ? dur(Date.now() - s.startAt) : dur(endAt(s) - Date.now()); const e = el.querySelector('[data-est]'); if (e) e.textContent = rp(sessionBill(s).sub); }
  });
  const big = $('bigtimer'); if (big) { const s = S.sessions.find((x) => x.id === big.dataset.sid); if (s) { big.textContent = s.mode === 'open' ? dur(Date.now() - s.startAt) : dur(endAt(s) - Date.now()); const b = $('sessEst'); if (b) b.textContent = rp(sessionBill(s).sub); } }
}
function openStart(id) {
  const st = S.stations.find((x) => x.id === id); const rate = rateOf(st);
  UI.start = { mode: 'prepaid', hours: 1 };
  const eq = S.equip[st.kind];
  // the price of each package is on its own button, so the cashier quotes
  // from the screen instead of doing the discount in their head
  const hourBtn = (h) => `<button class="${h === 1 ? 'on' : ''}" onclick="segPick(this);UI.start.hours=${h};startEst(${rate})">${h} jam<span class="small muted" style="display:block;font-weight:500">${rp(pkgPrice(rate, h))}</span></button>`;
  modal(`Mulai sesi · ${esc(st.name)}`, `
    <div class="field"><label class="lbl" for="s-cust">Nama pelanggan (opsional)</label><input class="in" id="s-cust" placeholder="mis. Dimas" autofocus></div>
    <div class="field"><label class="lbl">Mode tagihan</label><div class="seg"><button class="on" onclick="segPick(this);UI.start.mode='prepaid';$('s-pk').classList.remove('hidden');startEst(${rate})">Paket (countdown)</button><button onclick="segPick(this);UI.start.mode='open';$('s-pk').classList.add('hidden');startEst(${rate})">Open billing (stopwatch)</button></div></div>
    <div class="field" id="s-pk"><label class="lbl">Durasi paket</label><div class="seg prices">${[1, 2, 3].map(hourBtn).join('')}</div></div>
    <div class="field"><label class="lbl">Cek perlengkapan keluar</label><div class="grid g2" style="gap:8px">${Object.entries(eq).map(([k, v]) => `<div class="row between note" style="padding:6px 10px"><span>${esc(k)}</span><input class="in" data-eq="${esc(k)}" type="number" min="0" value="${v}" style="width:64px;height:30px;text-align:center"></div>`).join('')}</div></div>
    <div class="note"><div class="row between"><span>Tarif ${esc(st.name)}</span><b class="money">${rp(rate)}/jam</b></div><div class="row between"><span id="s-estl">Bayar di akhir</span><b class="money" id="s-est"></b></div><div class="small muted mt">Tarif ini dikunci saat timer mulai. Overtime & open billing dihitung per 15 menit berjalan.</div></div>`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="startSession('${id}')">Mulai timer</button>`);
  startEst(rate);
}
function startEst(rate) {
  const e = $('s-est'); if (!e) return;
  if (UI.start.mode === 'prepaid') { $('s-estl').textContent = `Paket ${UI.start.hours} jam`; e.textContent = rp(pkgPrice(rate, UI.start.hours)); }
  else { $('s-estl').textContent = 'Per 15 menit'; e.textContent = rp(r100(rate / 4)); }
}
function startSession(id) {
  const st = S.stations.find((x) => x.id === id); const equipOut = {};
  document.querySelectorAll('[data-eq]').forEach((i) => { equipOut[i.dataset.eq] = num(i.value); });
  const rate = rateOf(st); const hours = UI.start.mode === 'prepaid' ? UI.start.hours : 0;
  // rate AND the package price it produced are locked onto the session here
  const s = { id: uid('ss'), stationId: id, mode: UI.start.mode, hours, startAt: Date.now(), ext: [], rate, pkgPrice: UI.start.mode === 'prepaid' ? pkgPrice(rate, hours) : 0, customer: $('s-cust').value.trim(), tab: [], equipOut, moves: [], by: S.session.name, warned: {} };
  S.sessions.push(s); log('Mulai sesi', `${st.name} · ${s.mode === 'prepaid' ? 'Paket ' + s.hours + ' jam' : 'Open billing'}${s.customer ? ' · ' + s.customer : ''}`); save(); closeModal(); renderPage(); toast(`${st.name} dimulai`, 'ok');
}
function openSession(stId) {
  const s = sessOf(stId); const st = S.stations.find((x) => x.id === stId); const b = sessionBill(s);
  const free = S.stations.filter((x) => x.kind === st.kind && stStatus(x) === 'free');
  modal(`${esc(st.name)} · ${esc(s.customer || 'Tanpa nama')}`, `
    <div class="grid g2">
      <div><div class="small muted">${s.mode === 'open' ? 'Durasi berjalan' : 'Sisa waktu'}</div><div class="bigtimer" id="bigtimer" data-sid="${s.id}">${s.mode === 'open' ? dur(Date.now() - s.startAt) : dur(endAt(s) - Date.now())}</div>
        <div class="small muted">Mulai ${hm(s.startAt)}${s.mode === 'prepaid' ? ' · selesai ' + hm(endAt(s)) : ''} · ${rp(s.rate)}/jam</div>
        <div class="small muted">Perlengkapan: ${Object.entries(s.equipOut).map(([k, v]) => v + ' ' + esc(k)).join(', ')}</div></div>
      <div class="note"><div class="small muted">Estimasi tagihan saat ini</div><div class="money" id="sessEst" style="font-size:22px;font-weight:700;color:var(--text)">${rp(b.sub)}</div></div>
    </div>
    <div class="card-h mt2"><h3>Tab snack & minuman</h3><button class="btn sm" onclick="toggleTabPicker()">+ Tambah item</button></div>
    <div id="tabpick" class="hidden mb"><input class="in mb" placeholder="Cari…" oninput="paintTabPick('${s.id}',this.value)"><div id="tabpicklist" class="grid g2" style="gap:6px;max-height:220px;overflow:auto">${tabPickHTML(s.id, '')}</div></div>
    ${s.tab.length ? `<table class="t"><tbody>${s.tab.map((t, i) => `<tr><td>${esc(t.name)}</td><td class="r">${t.qty} × ${rp(t.price)}</td><td class="r"><b class="money">${rp(t.qty * t.price)}</b></td><td class="r"><button class="btn ghost sm" onclick="tabRemove('${s.id}',${i})" aria-label="Hapus">${ic('x', 14)}</button></td></tr>`).join('')}</tbody></table>` : '<div class="note small">Belum ada item di tab.</div>'}
    <div class="grid g2 mt2">
      <div>${s.mode === 'prepaid' ? `<label class="lbl">Perpanjang waktu</label><div class="row"><button class="btn sm" onclick="extendSess('${s.id}',30)">+30 mnt</button><button class="btn sm" onclick="extendSess('${s.id}',60)">+1 jam</button></div>` : '<label class="lbl">Open billing</label><div class="small muted">Tidak perlu perpanjang — tagihan dihitung saat selesai.</div>'}</div>
      <div><label class="lbl" for="mv">Pindah stasiun (timer tetap jalan)</label><div class="row"><select class="in" id="mv" ${free.length ? '' : 'disabled'}>${free.length ? free.map((x) => `<option value="${x.id}">${esc(x.name)} (${rp(rateOf(x))}/jam)</option>`).join('') : '<option>Tidak ada yang kosong</option>'}</select><button class="btn sm" ${free.length ? '' : 'disabled'} onclick="moveSess('${s.id}')">Pindah</button></div></div>
    </div>`,
    `<button class="btn" onclick="closeModal()">Tutup</button><button class="btn primary" onclick="stopSess('${s.id}')">Selesai & tagih</button>`, true);
}
function tabPickHTML(sid, q) {
  return S.catalog.service.filter((i) => !q || i.name.toLowerCase().includes(q.toLowerCase())).map((i) => `<button class="btn" style="justify-content:space-between;height:40px" ${i.stock <= 0 ? 'disabled' : ''} onclick="tabAdd('${sid}','${i.id}')"><span>${esc(i.name)}</span><span class="small muted">${rp(i.price)} · ${i.stock}</span></button>`).join('');
}
function toggleTabPicker() { $('tabpick').classList.toggle('hidden'); }
function paintTabPick(sid, q) { $('tabpicklist').innerHTML = tabPickHTML(sid, q); }
function tabAdd(sid, iid) {
  const s = S.sessions.find((x) => x.id === sid); const it = itemById(iid); if (it.stock <= 0) return;
  it.stock--; const ex = s.tab.find((t) => t.itemId === iid && t.name === it.name); if (ex) ex.qty++; else s.tab.push({ itemId: iid, name: it.name, price: unitPrice(it), qty: 1 });
  const st = S.stations.find((x) => x.id === s.stationId); log('Tambah ke tab', `${st.name}: 1× ${it.name}`); save(); openSession(s.stationId); $('tabpick').classList.remove('hidden');
  if (it.stock <= it.min) toast(`Stok ${it.name} menipis (${it.stock})`, 'warn');
}
function tabRemove(sid, i) {
  const s = S.sessions.find((x) => x.id === sid); const t = s.tab[i]; const it = itemById(t.itemId); if (it) it.stock += 1;
  t.qty--; if (t.qty <= 0) s.tab.splice(i, 1); log('Hapus dari tab', `1× ${t.name}`); save(); openSession(s.stationId);
}
function extendSess(sid, min) {
  const s = S.sessions.find((x) => x.id === sid); s.ext.push({ min, at: Date.now(), by: S.session.name }); s.warned = {};
  const st = S.stations.find((x) => x.id === s.stationId); log('Perpanjang', `${st.name} +${min} mnt`); save(); openSession(s.stationId); renderPage(); toast(`${st.name} diperpanjang ${min} menit`, 'ok');
}
function moveSess(sid) {
  const s = S.sessions.find((x) => x.id === sid); const from = S.stations.find((x) => x.id === s.stationId); const to = S.stations.find((x) => x.id === $('mv').value);
  if (rateOf(to) !== rateOf(from) && !confirm(`Tarif ${to.name} berbeda (${rp(rateOf(from))} → ${rp(rateOf(to))}/jam). Tagihan tetap memakai tarif awal ${rp(s.rate)}/jam. Lanjut?`)) return;
  s.moves.push({ from: from.name, to: to.name, at: Date.now() }); s.stationId = to.id;
  log('Pindah stasiun', `${from.name} → ${to.name}${s.customer ? ' (' + s.customer + ')' : ''}`); save(); closeModal(); renderPage(); toast(`Dipindah ke ${to.name}`, 'ok');
}
function stopSess(sid) {
  const s = S.sessions.find((x) => x.id === sid);
  const early = s.mode === 'prepaid' && endAt(s) - Date.now() > MIN;
  const st = S.stations.find((x) => x.id === s.stationId);
  modal(`Selesaikan ${esc(st.name)}`, `
    ${early ? `<div class="note warn mb">Paket masih tersisa <b>${durText(endAt(s) - Date.now())}</b>. Menghentikan lebih awal wajib diberi alasan — tercatat di log Owner. Tagihan paket tetap penuh.</div><div class="field"><label class="lbl" for="stopwhy">Alasan berhenti</label><input class="in" id="stopwhy" placeholder="mis. pelanggan ada urusan mendadak" autofocus></div>` : ''}
    <label class="lbl">Cek perlengkapan kembali</label>
    <div class="col">${Object.entries(s.equipOut).map(([k, v]) => `<div class="row between note" style="padding:8px 10px"><span>${esc(k)} <span class="muted small">(keluar ${v})</span></span><input class="in" data-ret="${esc(k)}" data-out="${v}" type="number" min="0" value="${v}" style="width:70px;height:30px;text-align:center" oninput="eqCheck()"></div>`).join('')}</div>
    <div class="field mt hidden" id="eqnote"><label class="lbl" for="eqwhy">Perlengkapan kurang — catatan wajib</label><input class="in" id="eqwhy" placeholder="mis. 1 stik dibawa ke kasir untuk dicek"></div>`,
    `<button class="btn" onclick="openSession('${s.stationId}')">Kembali</button><button class="btn primary" onclick="confirmStop('${sid}',${early})">Lanjut ke tagihan</button>`);
}
function eqCheck() { const bad = [...document.querySelectorAll('[data-ret]')].some((i) => num(i.value) < num(i.dataset.out)); $('eqnote').classList.toggle('hidden', !bad); return bad; }
function confirmStop(sid, early) {
  const s = S.sessions.find((x) => x.id === sid); const st = S.stations.find((x) => x.id === s.stationId);
  if (early && !$('stopwhy').value.trim()) { toast('Isi alasan berhenti', 'warn'); $('stopwhy').focus(); return; }
  const missing = eqCheck(); if (missing && !$('eqwhy').value.trim()) { toast('Isi catatan perlengkapan yang kurang', 'warn'); return; }
  const ret = {}; document.querySelectorAll('[data-ret]').forEach((i) => { ret[i.dataset.ret] = num(i.value); });
  s.stopReason = early ? $('stopwhy').value.trim() : ''; s.equipIn = ret; s.equipNote = missing ? $('eqwhy').value.trim() : '';
  if (early) log('Stop lebih awal', `${st.name}: ${s.stopReason}`);
  if (missing) log('Perlengkapan kurang', `${st.name}: ${Object.entries(ret).map(([k, v]) => `${k} ${v}/${s.equipOut[k]}`).join(', ')} — ${s.equipNote}`);
  const at = Date.now(); s.stopAt = at; const b = sessionBill(s, at);
  UI.billDisc = { type: 'pct', val: 0 };
  paintBill(sid);
}
function paintBill(sid) {
  const s = S.sessions.find((x) => x.id === sid); const st = S.stations.find((x) => x.id === s.stationId); const b = sessionBill(s, s.stopAt);
  const t = totals(b.lines.map((l) => ({ price: l.price, qty: l.qty })), UI.billDisc);
  modal(`Tagihan ${esc(st.name)}`, `
    <div class="small muted mb">${esc(s.customer || 'Tanpa nama')} · ${hm(s.startAt)}–${hm(s.stopAt)} (${durText(s.stopAt - s.startAt)})${s.moves.length ? ' · pindah: ' + s.moves.map((m) => esc(m.from) + '→' + esc(m.to)).join(', ') : ''}</div>
    <table class="t"><tbody>${b.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="r muted">${l.qty > 1 ? l.qty + ' × ' + rp(l.price) : ''}</td><td class="r"><b class="money">${rp(l.price * l.qty)}</b></td></tr>`).join('')}</tbody></table>
    <div class="sum mt"><div class="row"><span class="muted">Subtotal</span><span class="money">${rp(t.sub)}</span></div>
      <div class="row"><span class="row" style="gap:4px"><span class="muted">Diskon</span>${[0, 10, 20].map((p) => `<button class="chip ${UI.billDisc.val === p ? 'on' : ''}" style="height:24px" onclick="UI.billDisc={type:'pct',val:${p}};paintBill('${sid}')">${p}%</button>`).join('')}</span><span class="money">${t.disc ? '− ' + rp(t.disc) : ''}</span></div>
      <div class="row total"><span>Total</span><span class="money">${rp(t.total)}</span></div></div>`,
    `<button class="btn" onclick="cancelStop('${sid}')">Batal (lanjut main)</button><button class="btn primary" onclick="billPay('${sid}')">Pilih pembayaran</button>`);
}
function cancelStop(sid) { const s = S.sessions.find((x) => x.id === sid); delete s.stopAt; save(); closeModal(); renderPage(); }
function billPay(sid) {
  const s = S.sessions.find((x) => x.id === sid); const st = S.stations.find((x) => x.id === s.stationId); const b = sessionBill(s, s.stopAt);
  const t = totals(b.lines.map((l) => ({ price: l.price, qty: l.qty })), UI.billDisc);
  openPayment({ kind: 'rental', sessionId: sid, station: st.name, minutes: b.minutes, lines: b.lines.map((l) => ({ name: l.name, qty: l.qty, price: l.price, itemId: null, tabItem: l.itemId })), sub: t.sub, disc: t.disc, total: t.total });
}
function finishSession(sid, tx) {
  const s = S.sessions.find((x) => x.id === sid);
  tx.lines.forEach((l, i) => { const src = UI.pay?.lines[i]; if (src && src.tabItem) l.itemId = src.tabItem; });
  S.sessions = S.sessions.filter((x) => x.id !== sid);
  tx.sessionInfo = { mode: s.mode, startAt: s.startAt, stopAt: s.stopAt, stopReason: s.stopReason, equipOut: s.equipOut, equipIn: s.equipIn, equipNote: s.equipNote, moves: s.moves };
}

