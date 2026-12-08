// Сервер игры «Бесить Учителя»: один класс на 15 парт, чат, вход/выход, действия игроков.
// Запуск: npm install && npm start   (порт берётся из переменной PORT, на Render она задаётся сама)
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const SEATS = 15;
const K = Number(process.env.SPEED) || 1; // для проверки: ускоряет урок
const players = new Map(); // id -> {ws,id,nick,look,cell,stars,x,z,ry,sit,act,lastChat}
let nextId = 1;
// общий класс: одинаковый для всех игроков
let seed = Math.floor(Math.random() * 1e9);          // из него все игроки одинаково строят ботов
const variants = Array(SEATS).fill(0);               // сколько раз на парте менялся бот
const bstars = Array(SEATS).fill(0);                 // звёзды ботов
const busy = Array(SEATS).fill(0);                   // до какого времени бот занят (был у доски)
let topicCount = 20;
const LINES = 5, LINE_MS = 11000 / K;
const L = { order: [], topic: 0, line: 0, lineAt: 0, callAt: 0, hold: false, holdUntil: 0, who: 0, sess: null };
const bcast = m => { for (const p of players.values()) send(p.ws, m); };
const shuffled = n => { const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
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
    if (!h) { // по очереди: тот, кого вызывали давнее всех
      const m = Math.min(...humans.map(x => x.lastCall)), c = humans.filter(x => x.lastCall === m);
      h = c[Math.floor(Math.random() * c.length)];
    }
    h.lastCall = now; h.hand = false; bcast({ t: 'hand', id: h.id, on: false });
    L.hold = true; L.who = h.id; L.holdUntil = now + 30000 / K;
    L.sess = { kind: 'h', id: h.id, nick: h.nick, phase: 'call', k: 0, q: '', pick: '', ok: false, marks: [], at: now };
    bcast({ t: 'call', kind: 'h', id: h.id, topic: L.topic });
  } else if (cells.length) {
    const cell = cells[Math.floor(Math.random() * cells.length)];
    let right = 0; for (let i = 0; i < 5; i++) if (Math.random() < 0.45) right++;
    const seed2 = Math.floor(Math.random() * 1e9);
    bstars[cell] += right; busy[cell] = now + (right ? 80000 : 120000) / K;
    L.hold = true; L.who = 0; L.holdUntil = now + 60000 / K;
    L.sess = { kind: 'b', cell, seed: seed2, right, topic: L.topic, at: now };
    bcast({ t: 'call', kind: 'b', cell, seed: seed2, right, topic: L.topic });
  } else L.callAt = now + 10000 / K;
}
setInterval(() => {
  if (!players.size) return;
  const now = Date.now();
  if (L.hold) { if (now >= L.holdUntil) lessonNext(); return; }
  if (now >= L.callAt) { doCall(); return; }
  if (now >= L.lineAt) { if (++L.line >= LINES) { lessonNext(); return; } L.lineAt = now + LINE_MS; bcast({ t: 'lesson', topic: L.topic, line: L.line }); }
}, 400);
// «пульс»: клиент по нему замечает, что связь пропала, и переподключается
setInterval(() => bcast({ t: 'tick' }), 5000);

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
  if (url === '/health') { res.writeHead(200); res.end('ok ' + players.size); return; }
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
const others = (id, m) => { for (const p of players.values()) if (p.id !== id) send(p.ws, m); };

wss.on('connection', ws => {
  let me = null;
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'join' && !me) {
      const used = new Set([...players.values()].map(p => p.cell));
      const free = [...Array(SEATS).keys()].filter(c => !used.has(c));
      if (!free.length) { send(ws, { t: 'full' }); ws.close(); return; }
      me = { ws, id: nextId++, nick: str(m.nick, 14).trim() || 'Игрок', look: cleanLook(m.look),
        cell: free[Math.floor(Math.random() * free.length)], stars: num(m.stars, 0, 9999) | 0,
        x: 0, z: 0, ry: 0, pt: 0, w: false, hand: false, handAt: 0, lastCall: 0, sit: true, act: 'сидит за партой', lastChat: 0 };
      if (typeof m.topics === 'number') topicCount = Math.max(1, Math.min(200, m.topics | 0));
      send(ws, { t: 'welcome', id: me.id, cell: me.cell, players: [...players.values()].map(pub),
        seed, variants, bstars, lesson: { topic: L.topic, line: L.line },
        session: L.hold && L.sess ? { ...L.sess, age: Date.now() - L.sess.at } : null });
      const first = players.size === 0;
      players.set(me.id, me);
      if (first) lessonNext();
      others(me.id, { t: 'join', p: pub(me) });
      console.log('вошёл', me.nick, 'место', me.cell, 'онлайн', players.size);
    } else if (!me) return;
    else if (m.t === 'chat') {
      const now = Date.now();
      if (now - me.lastChat < 600) return;
      me.lastChat = now;
      const text = str(m.text, 80).trim();
      if (text) others(me.id, { t: 'chat', id: me.id, nick: me.nick, text });
    } else if (m.t === 'back') {
      me.away = false;
      if (L.hold && L.who === me.id) lessonNext();
    } else if (m.t === 'hand') {
      me.hand = !!m.on; me.handAt = Date.now();
      others(me.id, { t: 'hand', id: me.id, on: me.hand });
    } else if (m.t === 'bdone') {
      if (L.hold && L.sess && L.sess.kind === 'b' && L.sess.cell === (m.cell | 0)) lessonNext();
    } else if (m.t === 'q' || m.t === 'ans') {
      if (L.hold && L.who === me.id) {
        const k = num(m.k, 1, 5) | 0, q = str(m.q, 200), pick = str(m.pick, 200), ok = !!m.ok;
        if (L.sess) {
          if (m.t === 'q') { if (k === 1) L.sess.marks = []; Object.assign(L.sess, { phase: 'q', k, q }); }
          else { L.sess.marks.push(ok ? '✓' : '✗'); Object.assign(L.sess, { phase: 'ans', k, q, pick, ok }); }
        }
        L.holdUntil = Date.now() + 60000 / K;
        others(me.id, { t: m.t, nick: me.nick, k, q, pick, ok });
      }
    } else if (m.t === 'done') {
      const n = num(m.n, 0, 5) | 0;
      if (L.hold && L.who === me.id) L.holdUntil = Date.now() + 15000 / K;
      others(me.id, { t: 'done', id: me.id, nick: me.nick, n });
      // все ответы неверные: игрок идёт в угол, а урок продолжается без него
      if (n === 0) { me.away = true; if (L.hold && L.who === me.id) lessonNext(); }
    } else if (m.t === 'st') {
      me.x = num(m.x, -20, 20); me.z = num(m.z, -20, 20); me.ry = num(m.ry, -1000, 1000);
      me.pt = num(m.pt, -3, 3); me.w = !!m.w;
      me.sit = !!m.sit; me.act = str(m.act, 40); me.stars = num(m.stars, 0, 9999) | 0;
      others(me.id, { t: 'st', id: me.id, x: me.x, z: me.z, ry: me.ry, pt: me.pt, w: me.w, sit: me.sit, act: me.act, stars: me.stars });
    }
  });
  ws.on('close', () => {
    if (!me) return;
    players.delete(me.id);
    variants[me.cell]++; bstars[me.cell] = 0; busy[me.cell] = 0;
    others(me.id, { t: 'leave', id: me.id, nick: me.nick, cell: me.cell, variant: variants[me.cell] });
    if (L.hold && L.who === me.id) lessonNext();
    console.log('вышел', me.nick, 'онлайн', players.size);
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
}, 25000);

server.listen(PORT, () => console.log('Сервер слушает порт', PORT));
