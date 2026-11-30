/* Kelime Savaşı — arkadaşlarınla 60 saniyelik yazma yarışı.
   Sunucu yok: oda kuran kişi (host) merkez olur, diğerleri WebRTC ile ona bağlanır (PeerJS). */
(() => {
 'use strict';
 const en = typeof language !== 'undefined' && language === 'en';
 const loc = typeof locale !== 'undefined' ? locale : 'tr-TR';
 const t = (tr, english) => en ? english : tr;
 const $ = id => document.getElementById(id);
 const MAX_PLAYERS = 8, DURATION = 60, COUNTDOWN = 3, FINAL_WAIT = 2000, RESULT_WAIT = 8000;

 const WORDS = {
  tr: `araba balık bahçe bardak bilgi bulut çanta çay çocuk dağ defter deniz dünya elma ekmek gece gökyüzü gölge gül gün hafta hayat hikaye ışık kağıt kahve kapı kedi kelime kitap köprü kuş kutu mavi masa müzik nehir okul orman oyun pencere rüzgar saat sabah sahil sokak su şehir şarkı takım tarla telefon toprak uçak uzak yağmur yarın yıldız yol yürek zaman zeytin arkadaş başlangıç cesaret çözüm dostluk düşünce enerji fikir gerçek güven hedef heyecan ilerleme merak mutlu özgür sabır sağlam sakin sevinç sınır soru tutku umut yaratıcı yeni yardım yolculuk yüzük zafer hızlı güçlü derin parlak sessiz büyük küçük uzun kısa taze sıcak soğuk tatlı ağır hafif geniş dar temiz eski genç güzel koşmak yazmak okumak bakmak gülmek atlamak yürümek çalışmak düşünmek öğrenmek bulmak saklamak uyanmak kazanmak yakalamak başarmak denemek savaş robot hat nöbet kalkan köy bayrak kale gece lamba duvar çatı merdiven pazar tatil bisiklet gemi tren`,
  en: `apple river stone cloud forest window garden bridge candle mirror silver thunder meadow harbor lantern pocket ribbon shadow summer winter spring autumn castle dragon engine rocket planet galaxy comet orbit signal circuit pixel keyboard screen button cursor server system random simple steady rapid sharp bright quiet gentle fierce clever brave honest simple strong swift calm bold wild fresh clear dark light heavy narrow wide short long smooth rough sweet bitter sunny rainy windy snowy cloudy running jumping typing reading writing thinking learning winning chasing finding hiding building painting drawing singing dancing walking talking waiting moving turning pulling pushing reaching holding catching ground water fire wind earth metal wood glass paper cotton leather copper iron gold coffee bread butter honey lemon orange cherry potato tomato pepper rabbit turtle falcon badger dolphin penguin monkey tiger eagle camel parrot guitar piano violin drum flute market street corner village island valley desert canyon mountain ocean beach tunnel anchor compass journey victory courage patience balance freedom message pattern puzzle target defense soldier signal battle fortress banner`
 };

 /* Aynı tohum = aynı kelime dizisi: herkes aynı kelimeleri görür. */
 function makeGenerator(seed) {
  let a = seed >>> 0;
  const rand = () => { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ x >>> 15, x | 1); x ^= x + Math.imul(x ^ x >>> 7, x | 61); return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  const pool = [...new Set(WORDS[en ? 'en' : 'tr'].split(/\s+/))];
  let last = '';
  return count => { const out = []; while (out.length < count) { const w = pool[Math.floor(rand() * pool.length)]; if (w !== last) { out.push(w); last = w; } } return out; };
 }

 /* ---------- durum ---------- */
 let peer = null, hostConn = null, isHost = false, myId = '', code = '';
 let conns = new Map();          // host: oyuncu kimliği -> bağlantı
 let players = [];               // [{id,name,score,errors,typed,final,left}]
 let phase = 'home';             // home | room | play | wait | summary
 let game = null, spans = [], laneEls = new Map(), resultTimer = null;

 const el = { home: $('home'), room: $('room'), arena: $('arena'), summary: $('summary') };
 function show(view) {
  for (const [name, node] of Object.entries(el)) node.classList.toggle('hidden', name !== view);
  if (typeof lockLanguage === 'function') lockLanguage(view !== 'home');
 }
 if (en) {
  for (const n of document.querySelectorAll('[data-en]')) n.textContent = n.dataset.en;
  for (const n of document.querySelectorAll('[data-en-placeholder]')) n.placeholder = n.dataset.enPlaceholder;
  $('codeInput').setAttribute('aria-label', 'Room code');
  $('battleInput').setAttribute('aria-label', 'Type the word');
  $('wordBox').setAttribute('aria-label', 'Words');
  $('lanes').setAttribute('aria-label', 'Race status');
 }

 function say(id, text) { const n = $(id); n.textContent = text || ''; n.classList.toggle('hidden', !text); }
 function cleanName() {
  return $('nameInput').value.replace(/\s+/g, ' ').trim().slice(0, 14) || t('Oyuncu', 'Player') + (10 + Math.floor(Math.random() * 90));
 }
 function uniqueName(name) {
  let candidate = name, n = 2;
  while (players.some(p => p.name.toLowerCase() === candidate.toLowerCase())) candidate = name.slice(0, 11) + ' (' + n++ + ')';
  return candidate;
 }
 const num = v => Number.isFinite(v) ? Math.max(0, Math.min(1000, Math.floor(v))) : 0;
 const fmt = (n, d = 0) => Number(n).toLocaleString(loc, { maximumFractionDigits: d, minimumFractionDigits: d });

 /* ---------- ağ: ortak ---------- */
 function broadcast(msg) { for (const c of conns.values()) { try { c.send(msg); } catch {} } }
 const pubLobby = () => players.map(p => ({ id: p.id, name: p.name }));
 const pubState = () => players.map(p => ({ id: p.id, name: p.name, score: p.score || 0, errors: p.errors || 0, left: !!p.left }));
 const pubFinal = () => players.map(p => ({ id: p.id, name: p.name, score: p.score || 0, errors: p.errors || 0, typed: p.typed || 0, left: !!p.left }));
 function setBusy(on) { $('createRoom').disabled = on; $('joinRoom').disabled = on; }
 function ensurePeerJs() {
  if (typeof Peer !== 'undefined') return true;
  say('homeError', t('Çevrimiçi bağlantı kitaplığı yüklenemedi. İnternet bağlantını kontrol edip sayfayı yenile.', 'The online connection library failed to load. Check your connection and reload the page.'));
  return false;
 }
 function cleanup() {
  clearTimeout(resultTimer);
  if (game) { clearTimeout(game.cdTimer); clearInterval(game.timer); clearTimeout(game.finalTimer); }
  game = null; spans = []; laneEls = new Map();
  phase = 'home';
  try { peer && peer.destroy(); } catch {}
  peer = null; hostConn = null; isHost = false; conns = new Map(); players = []; code = ''; myId = '';
 }
 function leave(message) {
  cleanup(); setBusy(false); show('home'); say('homeError', message || '');
  $('battleInput').value = ''; $('countdown').classList.add('hidden');
 }

 /* ---------- oda kurma (host) ---------- */
 function genCode() { const a = 'ABCDEFGHJKLMNPRSTUVYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
 function createRoom() {
  say('homeError', ''); if (!ensurePeerJs()) return;
  setBusy(true); tryCreate(cleanName(), 0);
 }
 function tryCreate(name, attempt) {
  const c = genCode(), p = new Peer('sonhat-' + c);
  let opened = false;
  p.on('open', () => {
   opened = true; peer = p; isHost = true; code = c; myId = 'host'; conns = new Map();
   players = [{ id: 'host', name, score: 0, errors: 0, typed: 0 }];
   phase = 'room'; renderRoom(); show('room'); setBusy(false);
  });
  p.on('connection', onGuestConnection);
  p.on('disconnected', () => { if (peer === p) try { p.reconnect(); } catch {} });
  p.on('error', err => {
   if (!opened) {
    p.destroy();
    if (err.type === 'unavailable-id' && attempt < 4) return tryCreate(name, attempt + 1);
    setBusy(false); say('homeError', t('Oda kurulamadı. Biraz sonra tekrar dene.', 'Could not create the room. Try again in a moment.'));
   } else say('roomError', t('Bağlantı sorunu: ', 'Connection problem: ') + err.type);
  });
 }
 function onGuestConnection(conn) {
  conn.on('open', () => {
   if (phase !== 'room' || players.length >= MAX_PLAYERS) {
    try { conn.send({ t: 'refuse', reason: phase !== 'room' ? 'started' : 'full' }); } catch {}
    setTimeout(() => conn.close(), 400); return;
   }
   conns.set(conn.peer, conn);
  });
  conn.on('data', d => onHostData(conn, d));
  conn.on('close', () => onGuestGone(conn.peer));
  conn.on('error', () => onGuestGone(conn.peer));
 }
 function onHostData(conn, d) {
  if (!d || !conns.has(conn.peer)) return;
  const p = players.find(x => x.id === conn.peer);
  if (d.t === 'hello' && !p && phase === 'room') {
   players.push({ id: conn.peer, name: uniqueName(String(d.name || '').slice(0, 14) || t('Oyuncu', 'Player')), score: 0, errors: 0, typed: 0 });
   broadcast({ t: 'lobby', players: pubLobby() }); renderRoom();
  } else if (d.t === 'p' && p && phase === 'play') {
   p.score = num(d.score); p.errors = num(d.errors);
   broadcast({ t: 'state', players: pubState() }); renderLanes();
  } else if (d.t === 'final' && p) {
   p.score = num(d.score); p.errors = num(d.errors); p.typed = num(d.typed); p.final = true;
   checkAllFinal();
  }
 }
 function onGuestGone(id) {
  conns.delete(id);
  const p = players.find(x => x.id === id); if (!p) return;
  if (phase === 'room') { players = players.filter(x => x !== p); broadcast({ t: 'lobby', players: pubLobby() }); renderRoom(); }
  else { p.left = true; if (phase === 'play' || phase === 'wait') { broadcast({ t: 'state', players: pubState() }); renderLanes(); checkAllFinal(); } }
 }
 function hostStart() {
  if (!isHost || phase !== 'room') return;
  const seed = Math.floor(Math.random() * 2147483647);
  for (const p of players) Object.assign(p, { score: 0, errors: 0, typed: 0, final: false });
  broadcast({ t: 'start', seed }); startGame(seed);
 }
 function checkAllFinal() {
  if (phase === 'wait' && players.every(p => p.final || p.left)) hostFinalize();
 }
 function hostFinalize() {
  if (!isHost || phase !== 'wait') return;
  clearTimeout(game && game.finalTimer);
  const list = pubFinal(); broadcast({ t: 'results', players: list }); showResults(list);
 }
 function backToRoom() {
  if (!isHost) return;
  players = players.filter(p => !p.left);
  for (const p of players) Object.assign(p, { score: 0, errors: 0, typed: 0, final: false });
  phase = 'room'; game = null; broadcast({ t: 'lobby', players: pubLobby() }); renderRoom(); show('room');
 }

 /* ---------- odaya katılma (misafir) ---------- */
 function joinRoom() {
  say('homeError', ''); if (!ensurePeerJs()) return;
  const c = $('codeInput').value.trim().toUpperCase();
  if (c.length !== 5) return say('homeError', t('Oda kodu 5 karakter olmalı.', 'The room code has 5 characters.'));
  const name = cleanName(); setBusy(true);
  const p = new Peer(); let timer = null, failed = false;
  const fail = msg => { if (failed) return; failed = true; clearTimeout(timer); if (peer === p || !peer) cleanup(); try { p.destroy(); } catch {} setBusy(false); say('homeError', msg); };
  peer = p;
  p.on('open', id => {
   myId = id;
   const conn = p.connect('sonhat-' + c, { reliable: true }); hostConn = conn;
   timer = setTimeout(() => fail(t('Odaya bağlanılamadı. Kodu kontrol et; farklı ağlarda bağlantı kurulamayabilir.', 'Could not reach the room. Check the code; some networks block direct connections.')), 12000);
   conn.on('open', () => { clearTimeout(timer); code = c; try { conn.send({ t: 'hello', name }); } catch {} });
   conn.on('data', onGuestData);
   conn.on('close', () => { if (failed) return; if (phase === 'home' && peer === p) return fail(t('Oda kapandı.', 'The room was closed.')); if (phase !== 'home') leave(t('Oda kapandı.', 'The room was closed.')); });
   conn.on('error', () => fail(t('Bağlantı kurulamadı.', 'Connection failed.')));
  });
  p.on('error', err => {
   if (!failed && phase === 'home') return fail(err.type === 'peer-unavailable' ? t('Oda bulunamadı. Kodu kontrol et.', 'Room not found. Check the code.') : t('Bağlantı kurulamadı. Biraz sonra tekrar dene.', 'Connection failed. Try again in a moment.'));
   say('roomError', t('Bağlantı sorunu: ', 'Connection problem: ') + err.type);
  });
 }
 function onGuestData(d) {
  if (!d) return;
  if (d.t === 'refuse') return leave(d.reason === 'full' ? t('Oda dolu.', 'The room is full.') : t('Oyun çoktan başladı. Bir sonraki tur için bekle.', 'The battle already started. Wait for the next round.'));
  if (d.t === 'lobby' && Array.isArray(d.players) && phase !== 'play' && phase !== 'wait') {
   players = d.players.map(p => ({ id: String(p.id), name: String(p.name).slice(0, 14), score: 0, errors: 0 }));
   phase = 'room'; setBusy(false); renderRoom(); show('room');
  } else if (d.t === 'start' && phase === 'room') {
   startGame(Number(d.seed) || 1);
  } else if (d.t === 'state' && Array.isArray(d.players) && (phase === 'play' || phase === 'wait')) {
   players = d.players; renderLanes();
  } else if (d.t === 'results' && Array.isArray(d.players) && (phase === 'play' || phase === 'wait')) {
   showResults(d.players);
  }
 }

 /* ---------- oda ekranı ---------- */
 function renderRoom() {
  $('roomCode').textContent = code;
  $('playerCount').textContent = players.length + ' / ' + MAX_PLAYERS;
  $('playerList').replaceChildren(...players.map(p => {
   const li = document.createElement('li'), name = document.createElement('span'), tag = document.createElement('span');
   name.textContent = p.name; tag.className = 'tag';
   if (p.id === 'host') { tag.textContent = t('ODA SAHİBİ', 'HOST'); tag.classList.add('host'); }
   if (p.id === myId) { li.className = 'me'; if (p.id !== 'host') tag.textContent = t('SEN', 'YOU'); else tag.textContent += ' · ' + t('SEN', 'YOU'); }
   li.append(name, tag); return li;
  }));
  $('startBattle').classList.toggle('hidden', !isHost);
  $('roomHint').textContent = isHost
   ? (players.length < 2 ? t('Arkadaşların kodu girince burada görünür. Tek başına da deneyebilirsin.', 'Your friends appear here once they enter the code. You can also try it solo.') : t('Herkes hazırsa savaşı başlat.', 'Start the battle when everyone is ready.'))
   : t('Oda sahibi savaşı başlatınca oyun otomatik açılır.', 'The game opens automatically when the host starts the battle.');
  say('roomError', '');
 }
 async function copyLink() {
  const url = location.href.split('#')[0].split('?')[0] + '?oda=' + code, btn = $('copyLink'), old = btn.textContent;
  try { await navigator.clipboard.writeText(url); btn.textContent = t('KOPYALANDI ✓', 'COPIED ✓'); setTimeout(() => btn.textContent = old, 1600); }
  catch { prompt(t('Davet bağlantısı:', 'Invite link:'), url); }
 }

 /* ---------- oyun ---------- */
 function startGame(seed) {
  phase = 'play'; show('arena'); say('roomError', '');
  const next = makeGenerator(seed);
  game = { next, words: next(200), idx: 0, score: 0, errors: 0, typed: 0, live: false, over: false };
  for (const p of players) Object.assign(p, { score: 0, errors: 0, typed: 0, final: false });
  laneEls = new Map(); $('lanes').replaceChildren();
  buildWords(); updateHud(); renderLanes();
  const input = $('battleInput'), cd = $('countdown'); input.value = ''; input.disabled = true;
  let n = COUNTDOWN; cd.style.fontSize = ''; cd.textContent = n; cd.classList.remove('hidden');
  const tick = () => { n--; if (n > 0) { cd.textContent = n; game.cdTimer = setTimeout(tick, 1000); } else begin(); };
  game.cdTimer = setTimeout(tick, 1000);
  window.scrollTo({ top: 0 });
 }
 function begin() {
  const cd = $('countdown'), input = $('battleInput');
  cd.textContent = t('BAŞLA!', 'GO!'); setTimeout(() => cd.classList.add('hidden'), 500);
  game.live = true; game.start = performance.now(); input.disabled = false; input.focus();
  game.timer = setInterval(tickTime, 100); tickTime();
 }
 function tickTime() {
  if (!game || !game.live) return;
  const left = Math.max(0, DURATION - (performance.now() - game.start) / 1000), box = $('battleTime');
  box.firstChild.nodeValue = Math.ceil(left); box.classList.toggle('low', left <= 10);
  if (left <= 0) endGame();
 }
 function buildWords() {
  const box = $('wordBox'); box.scrollTop = 0;
  spans = game.words.map(w => { const s = document.createElement('span'); s.textContent = w; return s; });
  box.replaceChildren(...spans); markCurrent();
 }
 function markCurrent() {
  const cur = spans[game.idx]; if (!cur) return;
  cur.className = 'cur';
  const box = $('wordBox'), lh = parseFloat(getComputedStyle(box).lineHeight) || 56;
  box.scrollTop = Math.max(0, cur.offsetTop - lh);
 }
 function updateHud() { $('battleScore').textContent = game.score; $('battleErrors').textContent = game.errors; }
 function commit(text) {
  if (!game || !game.live || game.over || !text) return;
  const word = game.words[game.idx], ok = text.toLocaleLowerCase(loc) === word;
  spans[game.idx].className = ok ? 'ok' : 'bad';
  if (ok) game.score++; else game.errors++;
  game.typed++; game.idx++;
  if (game.idx > game.words.length - 30) { const more = game.next(100); game.words.push(...more); for (const w of more) { const s = document.createElement('span'); s.textContent = w; spans.push(s); $('wordBox').append(s); } }
  markCurrent(); updateHud(); sendProgress();
 }
 function sendProgress() {
  if (isHost) { const me = players.find(p => p.id === 'host'); if (me) { me.score = game.score; me.errors = game.errors; } broadcast({ t: 'state', players: pubState() }); }
  else if (hostConn) { try { hostConn.send({ t: 'p', score: game.score, errors: game.errors }); } catch {} }
  renderLanes();
 }
 const input = $('battleInput');
 input.addEventListener('input', () => {
  if (!game || !game.live) return;
  const v = input.value;
  if (/\s$/.test(v)) { commit(v.trim()); input.value = ''; return; }
  const cur = spans[game.idx];
  if (cur) cur.classList.toggle('wrong', !game.words[game.idx].startsWith(v.trim().toLocaleLowerCase(loc)));
 });
 input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(input.value.trim()); input.value = ''; } });
 for (const type of ['paste', 'drop']) input.addEventListener(type, e => e.preventDefault());
 $('wordBox').addEventListener('mousedown', e => { e.preventDefault(); if (!input.disabled) input.focus(); });

 function endGame() {
  if (!game || game.over) return;
  game.over = true; game.live = false; clearInterval(game.timer);
  input.disabled = true; input.value = ''; phase = 'wait';
  $('battleTime').firstChild.nodeValue = 0;
  const cd = $('countdown'); cd.textContent = t('SÜRE DOLDU', "TIME'S UP"); cd.style.fontSize = '40px'; cd.classList.remove('hidden');
  if (isHost) {
   const me = players.find(p => p.id === 'host'); Object.assign(me, { score: game.score, errors: game.errors, typed: game.typed, final: true });
   game.finalTimer = setTimeout(hostFinalize, FINAL_WAIT); checkAllFinal();
  } else {
   try { hostConn.send({ t: 'final', score: game.score, errors: game.errors, typed: game.typed }); } catch {}
   resultTimer = setTimeout(() => { if (phase === 'wait') showResults(players.map(p => p.id === myId ? { ...p, score: game.score, errors: game.errors, typed: game.typed } : p)); }, RESULT_WAIT);
  }
 }

 /* ---------- canlı sıralama ---------- */
 function renderLanes() {
  if (!game) return;
  const list = players.map((p, i) => ({ ...p, i }));
  for (const p of list) if (p.id === myId) { p.score = game.score; p.errors = game.errors; }
  list.sort((a, b) => (b.score || 0) - (a.score || 0) || a.i - b.i);
  const lead = list.length ? (list[0].score || 0) : 0, scale = Math.max(30, Math.ceil((lead + 5) / 10) * 10);
  const keep = new Set();
  list.forEach((p, k) => {
   keep.add(p.id);
   let row = laneEls.get(p.id);
   if (!row) {
    const li = document.createElement('li'), rank = document.createElement('span'), name = document.createElement('span'), track = document.createElement('span'), fill = document.createElement('span'), count = document.createElement('span');
    li.className = 'lane'; rank.className = 'rank'; name.className = 'name'; track.className = 'track'; fill.className = 'fill'; count.className = 'count';
    track.append(fill); li.append(rank, name, track, count); $('lanes').append(li);
    row = { li, rank, name, fill, count }; laneEls.set(p.id, row);
   }
   row.li.style.order = k;
   row.li.classList.toggle('me', p.id === myId); row.li.classList.toggle('lead', k === 0 && (p.score || 0) > 0); row.li.classList.toggle('left', !!p.left);
   row.rank.textContent = (k + 1) + '.'; row.name.textContent = p.name + (p.id === myId ? ' ' + t('(sen)', '(you)') : '');
   row.fill.style.width = Math.min(100, (p.score || 0) / scale * 100) + '%'; row.count.textContent = p.score || 0;
  });
  for (const [id, row] of laneEls) if (!keep.has(id)) { row.li.remove(); laneEls.delete(id); }
 }

 /* ---------- özet ---------- */
 function showResults(list) {
  clearTimeout(resultTimer); if (game) { clearTimeout(game.finalTimer); clearInterval(game.timer); clearTimeout(game.cdTimer); }
  phase = 'summary'; $('countdown').classList.add('hidden'); $('countdown').style.fontSize = '';
  const rows = list.map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score || a.errors - b.errors || a.i - b.i);
  const top = rows[0], tied = rows.filter(r => r.score === top.score && r.errors === top.errors);
  const mine = rows.find(r => r.id === myId);
  let title, text;
  if (rows.length === 1) { title = t('Süre doldu.', "Time's up."); text = t(`${top.score} doğru kelime yazdın.`, `You typed ${top.score} correct words.`); }
  else if (tied.length > 1) { title = t('Beraberlik!', "It's a tie!"); text = t(`${tied.map(r => r.name).join(', ')} ${top.score} doğru kelimede eşitlendi.`, `${tied.map(r => r.name).join(', ')} tied at ${top.score} correct words.`); }
  else if (top.id === myId) { title = t('Kazandın!', 'You won!'); text = t(`${top.score} doğru kelimeyle birinci oldun.`, `You finished first with ${top.score} correct words.`); }
  else { title = t(`${top.name} kazandı!`, `${top.name} wins!`); text = t(`${top.score} doğru kelimeyle birinci oldu. Sen ${rows.indexOf(mine) + 1}. oldun (${mine ? mine.score : 0} kelime).`, `${top.name} finished first with ${top.score} correct words. You placed ${rows.indexOf(mine) + 1} (${mine ? mine.score : 0} words).`); }
  $('winnerTitle').textContent = title; $('winnerText').textContent = text;
  $('resultRows').replaceChildren(...rows.map((r, k) => {
   const tr = document.createElement('tr');
   if (r.id === myId) tr.className = 'me'; if (rows.length > 1 && r === top && tied.length === 1) tr.classList.add('winner');
   const acc = r.typed ? '%' + fmt(r.score / r.typed * 100) : '—';
   const cells = [(k + 1) + '.', r.name + (r.left ? t(' (ayrıldı)', ' (left)') : ''), r.score, r.errors, acc, fmt(r.score / DURATION, 2)];
   for (const c of cells) { const td = document.createElement('td'); td.textContent = c; tr.append(td); }
   return tr;
  }));
  $('backToRoom').classList.toggle('hidden', !isHost);
  $('summaryHint').textContent = isHost ? '' : t('Oda sahibi yeni tur açınca odaya otomatik dönersin.', 'You return to the room automatically when the host opens a new round.');
  show('summary'); window.scrollTo({ top: 0 });
 }

 /* ---------- düğmeler ---------- */
 $('createRoom').onclick = createRoom; $('joinRoom').onclick = joinRoom;
 $('startBattle').onclick = hostStart; $('copyLink').onclick = copyLink;
 $('leaveRoom').onclick = () => leave(); $('leaveSummary').onclick = () => leave(); $('backToRoom').onclick = backToRoom;
 $('codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(); });
 $('nameInput').addEventListener('keydown', e => { if (e.key === 'Enter') ($('codeInput').value.trim() ? joinRoom : createRoom)(); });
 addEventListener('pagehide', () => { try { peer && peer.destroy(); } catch {} });

 const invited = new URLSearchParams(location.search).get('oda');
 if (invited) { $('codeInput').value = invited.slice(0, 5).toUpperCase(); $('nameInput').focus(); }
 show('home');
})();
