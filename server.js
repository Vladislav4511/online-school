// Сервер игры «Бесить Учителя»: один класс на 15 парт, чат, вход/выход, действия игроков.
// Запуск: npm install && npm start   (порт берётся из переменной PORT, на Render она задаётся сама)
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const SEATS = 15;
const K = Number(process.env.SPEED) || 1; // для проверки: ускоряет урок
const rooms = []; // у каждого класса (15 парт) свои игроки, боты и урок
let nextId = 1;
const shuffled = n => { const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const LINES = 5, LINE_MS = 11000 / K;
function Room() {
const players = new Map(); // id -> {ws,id,nick,look,cell,stars,x,z,ry,sit,act,lastChat}
let seed = Math.floor(Math.random() * 1e9);
const variants = Array(SEATS).fill(0), bstars = Array(SEATS).fill(0), busy = Array(SEATS).fill(0);
let topicCount = 20;
const L = { order: [], topic: 0, line: 0, lineAt: 0, callAt: 0, hold: false, holdUntil: 0, who: 0, sess: null };
const bcast = m => { for (const p of players.values()) send(p.ws, m); };
const others = (id, m) => { for (const p of players.values()) if (p.id !== id) send(p.ws, m); };
function lessonNext() {
  if (!L.order.length) L.order = shuffled(topicCount);
  L.topic = L.order.pop(); L.line = 0; L.hold = false; L.who = 0; L.sess = null;
  const now = Date.now(); L.lineAt = now + LINE_MS; L.callAt = now + (24000 + Math.random() * 16000) / K;
  bcast({ t: 'lesson', topic: L.topic, line: 0 });
}
function doCall() {
  const now = Date.now(), humans = [...players.values()].filter(p => !p.away);
  const cells = [...Array(SEATS).keys()].filter(c => busy[c] < now && ![...players.values()].some(h => h.cell === c));
  const hands = humans.filter(h => h.hand).sort((a, b) => a.handAt - b.handAt);   // поднятая рука: вызываем первым
  const human = hands.length > 0 || (humans.length > 0 && (Math.random() < 0.6 || !cells.length));
  if (human) {
    let h = hands[0];
    if (!h) { // справедливо: кого 3 раза подряд не вызывали, у того шанс выше; кого только что вызвали, у того ниже
      const wt = x => (x.missed >= 3 ? 3 : 1) * (x.recent > 0 ? 0.35 : 1);
      let r = Math.random() * humans.reduce((a, x) => a + wt(x), 0);
      h = humans[humans.length - 1];
      for (const x of humans) { r -= wt(x); if (r <= 0) { h = x; break; } }
    }
    for (const x of humans) { if (x === h) { x.missed = 0; x.recent = 2; } else { x.missed++; x.recent = Math.max(0, x.recent - 1); } }
    h.lastCall = now; h.hand = false; bcast({ t: 'hand', id: h.id, on: false });
    L.hold = true; L.who = h.id; L.holdUntil = now + 30000 / K;
    L.sess = { kind: 'h', id: h.id, nick: h.nick, phase: 'call', k: 0, q: '', pick: '', ok: false, marks: [], at: now };
    bcast({ t: 'call', kind: 'h', id: h.id, topic: L.topic });
  } else if (cells.length) {
    for (const x of humans) { x.missed++; x.recent = Math.max(0, x.recent - 1); }
    const cell = cells[Math.floor(Math.random() * cells.length)];
    let right = 0; for (let i = 0; i < 5; i++) if (Math.random() < 0.45) right++;
    const seed2 = Math.floor(Math.random() * 1e9);
    busy[cell] = now + (right ? 80000 : 120000) / K;
    L.hold = true; L.who = 0; L.holdUntil = now + 60000 / K;
    L.sess = { kind: 'b', cell, seed: seed2, right, topic: L.topic, at: now };
    bcast({ t: 'call', kind: 'b', cell, seed: seed2, right, topic: L.topic });
  } else L.callAt = now + 10000 / K;
}
const tm2 = setInterval(() => {
  if (!players.size) return;
  const now = Date.now();
  if (L.hold) { if (now >= L.holdUntil) lessonNext(); return; }
  if (now >= L.callAt) { doCall(); return; }
  if (now >= L.lineAt) { if (++L.line >= LINES) { lessonNext(); return; } L.lineAt = now + LINE_MS; bcast({ t: 'lesson', topic: L.topic, line: L.line }); }
}, 400);
const timer = setInterval(() => { if (players.size) bcast({ t: 'tick' }); }, 5000);
const tmBen = setInterval(() => { // боты очень редко достают телефон с Беном (5%)
  if (!players.size || Math.random() >= 0.05 || Date.now() - (api.lastBen || 0) < 30000) return;
  const cells = [...Array(SEATS).keys()].filter(c => ![...players.values()].some(h => h.cell === c));
  if (!cells.length) return;
  api.lastBen = Date.now(); const y = !L.hold; if (y) { L.lineAt += 5200 / K; L.callAt += 5200 / K; }
  bcast({ t: 'ben', cell: cells[Math.floor(Math.random() * cells.length)], y });
}, 6000);
const api = { lastYell: 0, lastBen: 0, players, variants, bstars, busy, L, bcast, others, lessonNext, get seed() { return seed; },
  setTopics(n) { topicCount = n; }, stop() { clearInterval(timer); clearInterval(tm2); clearInterval(tmBen); } };
return api;
}
const fs = require('fs');
const path = require('path');
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/igra.html': ['index.html', 'text/html; charset=utf-8', true], // файл игры для скачивания: онлайн уже внутри
  '/manifest.json': ['manifest.json', 'application/manifest+json'],
  '/sw.js': ['sw.js', 'text/javascript'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
};
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') { res.writeHead(200); res.end('ok ' + rooms.reduce((n, r) => n + r.players.size, 0)); return; }
  const f = FILES[url];
  if (!f) { res.writeHead(404); res.end('Не найдено'); return; }
  fs.readFile(path.join(__dirname, f[0]), (err, data) => {
    if (err) { res.writeHead(404); res.end('Нет файла ' + f[0]); return; }
    const head = { 'Content-Type': f[1], 'Cache-Control': 'no-cache' };
    if (f[0] === 'index.html') {
      // игра сама узнаёт адрес сервера: тот же, с которого её открыли
      const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0] === 'https' ? 'wss' : 'ws';
      data = data.toString('utf8').replace("const SERVER_DEFAULT=''", "const SERVER_DEFAULT='" + proto + '://' + req.headers.host + "'");
      if (f[2]) head['Content-Disposition'] = 'attachment; filename="Besit-Uchitelya.html"';
    }
    res.writeHead(200, head);
    res.end(data);
  });
});
const wss = new WebSocketServer({ server, maxPayload: 4096 });

const num = (v, lo, hi, d = 0) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').slice(0, n);

// внешний вид: только числа-цвета, логические значения и короткие слова
function cleanLook(l) {
  const out = {};
  if (l && typeof l === 'object') {
    for (const k of Object.keys(l).slice(0, 16)) {
      const v = l[k];
      if (typeof v === 'number') out[str(k, 12)] = Math.max(0, Math.min(0xffffff, v | 0));
      else if (typeof v === 'boolean') out[str(k, 12)] = v;
      else if (typeof v === 'string' && /^[a-z]{1,12}$/.test(v)) out[str(k, 12)] = v;
    }
  }
  return out;
}
const pub = p => ({ hand: p.hand, id: p.id, nick: p.nick, look: p.look, cell: p.cell, stars: p.stars, x: p.x, z: p.z, ry: p.ry, pt: p.pt, w: p.w, sit: p.sit, act: p.act });
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };

wss.on('connection', ws => {
  let me = null, R = null;
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'join' && !me) {
      // класс: первый, где есть свободная парта; если все заняты, создаётся новый пустой класс
      let newRoom = false;
      R = rooms.find(r => r.players.size < SEATS);
      if (!R) { R = Room(); rooms.push(R); newRoom = rooms.length > 1; }
      const used = new Set([...R.players.values()].map(p => p.cell));
      const free = [...Array(SEATS).keys()].filter(c => !used.has(c));
      const row = Math.min(...free.map(c => Math.floor(c / 5)));          // сначала 1-й ряд, потом 2-й, потом 3-й
      const best = free.filter(c => Math.floor(c / 5) === row);
      me = { ws, id: nextId++, nick: str(m.nick, 14).trim() || 'Игрок', look: cleanLook(m.look),
        cell: best[Math.floor(Math.random() * best.length)], stars: num(m.stars, 0, 9999) | 0,
        x: 0, z: 0, ry: 0, pt: 0, w: false, hand: false, handAt: 0, lastCall: 0, missed: 0, recent: 0, sit: true, act: 'сидит за партой', lastChat: 0 };
      if (typeof m.topics === 'number') R.setTopics(Math.max(1, Math.min(200, m.topics | 0)));
      const { L, variants, bstars } = R;
      send(ws, { t: 'welcome', id: me.id, cell: me.cell, players: [...R.players.values()].map(pub), newRoom,
        seed: R.seed, variants, bstars, lesson: { topic: L.topic, line: L.line },
        session: L.hold && L.sess ? { ...L.sess, age: Date.now() - L.sess.at } : null });
      const first = R.players.size === 0;
      R.players.set(me.id, me);
      if (first) R.lessonNext();
      R.others(me.id, { t: 'join', p: pub(me) });
      console.log('вошёл', me.nick, 'место', me.cell, 'онлайн', R.players.size, 'класс', rooms.indexOf(R) + 1);
    } else if (!me) return;
    else if (m.t === 'chat') {
      const now = Date.now();
      if (now - me.lastChat < 600) return;
      me.lastChat = now;
      const text = str(m.text, 80).trim();
      if (text) R.others(me.id, { t: 'chat', id: me.id, nick: me.nick, text });
    } else if (m.t === 'back') {
      me.away = false;
      if (R.L.hold && R.L.who === me.id) R.lessonNext();
    } else if (m.t === 'hand') {
      me.hand = !!m.on; me.handAt = Date.now();
      R.others(me.id, { t: 'hand', id: me.id, on: me.hand });
    } else if (m.t === 'bdone') {
      if (R.L.hold && R.L.sess && R.L.sess.kind === 'b' && R.L.sess.cell === (m.cell | 0)) { R.bstars[R.L.sess.cell] += R.L.sess.right; R.lessonNext(); }
    } else if (m.t === 'q' || m.t === 'ans') {
      if (R.L.hold && R.L.who === me.id) {
        const k = num(m.k, 1, 5) | 0, q = str(m.q, 200), pick = str(m.pick, 200), ok = !!m.ok;
        if (R.L.sess) {
          if (m.t === 'q') { if (k === 1) R.L.sess.marks = []; Object.assign(R.L.sess, { phase: 'q', k, q }); }
          else { R.L.sess.marks.push(ok ? '✓' : '✗'); Object.assign(R.L.sess, { phase: 'ans', k, q, pick, ok }); }
        }
        R.L.holdUntil = Date.now() + 60000 / K;
        R.others(me.id, { t: m.t, nick: me.nick, k, q, pick, ok });
      }
    } else if (m.t === 'done') {
      const n = num(m.n, 0, 5) | 0;
      if (R.L.hold && R.L.who === me.id) R.L.holdUntil = Date.now() + 15000 / K;
      R.others(me.id, { t: 'done', id: me.id, nick: me.nick, n });
      // все ответы неверные: игрок идёт в угол, а урок продолжается без него
      if (n === 0) { me.away = true; if (R.L.hold && R.L.who === me.id) { R.L.holdUntil = Date.now() + 6000 / K; setTimeout(() => { if (R.L.hold && R.L.who === me.id) R.lessonNext(); }, 4500 / K); } }
    } else if (m.t === 'ts') {
      // реплика учителя игроку (угол, наказание): показываем остальным
      R.others(me.id, { t: 'ts', x: str(m.x, 160), k: Array.isArray(m.k) ? m.k.slice(0, 2).map(v => str(v, 60)) : null });
    } else if (m.t === 'gg') {
      // игра на гитаре: остальные видят те же ноты и попадания
      if (R.L.hold && R.L.who === me.id) {
        const o = { t: 'gg', id: me.id, nick: me.nick, a: m.a };
        if (m.a === 's') { o.d = num(m.d, 0, 3) | 0; o.l = Array.isArray(m.l) ? m.l.slice(0, 40).map(x => num(x, 0, 3) | 0) : []; }
        else if (m.a === 'h') o.i = num(m.i, 0, 60) | 0;
        else if (m.a !== 'e') return;
        R.others(me.id, o);
      }
    } else if (m.t === 'pk') {
      const v3 = x => Array.isArray(x) && x.length === 3 && x.every(n => typeof n === 'number' && isFinite(n));
      if (v3(m.p) && v3(m.v)) R.others(me.id, { t: 'pk', p: m.p.map(n => num(n, -30, 30)), v: m.v.map(n => num(n, -40, 40)) });
    } else if (m.t === 'prank' && m.k === 'ben') {
      const now = Date.now();
      if (now - (R.lastBen || 0) > 4500) {
        R.lastBen = now; const y = !R.L.hold;
        if (y) { R.L.lineAt += 5200 / K; R.L.callAt += 5200 / K; }
        R.bcast({ t: 'ben', id: me.id, nick: me.nick, y });
      }
    } else if (m.t === 'prank' && m.k === 'guitar') {
      // гитара: учитель вызывает играть к доске, если сейчас никто не отвечает
      const now = Date.now();
      if (!R.L.hold && !me.away && now - (R.lastGtr || 0) > 8000) {
        R.lastGtr = now; R.L.hold = true; R.L.who = me.id; R.L.holdUntil = now + 100000 / K;
        R.L.sess = { kind: 'h', id: me.id, nick: me.nick, phase: 'call', k: 0, q: '', pick: '', ok: false, marks: [], at: now };
        R.bcast({ t: 'gtr', id: me.id, nick: me.nick });
        setTimeout(() => { if (R.L.hold && R.L.who === me.id) { me.hand = false; R.bcast({ t: 'call', kind: 'h', id: me.id, topic: R.L.topic }); } }, 5200 / K);
      } else send(ws, { t: 'gtrno' });
    } else if (m.t === 'prank' && m.k === 'teacher') {
      // учитель кричит на весь класс; если кто-то отвечает у доски, он игнорирует; через 2 секунды урок продолжается
      const now = Date.now();
      if (!R.L.hold && now - (R.lastYell || 0) > 2500) {
        R.lastYell = now; R.L.lineAt += 2400 / K; R.L.callAt += 2400 / K;
        R.bcast({ t: 'yell', x: Math.random() < 0.5 ? 'КТО ЭТО СДЕЛАЛ?!?' : 'ПРЕКРАТИТЕ!!!' });
      }
    } else if (m.t === 'st') {
      me.x = num(m.x, -20, 20); me.z = num(m.z, -20, 20); me.ry = num(m.ry, -1000, 1000);
      me.pt = num(m.pt, -3, 3); me.w = !!m.w;
      me.sit = !!m.sit; me.act = str(m.act, 40); me.stars = num(m.stars, 0, 9999) | 0;
      R.others(me.id, { t: 'st', id: me.id, x: me.x, z: me.z, ry: me.ry, pt: me.pt, w: me.w, sit: me.sit, act: me.act, stars: me.stars });
    }
  });
  ws.on('close', () => {
    if (!me) return;
    R.players.delete(me.id);
    R.variants[me.cell]++; R.bstars[me.cell] = 0; R.busy[me.cell] = 0;
    R.others(me.id, { t: 'leave', id: me.id, nick: me.nick, cell: me.cell, variant: R.variants[me.cell] });
    if (R.L.hold && R.L.who === me.id) R.lessonNext();
    console.log('вышел', me.nick, 'онлайн', R.players.size);
    if (!R.players.size) { R.stop(); rooms.splice(rooms.indexOf(R), 1); }
  });
  ws.on('error', () => {});
});

// проверка связи: убирает «зависших» игроков и не даёт бесплатному хостингу закрыть соединение
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 10000);

server.listen(PORT, () => console.log('Сервер слушает порт', PORT));
