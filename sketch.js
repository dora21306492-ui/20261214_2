/* =====================================================================
   sketch.js：p5.js 主迴圈、小地圖、手帳介面、捏角色、多人連線（第二階段）
   ===================================================================== */
'use strict';

const SERVER_URL = 'https://cfchen58.synology.me:3443';   // 老師的全班共用伺服器
const $ = id => document.getElementById(id);
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
const hex = n => '#' + n.toString(16).padStart(6, '0');
const clip = (s, n) => Array.from(String(s || '')).slice(0, n).join('');

// ---------- 玩家資料 ----------
let app = World.cleanApp(load('hcb-app', null) || { skin: 2, pet: 'corgi' });
let myName = clip(load('hcb-name', ''), 12);
let joined = false, creatorMode = 'new';

// ---------- 捏角色面板 ----------
const PRESETS = [['男孩', { style: 'side', bangs: true }], ['女孩', { style: 'twin', len: 1, bangs: true }], ['中性', { style: 'bob', bangs: false }]];
const STYLES = [['side', '旁分短髮'], ['bob', '鮑伯頭'], ['spiky', '刺刺頭'], ['curly', '捲髮'], ['bun', '丸子頭'], ['buns', '雙丸子'], ['ponytail', '馬尾'], ['twin', '雙馬尾'], ['braid', '側編辮子']];
const EYES = [['round', '圓眼'], ['big', '閃亮大眼'], ['smile', '瞇瞇眼'], ['sleepy', '睏睏眼']];
const OUTFIT_NAMES = [['tee', '輕便 T 恤短褲'], ['hoodie', '帽 T 牛仔褲'], ['overall', '吊帶褲'], ['jacket', '防風外套']];
const LEN_NAMES = ['短', '中', '長'];
const TAILS = ['ponytail', 'twin', 'braid'];
let preset = load('hcb-preset', 0);

function opt(label, on, fn, extra = '') {
  const b = document.createElement('button'); b.className = 'opt' + (on ? ' on' : '') + extra; b.textContent = label; b.onclick = fn; return b;
}
function dot(color, on, fn, label, sm) {
  const b = document.createElement('button'); b.className = 'dot' + (on ? ' on' : '') + (sm ? ' sm' : ''); b.style.background = color; b.setAttribute('aria-label', label); b.onclick = fn; return b;
}
function fill(id, nodes) { const el = $(id); el.textContent = ''; nodes.forEach(n => el.append(n)); }
function change(patch) { app = World.cleanApp({ ...app, ...patch }); World.setAppearance(app); renderCreator(); }
function renderCreator() {
  fill('presetOpts', PRESETS.map((p, i) => opt(p[0], preset === i, () => { preset = i; change(p[1]); })));
  fill('skinDots', World.SKINS.map((c, i) => dot(hex(c), app.skin === i, () => change({ skin: i }), '膚色 ' + (i + 1))));
  fill('styleOpts', [...STYLES.map(s => opt(s[1], app.style === s[0], () => change({ style: s[0] }))), opt('瀏海', app.bangs, () => change({ bangs: !app.bangs }))]);
  fill('lenOpts', LEN_NAMES.map((n, i) => opt(n, app.len === i, () => change({ len: i }))));
  $('lenSec').hidden = !TAILS.includes(app.style);
  fill('hairDots', World.HAIRS.map((c, i) => dot(hex(c), app.hairColor === i, () => change({ hairColor: i }), '髮色 ' + (i + 1))));
  fill('eyeOpts', [...EYES.map(e => opt(e[1], app.eyes === e[0], () => change({ eyes: e[0] }))), opt('眼鏡', app.glasses, () => change({ glasses: !app.glasses })), opt('雀斑', app.freckles, () => change({ freckles: !app.freckles }))]);
  fill('outfitOpts', OUTFIT_NAMES.map(o => opt(o[1], app.outfit === o[0], () => change({ outfit: o[0] }))));
  fill('clothDots', World.CLOTH.map((c, i) => dot(hex(c), app.color === i, () => change({ color: i }), '衣服顏色 ' + (i + 1))));
  fill('localOpts', ORDER.map(id => { const got = !!prog.stamps[id]; const b = opt(COUNTRY[id].outfit + (got ? '' : '（未解鎖）'), app.outfit === id, () => change({ outfit: id })); b.disabled = !got; return b; }));
  const pets = [['none', '不帶寵物'], ...Object.entries(World.PETS).filter(([k]) => !k.startsWith('m_') || ORDER.some(id => COUNTRY[id].pet === k && prog.stamps[id])).map(([k, p]) => [k, p.name])];
  fill('petOpts', pets.map(([k, n]) => opt(n, app.pet === k, () => change({ pet: k, petColor: 0 }))));
  const P = World.PETS[app.pet];
  fill('petDots', P ? [...new Set(P.cols)].map((c, i) => dot(hex(c), app.petColor === i, () => change({ petColor: i }), P.name + ' 毛色 ' + (i + 1), true)) : []);
}
$('nick').addEventListener('input', () => $('nickErr').textContent = '');

function openCreator(mode) {
  creatorMode = mode;
  $('creatorTitle').textContent = mode === 'dress' ? '更衣室' : '捏一個旅人';
  $('goBtn').textContent = mode === 'dress' ? '換好了' : '出發旅行';
  $('nick').value = myName;
  document.body.classList.add('creating', 'editing');
  World.setEnabled(false); World.setShowcase(true);
  renderCreator();
}
function closeCreator() {
  const n = $('nick').value.trim();
  if (!n) { $('nickErr').textContent = '請先取一個暱稱'; $('nick').focus(); return; }
  if (/[\u0000-\u001f\u007f]/.test(n)) { $('nickErr').textContent = '暱稱裡有不能用的字元'; return; }
  const renamed = n !== myName;
  myName = clip(n, 12);
  save('hcb-name', myName); save('hcb-app', app); save('hcb-preset', preset);
  document.body.classList.remove('creating', 'editing');
  World.setShowcase(false); World.setEnabled(true);
  if (!prog.start) { prog.start = Date.now(); saveProg(); }
  if (!joined) { joined = true; Net.connect(); addChat({ sys: true, text: '歡迎來到好厝邊島！走過橋就能到鄰近的國家。' }); }
  else { Net.sendLook(); if (renamed) Net.rename(myName); }
  if (!Net.online) renderOnline([]);
  updatePlate(); lastArrive = null;
  setTimeout(() => checkEntry(World.region()), 400);
  if (creatorMode === 'new' && !load('hcb-tut', false) && tutIdx < 0) setTimeout(startTut, 250);
}
$('goBtn').onclick = closeCreator;
$('startBtn').onclick = () => { stopIntro(); $('intro').classList.add('hide'); openCreator('new'); };

// ---------- 多人連線：只透過老師的 mp.js ----------
const peers = new Map();        // id → { name, look, app }
const bubbles = new Map();      // id 或 'me' → { text, until }
const stickers = new Map();     // id 或 'me' → { type, until }
const STK = { wave: ['揮手', '#ffe3a3'], heart: ['愛心', '#fde4ea'], cheer: ['加油', '#dcf0e3'], laugh: ['哈哈', '#dcefec'] };
// 自訂訊息的「送的人」：有的版本是 id 字串，有的是 { id, name } 物件，這裡統一成 id
const fromId = f => (f && typeof f === 'object') ? (f.id !== undefined ? f.id : f.socketId) : f;
const isMe = f => { const id = fromId(f); return id === undefined || id === MP.me || (MP.socket && id === MP.socket.id); };
// 資料有時會包在 { type, data } 裡，拆開
const unwrap = d => (d && typeof d === 'object' && d.data !== undefined && d.type !== undefined) ? d.data : d;
const Net = {
  ok: typeof MP !== 'undefined',
  online: false, sentAt: 0, lastKey: '', lookTimer: null,
  status(text) { $('netStatus').textContent = text; $('introNet').textContent = text; },
  connect() {
    if (!this.ok) { this.status('單人模式：找不到老師的伺服器（mp.js 沒有載入）'); return; }
    try {
      MP.on('status', (state, text) => {
        this.online = state === 'online';
        this.status(this.online ? '已連上老師的伺服器' : (text || String(state)));
        if (!this.online) { World.remoteIds().forEach(id => World.removeRemote(id)); peers.clear(); renderOnline([]); }
      });
      MP.on('welcome', info => { if (info && info.name && info.name !== myName) this.rename(myName); this.sendLook(); this.progress(); });
      MP.on('rank', list => renderRank(list));
      MP.onMessage('finish', (data, from) => { if (isMe(from)) return; from = fromId(from); const p = peers.get(from); toast(`${p && p.name ? p.name : '有位旅人'} 完成了六國之旅！天燈升空了`); const pos = World.remotePos(from); World.releaseLanterns(10, pos || World.player.position, 5); World.fireworks(2, pos || World.player.position); });
      MP.on('players', list => this.onPlayers(list));
      MP.on('chat', m => addChat(m, true));
      MP.onMessage('look', (data, from) => {
        if (isMe(from)) return; from = fromId(from); data = unwrap(data);
        const p = peers.get(from) || {}; p.app = World.cleanApp(data); peers.set(from, p);
        World.setRemoteApp(from, p.app);
      });
      MP.onMessage('emote', (data, from) => {
        if (isMe(from)) return; from = fromId(from); data = unwrap(data);
        if (!data || !STK[data.type]) return;
        World.emote(from, data.type); stickers.set(from, { type: data.type, until: performance.now() + 2500 });
      });
      MP.connect(SERVER_URL, { name: myName, look: app.color, room: '' });
      this.status('連線中…');
    } catch (e) { console.error(e); this.status('單人模式：連線時發生錯誤'); }
  },
  onPlayers(list) {
    if (!Array.isArray(list)) return;
    const seen = new Set(); let newcomer = false;
    list.forEach(q => {
      if (!q || q.me || q.id === MP.me || q.id === undefined) return;
      if (!Number.isFinite(q.x) || !Number.isFinite(q.z)) return;
      seen.add(q.id);
      if (!peers.has(q.id)) { peers.set(q.id, {}); newcomer = true; }
      const p = peers.get(q.id); p.name = clip(q.name || '旅人', 12); p.look = Number.isInteger(q.look) ? q.look : 0;
      const isNew = !World.remotePos(q.id);
      World.upsertRemote(q.id, q.x, q.z, Number.isFinite(q.r) ? q.r : 0);
      if (isNew) World.setRemoteApp(q.id, p.app || { color: Math.abs(p.look) % 6, pet: 'none' });
    });
    World.remoteIds().forEach(id => { if (!seen.has(id)) { World.removeRemote(id); peers.delete(id); } });
    if (newcomer) this.sendLook();      // 有新朋友加入，就把自己的樣子再告訴大家一次
    renderOnline(list);
  },
  sendLook() {
    if (!this.ok || typeof MP === 'undefined' || !MP.joined) return;
    clearTimeout(this.lookTimer);
    this.lookTimer = setTimeout(() => { try { MP.send('look', app); } catch (e) {} }, 400);
  },
  rename(n) { try { if (this.ok && MP.joined && MP.rename) MP.rename(n); } catch (e) {} },
  tick() {                                   // 自己的位置：有變化才送，最多每秒 10 次
    if (!this.ok || typeof MP === 'undefined' || !MP.joined) return;
    const now = performance.now(), s = World.state();
    const key = s.x.toFixed(2) + ',' + s.z.toFixed(2) + ',' + s.r.toFixed(2);
    if (key !== this.lastKey && now - this.sentAt > 100) { this.lastKey = key; this.sentAt = now; try { MP.move(s.x, s.z, s.r); } catch (e) {} }
  },
  progress() { if (this.ok && typeof MP !== 'undefined' && MP.joined) try { MP.progress(stampCount(), firstCount()); } catch (e) {} },
  finish() { if (this.ok && typeof MP !== 'undefined' && MP.joined) try { MP.send('finish', {}); } catch (e) {} },
  chat(text) { if (this.ok && MP.joined) { try { MP.chat(text); return true; } catch (e) {} } return false; },
  emote(type) { if (this.ok && MP.joined) try { MP.send('emote', { type }); } catch (e) {} },
};
function renderOnline(list) {
  const el = $('onlineList'); el.textContent = '';
  const rows = [{ name: myName || '你', me: true, color: hex(World.CLOTH[app.color]) }];
  (list || []).forEach(q => { if (q && !(q.me || q.id === (typeof MP !== 'undefined' && MP.me))) rows.push({ name: clip(q.name || '旅人', 12), color: hex(World.CLOTH[Math.abs(q.look | 0) % 6]) }); });
  rows.forEach(r => { const d = document.createElement('div'); if (r.me) d.className = 'me'; const i = document.createElement('i'); i.style.background = r.color; d.append(i, document.createTextNode(r.name + (r.me ? '（你）' : ''))); el.append(d); });
  $('onlineCount').textContent = rows.length + ' 人'; updatePlate(rows.length);
}

// ---------- 留言板、泡泡、表情 ----------
function addChat(m, live) {
  if (!m || typeof m.text !== 'string') return;
  const row = document.createElement('div');
  if (m.sys) { row.className = 'sys'; row.textContent = '・' + clip(m.text, 120); }
  else {
    const who = document.createElement('b'); who.textContent = clip(m.name || '旅人', 12) + '：';
    row.append(who, document.createTextNode(clip(m.text, 80)));
    if (live) {                               // 說話的人頭上冒泡泡 5 秒
      let id = m.id;
      if (id === undefined) id = m.name === myName ? 'me' : [...peers.entries()].find(([, p]) => p.name === m.name)?.[0];
      if (typeof MP !== 'undefined' && id === MP.me) id = 'me';
      if (id !== undefined) bubbles.set(id, { text: clip(m.text, 40), until: performance.now() + 5000 });
    }
  }
  if (live && isTouch) showLastChat(m.sys ? '' : clip(m.name || '旅人', 12), clip(m.text, 40));
  const log = $('chatLog'); log.append(row); while (log.children.length > 60) log.firstChild.remove(); log.scrollTop = log.scrollHeight;
}
$('chatIn').addEventListener('keydown', e => { if (e.code === 'Escape') { e.target.blur(); if (isTouch) closeTop('chat'); } });
$('chatForm').onsubmit = e => {
  e.preventDefault();
  const t = $('chatIn').value.trim(); if (!t) return;
  if (!Net.chat(clip(t, 80))) { addChat({ name: myName, text: t }); bubbles.set('me', { text: clip(t, 40), until: performance.now() + 5000 }); }
  $('chatIn').value = ''; $('chatIn').blur();
};
$('chatIn').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') $('chatIn').blur(); });
$('chatIn').addEventListener('focus', () => World.setEnabled(false));
$('chatIn').addEventListener('blur', () => { if (!document.body.classList.contains('creating')) World.setEnabled(true); });
function doEmote(type) { World.emote('me', type); stickers.set('me', { type, until: performance.now() + 2500 }); Net.emote(type); }
document.querySelectorAll('#emotes button').forEach(b => b.onclick = () => doEmote(b.dataset.e));

// 名牌、泡泡、表情貼紙跟著 3D 角色走
const tagEls = new Map();
function tagFor(id) {
  if (!tagEls.has(id)) {
    const el = document.createElement('div'); el.className = 'tag' + (id === 'me' ? ' me' : '');
    el.innerHTML = '<div class="stk" hidden></div><div class="bub" hidden></div><div class="nm"><i></i><span></span></div>';
    $('tags').append(el); tagEls.set(id, el);
  }
  return tagEls.get(id);
}
function drawTag(id, pos, name, color) {
  const el = tagFor(id), p = World.project(pos.x, pos.y + 2.35, pos.z);
  const show = p.vis && p.dist < 45 && !document.body.classList.contains('creating');
  el.style.display = show ? '' : 'none'; if (!show) return;
  el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.opacity = p.dist > 30 ? 0.6 : 1;
  el.querySelector('.nm span').textContent = name; el.querySelector('.nm i').style.background = color;
  const now = performance.now(), b = bubbles.get(id), s = stickers.get(id);
  const bub = el.querySelector('.bub'), stk = el.querySelector('.stk');
  if (b && b.until > now) { bub.hidden = false; if (bub.textContent !== b.text) bub.textContent = b.text; } else bub.hidden = true;
  if (s && s.until > now) { if (stk.hidden || stk.dataset.t !== s.type) { stk.hidden = false; stk.dataset.t = s.type; stk.textContent = STK[s.type][0]; stk.style.background = STK[s.type][1]; } } else stk.hidden = true;
}
function drawTags() {
  drawTag('me', World.player.position, myName || '你', hex(World.CLOTH[app.color]));
  const alive = new Set(['me']);
  World.remoteIds().forEach(id => { const p = peers.get(id) || {}; alive.add(id); drawTag(id, World.remotePos(id), p.name || '旅人', hex(World.CLOTH[Math.abs(p.look | 0) % 6])); });
  tagEls.forEach((el, id) => { if (!alive.has(id)) { el.remove(); tagEls.delete(id); } });
}

// ---------- 第三階段：吉祥物對話答題、郵戳、解鎖 ----------
const COUNTRY = {
  tw: { name: '台灣', chip: '#fbe1dc', ink: '#8f2a22', stamp: '#c0392b', outfit: '台灣・花布外套', pet: null },
  jp: { name: '日本', chip: '#fde4ea', ink: '#8f2f45', stamp: '#d1483f', outfit: '日本・浴衣', pet: 'm_jp' },
  kr: { name: '韓國', chip: '#dcefec', ink: '#245a54', stamp: '#3c8a82', outfit: '韓國・韓服', pet: 'm_kr' },
  ph: { name: '菲律賓', chip: '#dcf0e3', ink: '#1f5c39', stamp: '#2f8a55', outfit: '菲律賓・Barong', pet: 'm_ph' },
  vn: { name: '越南', chip: '#faefc8', ink: '#6e5410', stamp: '#a8851a', outfit: '越南・奧黛', pet: 'm_vn' },
  th: { name: '泰國', chip: '#fbe3d4', ink: '#8a3a12', stamp: '#c4501f', outfit: '泰國・泰服', pet: 'm_th' },
};
const ORDER = ['tw', 'jp', 'kr', 'ph', 'vn', 'th'];
// 每國 3 題：全部答對才能蓋郵戳（答錯會給提示，可以再選一次）
const QUIZ = {
  tw: { who: '小月熊', place: '台灣・中心島', en: 'TAIWAN', hi: '嗨嗨，歡迎來到好厝邊島！我是小月熊，胸口的 V 字是台灣黑熊的記號喔。答對我的三個問題，就能蓋第一個郵戳！',
    qs: [
      { q: '新北市平溪每年元宵節前後，最有名的活動是什麼？', a: '放天燈', w: ['划龍舟', '搶孤', '放水燈'],
        hint: '想想看小月熊頭上提的、天燈台上飛的是什麼？', fact: '平溪天燈節會把願望寫在天燈上放上夜空，成千上萬盞一起升空，是台灣很有代表性的元宵活動。' },
      { q: '台灣最高的大樓、每年跨年都會放煙火的是哪一棟？', a: '台北 101', w: ['高雄 85 大樓', '新光摩天大樓', '東京晴空塔'],
        hint: '名字是「城市＋一個數字」，島上就有一座。', fact: '台北 101 高 508 公尺，2004 到 2010 年是世界最高的大樓，每年跨年煙火都從大樓上施放。' },
      { q: '台灣黑熊胸前的白色毛，是什麼形狀？', a: 'V 字形', w: ['圓形', '星星形', '愛心形'],
        hint: '看看小月熊的胸口！', fact: '台灣黑熊胸前有 V 字形的白毛，看起來也像彎彎的月亮，所以又叫「月熊」，是需要保育的台灣特有亞種。' },
    ] },
  jp: { who: '福福貓', place: '日本・櫻花島', en: 'JAPAN', hi: '喵～歡迎來到日本櫻花島！你剛剛走過的紅色大門，每一座神社都有喔。來挑戰我的三個問題吧！',
    qs: [
      { q: '日本神社入口那座紅色的大門叫做什麼？', a: '鳥居', w: ['牌樓', '山門', '涼亭'],
        hint: '參道上有三座，名字裡有一種會飛的動物。', fact: '鳥居是神社的入口，代表從這裡開始就是神明的地方。廣島嚴島神社立在海上的大鳥居特別有名。' },
      { q: '日本最高的山是哪一座？', a: '富士山', w: ['玉山', '阿里山', '白頭山'],
        hint: '島上那座山頂白白的大山就是它。', fact: '富士山高 3776 公尺，是日本最高峰，山頂常年積雪，2013 年列入世界文化遺產。' },
      { q: '春天時，日本人在櫻花樹下野餐賞花，這個活動叫做什麼？', a: '花見', w: ['紅葉狩', '七夕', '盂蘭盆節'],
        hint: '「看花」的意思，兩個字。', fact: '每年三、四月櫻花盛開，日本人會和家人朋友在樹下鋪墊子野餐，這個習俗叫「花見」。' },
    ] },
  kr: { who: '小虎虎', place: '韓國・青瓷島', en: 'KOREA', hi: '안녕（安妞）！我是小虎虎。韓國人過年和中秋節的時候，常會穿上漂亮的傳統服裝。我準備了三個問題！',
    qs: [
      { q: '韓國的傳統服裝叫做什麼？', a: '韓服', w: ['和服', '奧黛', '旗袍'],
        hint: '名字就是「國家名稱＋服」。', fact: '韓服的女生款是短上衣配高腰長裙，男生款是上衣配寬褲，袖子常有彩色條紋。' },
      { q: '韓國的首都是哪一座城市？', a: '首爾', w: ['釜山', '濟州', '仁川'],
        hint: '島上那座高高的南山塔就在這座城市。', fact: '首爾是韓國的首都，也是最大的城市，南山上的 N 首爾塔是城市的地標。' },
      { q: '把白菜用辣椒粉等調味料醃起來，韓國人幾乎每餐都會吃的小菜是什麼？', a: '泡菜', w: ['拌飯', '炒年糕', '壽司'],
        hint: '韓文念作 kimchi。', fact: '泡菜是韓國最具代表性的食物，入冬前全家一起醃泡菜的習俗，2013 年被列入聯合國人類非物質文化遺產。' },
    ] },
  ph: { who: '大眼眼', place: '菲律賓・椰林島', en: 'PHILIPPINES', hi: '你好～我是菲律賓眼鏡猴大眼眼！我的眼睛比肚子還大喔。準備好回答三個問題了嗎？',
    qs: [
      { q: '菲律賓街頭常見、車身彩繪鮮豔、由吉普車改裝的公車叫什麼？', a: '吉普尼', w: ['嘟嘟車', '雙層巴士', '纜車'],
        hint: '名字聽起來和「吉普車」很像。', fact: '吉普尼是二戰後用美軍留下的吉普車改裝而成，車身畫滿圖案，是菲律賓最有名的大眾交通工具。' },
      { q: '菲律賓大約由多少座島嶼組成？', a: '七千多座', w: ['大約 70 座', '大約 700 座', '只有 1 座'],
        hint: '數字比你想的還要大很多！', fact: '菲律賓有七千多座島嶼，最大的是北部的呂宋島和南部的民答那峨島。' },
      { q: '薄荷島上有一千多座圓圓的小山丘，乾季時會變成咖啡色，它們叫做什麼？', a: '巧克力山', w: ['抹茶山', '草莓山', '布丁山'],
        hint: '咖啡色、甜甜的，是一種點心的名字。', fact: '巧克力山上長滿青草，乾季草變成褐色，看起來就像一顆顆巧克力，島上那幾座小山就是它。' },
    ] },
  vn: { who: '牛牛', place: '越南・稻田島', en: 'VIET NAM', hi: 'Xin chào（新叫）！我是戴斗笠的小水牛牛牛。越南有好多有趣的東西，考考你三題！',
    qs: [
      { q: '越南的傳統長衫，兩側高開衩、搭配寬褲，叫做什麼？', a: '奧黛', w: ['韓服', '和服', '紗麗'],
        hint: '兩個字，第一個字是「奧」。', fact: '奧黛是越南的傳統服裝，很多越南中學的女生制服就是白色奧黛，還會搭配斗笠。' },
      { q: '越南的首都是哪裡？', a: '河內', w: ['胡志明市', '峴港', '曼谷'],
        hint: '不是人口最多的那座城市喔，它在北部。', fact: '河內是越南的首都，位在北部的紅河旁；南部的胡志明市則是越南人口最多的城市。' },
      { q: '牛牛頭上這種用竹子和葉子編成、可以遮陽擋雨的圓錐形帽子叫什麼？', a: '斗笠', w: ['草帽', '鴨舌帽', '頭巾'],
        hint: '答案就戴在牛牛頭上。', fact: '越南斗笠用竹子和棕櫚葉編成，越南語叫 nón lá，下田、逛市場都戴得到。' },
    ] },
  th: { who: '象象', place: '泰國・金廟島', en: 'THAILAND', hi: 'Sawasdee（薩瓦迪卡）！我是象象。你看橋下那些漂在水上的蓮花小船，好漂亮對不對？來回答我的三個問題吧！',
    qs: [
      { q: '泰國人在月圓夜把蓮花形狀的小船放進河裡祈福，這個節日叫什麼？', a: '水燈節', w: ['潑水節', '中秋節', '元宵燈會'],
        hint: '橋下漂著的就是它，跟「潑水」不一樣喔。', fact: '水燈節在泰曆 12 月的月圓夜（大約是 11 月），人們放水燈感謝水神、祈求好運。' },
      { q: '泰國的首都是哪一座城市？', a: '曼谷', w: ['清邁', '普吉', '河內'],
        hint: '昭披耶河流過這座城市。', fact: '曼谷是泰國的首都，昭披耶河穿過市中心，河邊有許多金色尖頂的寺廟。' },
      { q: '每年 4 月中，泰國人在新年互相潑水祝福，這個節日叫什麼？', a: '宋干節', w: ['水燈節', '端午節', '元宵節'],
        hint: '又叫「潑水節」。', fact: '宋干節是泰國的傳統新年，在每年 4 月 13～15 日，大家互相潑水，祝福彼此洗去壞運氣。' },
    ] },
};
// 2D 吉祥物頭像（方塊風，和 3D 造型一致；可以換表情：talk 說話、think 想題目、happy 答對、cheer 加油）
const FACE = {
  tw: { eyes: [[80, 72], [120, 72]], mouth: null },
  jp: { eyes: [[80, 74], [120, 74]], mouth: [100, 96], smile: true },
  kr: { eyes: [[80, 70], [120, 70]], mouth: [100, 102] },
  ph: { eyes: [[76, 76], [124, 76]], mouth: [100, 104], big: true },
  vn: { eyes: [[80, 70], [120, 70]], mouth: null },
  th: { eyes: [[80, 70], [120, 70]], mouth: null },
};
const R = (x, y, w, h, c, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"${extra}/>`;
const OL = ' stroke="#3a2e2a" stroke-width="2.5"';
const BASE = {
  tw: R(56, 122, 88, 58, '#2b2830') + `<path d="M82 132 L100 150 L118 132" stroke="#fffaf0" stroke-width="9" fill="none" stroke-linejoin="miter"/>` +
      R(40, 20, 28, 26, '#2b2830') + R(132, 20, 28, 26, '#2b2830') + R(48, 28, 12, 12, '#c9a27a') + R(140, 28, 12, 12, '#c9a27a') +
      R(97, 4, 6, 26, '#3a2e2a') + R(86, -2, 28, 6, '#f2c14e') + R(84, 2, 32, 28, '#e8483b') + R(86, 26, 28, 5, '#f2c14e') +
      R(50, 30, 100, 92, '#2b2830') + R(78, 90, 44, 26, '#c9a27a') + R(92, 92, 16, 9, '#1a1a1f') + R(132, 34, 16, 9, '#f2c14e', ' transform="rotate(18 140 38)"') +
      R(56, 96, 14, 7, '#ff9aa8') + R(130, 96, 14, 7, '#ff9aa8'),
  jp: R(56, 122, 88, 58, '#fffaf3', OL) + R(52, 120, 96, 10, '#d1483f') + R(92, 128, 16, 16, '#f2c14e', OL) +
      R(140, 96, 24, 44, '#fffaf3', OL) +
      R(50, 14, 30, 30, '#fffaf3', OL + ' transform="rotate(-14 65 29)"') + R(120, 14, 30, 30, '#fffaf3', OL + ' transform="rotate(14 135 29)"') + R(58, 22, 14, 16, '#f4a7b9', ' transform="rotate(-14 65 29)"') + R(128, 22, 14, 16, '#f4a7b9', ' transform="rotate(14 135 29)"') +
      R(50, 30, 100, 90, '#fffaf3', OL) + R(58, 38, 28, 20, '#f2a35e') + R(118, 36, 22, 16, '#3a3238') +
      R(56, 90, 14, 7, '#ff9aa8') + R(130, 90, 14, 7, '#ff9aa8') + '<path d="M36 84 h22 M36 94 h22 M142 84 h22 M142 94 h22" stroke="#c8bfb4" stroke-width="2.5"/>',
  kr: R(56, 122, 88, 58, '#f2924a') + R(74, 128, 52, 44, '#fff3df') + R(56, 132, 14, 6, '#3a2e2a') + R(56, 150, 14, 6, '#3a2e2a') + R(130, 132, 14, 6, '#3a2e2a') + R(130, 150, 14, 6, '#3a2e2a') +
      R(46, 20, 24, 22, '#f2924a') + R(130, 20, 24, 22, '#f2924a') + R(52, 26, 12, 10, '#fff3df') + R(136, 26, 12, 10, '#fff3df') +
      R(50, 30, 100, 90, '#f2924a') + R(70, 88, 60, 30, '#fff3df') + R(91, 84, 18, 9, '#3a2e2a') +
      R(88, 36, 24, 4, '#3a2e2a') + R(88, 43, 24, 4, '#3a2e2a') + R(88, 50, 24, 4, '#3a2e2a') + R(98, 36, 4, 18, '#3a2e2a') +
      R(50, 64, 10, 4, '#3a2e2a') + R(50, 74, 10, 4, '#3a2e2a') + R(140, 64, 10, 4, '#3a2e2a') + R(140, 74, 10, 4, '#3a2e2a') +
      R(58, 94, 12, 6, '#ff9aa8') + R(130, 94, 12, 6, '#ff9aa8'),
  ph: R(62, 124, 76, 56, '#b99470') + R(78, 132, 44, 40, '#e6d2b5') +
      R(20, 22, 38, 42, '#b99470', ' transform="rotate(-16 39 43)"') + R(142, 22, 38, 42, '#b99470', ' transform="rotate(16 161 43)"') + R(28, 30, 22, 28, '#f4b6a8', ' transform="rotate(-16 39 43)"') + R(150, 30, 22, 28, '#f4b6a8', ' transform="rotate(16 161 43)"') +
      R(48, 28, 104, 96, '#b99470') + R(94, 98, 12, 8, '#8a5a3a') + R(54, 104, 14, 7, '#ff9aa8') + R(132, 104, 14, 7, '#ff9aa8'),
  vn: R(56, 122, 88, 58, '#6e6a76') + R(74, 130, 52, 40, '#8a8694') +
      R(24, 46, 30, 14, '#f2e8d6', OL) + R(24, 26, 14, 30, '#f2e8d6', OL) + R(146, 46, 30, 14, '#f2e8d6', OL) + R(162, 26, 14, 30, '#f2e8d6', OL) +
      R(50, 34, 100, 88, '#6e6a76') + R(68, 90, 64, 30, '#9a96a4') + R(84, 98, 8, 7, '#3a3640') + R(108, 98, 8, 7, '#3a3640') +
      R(56, 84, 12, 6, '#ff9aa8') + R(132, 84, 12, 6, '#ff9aa8') +
      R(30, 28, 140, 9, '#e8d39a', OL) + R(52, 19, 96, 9, '#e8d39a') + R(74, 11, 52, 9, '#e8d39a') + R(92, 4, 16, 8, '#e8d39a'),
  th: R(56, 122, 88, 58, '#a8b0c4') + R(60, 124, 80, 6, '#d1483f') + R(60, 130, 80, 5, '#f2c14e') +
      R(18, 40, 40, 66, '#a8b0c4') + R(142, 40, 40, 66, '#a8b0c4') + R(26, 50, 26, 46, '#f4b6c4') + R(148, 50, 26, 46, '#f4b6c4') +
      R(50, 34, 100, 88, '#a8b0c4') + R(89, 88, 22, 18, '#a8b0c4') + R(90, 104, 20, 16, '#a8b0c4') + R(91, 118, 18, 16, '#a8b0c4') + R(92, 132, 16, 14, '#a8b0c4') +
      R(90, 144, 20, 18, '#ffffff', OL) + R(96, 150, 8, 7, '#f2c14e') +
      R(56, 88, 12, 6, '#ff9aa8') + R(132, 88, 12, 6, '#ff9aa8') + R(85, 20, 30, 14, '#e0b13a') + R(94, 6, 12, 16, '#e0b13a'),
};
function portrait(id, expr) {
  const F = FACE[id]; let s = BASE[id];
  F.eyes.forEach(([x, y], k) => {
    const up = expr === 'think' ? -4 : 0;
    if (expr === 'happy' || (F.smile && expr !== 'think')) { s += `<path d="M${x - 9} ${y + 3} L${x} ${y - 6} L${x + 9} ${y + 3}" stroke="#1a1a1f" stroke-width="4.5" fill="none" stroke-linejoin="miter"/>`; }
    else if (F.big) s += R(x - 18, y - 18 + up, 36, 36, '#ffe08a') + R(x - 10, y - 10 + up, 20, 20, '#1a1a1f') + R(x, y - 8 + up, 7, 7, '#fff');
    else s += R(x - 6, y - 9 + up, 12, 18, '#1a1a1f') + R(x, y - 6 + up, 5, 5, '#fff');
    if (expr === 'cheer') s += `<path d="M${x - 10} ${y - 17 + (k ? 3 : 0)} L${x + 10} ${y - 17 + (k ? 0 : 3)}" stroke="#3a2e2a" stroke-width="4"/>`;
  });
  if (F.mouth) {
    const [x, y] = F.mouth;
    if (expr === 'happy') s += R(x - 9, y - 3, 18, 10, '#a83a3a');
    else if (expr === 'think') s += R(x - 4, y - 2, 8, 8, 'none', ' stroke="#3a2e2a" stroke-width="2.5"');
    else s += `<path d="M${x - 8} ${y - 2} v4 h16 v-4" stroke="#8a3b3b" stroke-width="3" fill="none"/>`;
  }
  if (expr === 'think') s += '<text x="168" y="40" font-family="Huninn, sans-serif" font-size="30" fill="#3a2e2a">？</text>';
  if (expr === 'happy') s += R(168, 20, 12, 12, '#f2c14e', ' transform="rotate(45 174 26)"') + R(24, 34, 9, 9, '#f2c14e', ' transform="rotate(45 28 38)"');
  if (expr === 'cheer') s += R(168, 28, 11, 11, '#ffb347', ' transform="rotate(45 173 33)"');
  return `<svg viewBox="0 -4 200 184" width="100%" height="100%" role="img" aria-label="${QUIZ[id].who}">${s}</svg>`;
}

// 進度（存在瀏覽器裡，重新整理也不會不見）
let prog = load('hcb-prog', { stamps: {}, start: 0, done: 0 });
const tries = {};
const stampCount = () => Object.keys(prog.stamps).length;
const firstCount = () => Object.values(prog.stamps).filter(s => s.first).length;
const saveProg = () => save('hcb-prog', prog);
const fmtTime = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

let dlg = null;   // 目前的對話 { id, step, opts }
function openDialog(id) {
  dlg = { id, step: 'hi', qi: 0, miss: 0 }; World.setEnabled(false); World.faceNpc(id); tutFlags.talk = true;
  $('dialog').classList.add('on'); document.body.classList.add('talking'); renderDialog();
}
function closeDialog() { dlg = null; $('dialog').classList.remove('on'); document.body.classList.remove('talking'); World.setEnabled(true); }
// 拍立得裡的吉祥物（答對前是插畫，答對後換成真的合照）
const POL_BG = { tw: ['#ffd9c9', '#a9d17c'], jp: ['#ffd2b0', '#e8a25f'], kr: ['#d7ecf3', '#9fcdbf'], ph: ['#cfeefa', '#f2e3b3'], vn: ['#fbefc4', '#9cc25a'], th: ['#ffe6c4', '#e9d9b5'] };
function setFace(expr) {
  const id = dlg.id, pic = $('dlgPic');
  pic.style.setProperty('--sky', POL_BG[id][0]); pic.style.setProperty('--ground', POL_BG[id][1]);
  pic.innerHTML = portrait(id, expr);
}
function renderDialog() {
  const id = dlg.id, Q = QUIZ[id], C = COUNTRY[id], done = !!prog.stamps[id], N = Q.qs.length;
  $('dlgChip').textContent = Q.place.replace('・', ' · '); chipStyle($('dlgChip'), id);
  $('dlgTape').style.background = World.ISLANDS.find(i => i.id === id).color;
  $('dlgCap').textContent = `${Q.who} @ ${Q.place.split('・')[1]}`;
  const opts = $('dlgOpts'); opts.textContent = '';
  $('dlgNext').hidden = true; $('dlgHint').hidden = true; $('dlgFact').hidden = true; $('dlgStamp').hidden = true; $('dlgStep').textContent = '';
  const next = (label, fn) => { const b = $('dlgNext'); b.hidden = false; b.textContent = label; b.onclick = fn; setTimeout(() => b.focus({ preventScroll: true }), 30); };
  if (dlg.step === 'hi') {
    setFace('talk'); $('dlgName').textContent = Q.who;
    if (done) {
      const left = ORDER.filter(k => !prog.stamps[k]);
      $('dlgText').textContent = left.length ? `又見面了！下一站可以去${COUNTRY[left[0]].name}找${QUIZ[left[0]].who}喔，記得看小地圖。` : '你已經環遊六國了，好厲害！到處逛逛、和同學合照吧～';
      if (prog.stamps[id].photo) $('dlgPic').insertAdjacentHTML('beforeend', `<img src="${prog.stamps[id].photo}" alt="和${Q.who}的合照">`);
      showStamp(id);
      next('掰掰', closeDialog);
    } else {
      $('dlgText').textContent = Q.hi;
      next(`好啊，出題吧（共 ${N} 題）`, () => askQ(0));
    }
    return;
  }
  const item = Q.qs[dlg.qi];
  $('dlgStep').textContent = `第 ${dlg.qi + 1} / ${N} 題`;
  if (dlg.step === 'q' || dlg.step === 'wrong' || dlg.step === 'fact') {
    $('dlgName').textContent = `${Q.who}的問題`;
    $('dlgText').textContent = item.q;
    setFace(dlg.step === 'wrong' ? 'cheer' : dlg.step === 'fact' ? 'happy' : 'think');
    if (dlg.step === 'wrong') { $('dlgHint').hidden = false; $('dlgHint').textContent = `差一點點！提示：${item.hint}`; }
    dlg.opts.forEach((o, i) => {
      const b = document.createElement('button'); b.className = 'ans';
      const k = document.createElement('b'); k.textContent = i + 1; b.append(k, document.createTextNode(o));
      if (dlg.wrongs.includes(o)) { b.disabled = true; b.classList.add('no'); }
      if (dlg.step === 'fact') { b.disabled = true; if (o === item.a) b.classList.add('ok'); }
      b.onclick = () => answer(o); opts.append(b);
    });
    if (dlg.step === 'fact') {
      $('dlgFact').hidden = false; $('dlgFact').textContent = `答對了！${item.fact}`;
      if (dlg.qi + 1 < N) next('下一題', () => askQ(dlg.qi + 1));
      else next('蓋郵戳！', finishQuiz);
    }
  } else if (dlg.step === 'right') {
    setFace('happy'); $('dlgName').textContent = `${C.name}郵戳收錄成功！`;
    $('dlgText').textContent = dlg.miss === 0 ? `三題全部一次答對，太厲害了！和${Q.who}拍了一張合照。` : `你答對了全部 ${N} 題，和${Q.who}拍了一張合照。`;
    if (dlg.photo) $('dlgPic').insertAdjacentHTML('beforeend', `<img src="${dlg.photo}" alt="和${Q.who}的合照">`);
    const unl = [C.outfit + ' 服裝'].concat(C.pet ? [World.PETS[C.pet].name + ' 寵物'] : []);
    const u = document.createElement('p'); u.className = 'unlock'; u.textContent = '解鎖：' + unl.join('、') + '（到台灣島的更衣室換上）'; opts.append(u);
    showStamp(id);
    next(stampCount() === 6 ? '看看我的旅行成果' : '繼續旅行', () => { closeDialog(); if (stampCount() === 6 && !prog.shownFinish) showFinish(); });
  }
}
function showStamp(id) { const st = $('dlgStamp'); st.hidden = false; st.style.setProperty('--sc', COUNTRY[id].stamp); st.lastChild.textContent = QUIZ[id].en; }
function askQ(i) { const item = QUIZ[dlg.id].qs[i]; dlg.qi = i; dlg.step = 'q'; dlg.wrongs = []; dlg.opts = shuffle([item.a, ...item.w]); renderDialog(); }
function answer(o) {
  const item = QUIZ[dlg.id].qs[dlg.qi];
  tries[dlg.id] = (tries[dlg.id] || 0) + 1;
  if (o !== item.a) { Sound.sfx('wrong'); dlg.miss++; dlg.step = 'wrong'; dlg.wrongs.push(o); renderDialog(); return; }
  Sound.sfx('correct'); dlg.step = 'fact'; renderDialog();
}
function finishQuiz() {
  const id = dlg.id;
  const photo = World.photo(id);
  prog.stamps[id] = { first: dlg.miss === 0, at: Date.now(), photo };
  if (stampCount() === 6 && !prog.done) prog.done = Date.now();
  saveProg(); dlg.step = 'right'; dlg.photo = photo;
  World.setNpcDone(id, true);
  Sound.sfx('correct'); setTimeout(() => Sound.sfx('stamp'), 250);
  World.celebrate(parseInt(COUNTRY[id].stamp.slice(1), 16));
  stampAnim(id);
  Net.progress(); updatePlate();
  if (stampCount() === 6) { Net.finish(); World.releaseLanterns(30); setTimeout(() => World.fireworks(4), 600); }
  renderDialog(); renderPassport();
}
// 蓋章動畫（2D）
function stampAnim(id) {
  const C = COUNTRY[id], el = $('bigStamp');
  el.textContent = ''; const t = document.createElement('b'); t.textContent = C.name; const s = document.createElement('small'); s.textContent = '入境 OK';
  el.append(t, s); el.style.color = C.stamp; el.style.borderColor = C.stamp;
  el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
}
// 旅行手帳
function renderPassport() {
  $('ppName').textContent = myName || '旅人';
  $('ppCount').textContent = `郵戳 ${stampCount()} / 6・美食 ${Object.keys(eaten).length} / 6`;
  $('ppTime').textContent = prog.start ? '用時 ' + fmtTime((prog.done || Date.now()) - prog.start) : '還沒開始';
  const g = $('ppGrid'); g.textContent = '';
  ORDER.forEach(id => {
    const C = COUNTRY[id], st = prog.stamps[id], card = document.createElement('div'); card.className = 'pp';
    const chip = document.createElement('span'); chip.className = 'chip'; chip.textContent = C.name; chip.style.background = C.chip; chip.style.color = C.ink;
    const ph = document.createElement('div'); ph.className = 'pol';
    if (st && st.photo) { const im = document.createElement('img'); im.src = st.photo; im.alt = QUIZ[id].who + '的合照'; ph.append(im); } else ph.textContent = st ? '' : '還沒拜訪';
    const sp = document.createElement('div'); sp.className = 'stamp' + (st ? ' got' : ''); sp.style.color = st ? C.stamp : '#b8a58a'; sp.textContent = st ? C.name : '？';
    const who = document.createElement('p'); who.textContent = st ? `${QUIZ[id].who}・${st.first ? '一次答對' : '答對'}` : `找${QUIZ[id].who}答題`;
    const ex = document.createElement('p'); ex.className = 'ex';
    const vd = visited[id] ? new Date(visited[id]) : null;
    ex.textContent = `${vd ? '入境 ' + (vd.getMonth() + 1) + '/' + vd.getDate() : '還沒入境'}　・　${eaten[id] ? '吃過' + SNACK[id].name : '小吃：？？？'}`;
    card.append(chip, ph, sp, who, ex); g.append(card);
  });
}
function showFinish() {
  prog.shownFinish = true; saveProg();
  $('finTime').textContent = fmtTime(prog.done - prog.start);
  $('finFirst').textContent = `${firstCount()} / 6`;
  $('finRank').textContent = myRank ? `第 ${myRank} 名` : '—';
  const row = $('finStamps'); row.textContent = '';
  ORDER.forEach(id => { const d = document.createElement('span'); d.className = 'stamp got'; d.style.color = COUNTRY[id].stamp; d.textContent = COUNTRY[id].name; row.append(d); });
  $('finish').classList.add('on'); World.setEnabled(false);
  preparePhotos();
}
let myRank = null;
function renderRank(list) {
  const el = $('rankList'); el.textContent = '';
  if (!Array.isArray(list)) return;
  list.slice(0, 6).forEach(r => {
    if (!r) return;
    const d = document.createElement('div'); const nm = clip(r.name || '旅人', 12);
    if (nm === myName) { d.className = 'me'; myRank = r.rank || null; }
    const n = Number.isFinite(r.n) ? r.n : 0;
    d.textContent = `${r.rank || '·'}. ${nm}  ${n}/6` + (r.done && Number.isFinite(r.used) ? `  ${fmtTime(r.used)}` : '');
    el.append(d);
  });
}
function toast(text) {
  const t = $('toast'); t.textContent = text; t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
}

// ---------- 第四階段：lo-fi 背景音樂與音效（用 Web Audio 即時合成，不需要音樂檔） ----------
const Sound = (() => {
  let ctx = null, master, music, sfxBus, playing = false, mVol = load('hcb-mvol', 0.7), sVol = load('hcb-svol', 0.7), timer = null, next = 0, step = 0, noise;
  const BPM = 74, EIGHTH = 60 / BPM / 2;
  const CHORDS = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]];   // Fmaj7 Em7 Dm7 Cmaj7
  const PENTA = [72, 74, 76, 79, 81, 84];
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  function init() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
    music = ctx.createGain(); music.gain.value = 0; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1900; music.connect(lp); lp.connect(master);
    sfxBus = ctx.createGain(); sfxBus.gain.value = sVol * 0.8; sfxBus.connect(master);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.0006 ? 1 : 0.03);   // 黑膠沙沙聲
    const crackle = ctx.createBufferSource(); crackle.buffer = noise; crackle.loop = true; const cg = ctx.createGain(); cg.gain.value = 0.35; crackle.connect(cg); cg.connect(music); crackle.start();
  }
  function keys(m, t, dur, vol, dest = music, type = 'sine') {   // 電鋼琴般的音色
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    o1.type = type; o2.type = 'triangle'; o1.frequency.value = hz(m); o2.frequency.value = hz(m) * 2.002; g2.gain.value = 0.12;
    o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(dest);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(vol * 0.3, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.start(t); o2.start(t); o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }
  function hit(t, type, f, dur, vol, dest = music) {
    const src = ctx.createBufferSource(); src.buffer = noise; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const g = ctx.createGain();
    src.connect(fl); fl.connect(g); g.connect(dest); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); src.start(t, Math.random()); src.stop(t + dur + 0.02);
  }
  function kick(t) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35); o.connect(g); g.connect(music); o.start(t); o.stop(t + 0.4); }
  function playStep(s, t) {
    const beat = s % 8, bar = Math.floor(s / 8), ch = CHORDS[Math.floor(bar / 2) % 4];
    if (beat === 0) ch.forEach((m, i) => keys(m, t + i * 0.03, bar % 2 ? 2.4 : 3.3, 0.07));
    if (beat === 0 || beat === 5) keys(ch[0] - 12, t, 0.8, 0.18, music, 'sine');
    if (beat === 0 || beat === 5) kick(t);
    if (beat === 2 || beat === 6) hit(t, 'bandpass', 1800, 0.18, 0.35);
    hit(t, 'highpass', 7000, 0.05, beat % 2 ? 0.05 : 0.09);
    if (beat % 2 === 0 && Math.random() < 0.22) keys(PENTA[(Math.random() * PENTA.length) | 0], t, 1.3, 0.035);
  }
  function schedule() { while (next < ctx.currentTime + 0.15) { playStep(step, next); next += EIGHTH * (step % 2 ? 0.88 : 1.12); step = (step + 1) % 64; } }
  return {
    get on() { return playing; },
    get vol() { return { m: mVol, s: sVol }; },
    setVolume(kind, v) {
      if (kind === 'm') { mVol = v; if (ctx && playing) music.gain.setTargetAtTime(v * 1.1, ctx.currentTime, 0.1); save('hcb-mvol', v); }
      else { sVol = v; if (ctx) sfxBus.gain.setTargetAtTime(v * 0.8, ctx.currentTime, 0.05); save('hcb-svol', v); }
    },
    unlock() { if (!ctx) init(); if (ctx.state === 'suspended') ctx.resume(); },
    music(on) {
      this.unlock(); playing = on;
      music.gain.setTargetAtTime(on ? mVol * 1.1 : 0, ctx.currentTime, on ? 1.2 : 0.3);
      if (on && !timer) { next = ctx.currentTime + 0.1; timer = setInterval(schedule, 25); }
      if (!on && timer) { setTimeout(() => { if (!playing) { clearInterval(timer); timer = null; } }, 1200); }
    },
    sfx(kind) {
      if (!ctx) return; const t = ctx.currentTime;
      if (kind === 'correct') [72, 76, 79, 84].forEach((m, i) => keys(m, t + i * 0.08, 0.6, 0.16, sfxBus));
      if (kind === 'wrong') [55, 52].forEach((m, i) => keys(m, t + i * 0.14, 0.35, 0.14, sfxBus, 'triangle'));
      if (kind === 'stamp') { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.15); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25); o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.3); hit(t, 'lowpass', 900, 0.15, 0.6, sfxBus); }
      if (kind === 'jump') keys(67, t, 0.25, 0.12, sfxBus, 'triangle');
      if (kind === 'splash') { hit(t, 'lowpass', 1400, 0.5, 0.8, sfxBus); hit(t + 0.05, 'highpass', 3000, 0.3, 0.3, sfxBus); }
      if (kind === 'boom') [0, 0.5, 1].forEach(d => { hit(t + d, 'lowpass', 500, 0.8, 0.9, sfxBus); hit(t + d + 0.1, 'highpass', 5000, 0.9, 0.15, sfxBus); });
      if (kind === 'pop') keys(79, t, 0.15, 0.1, sfxBus);
      if (kind === 'shutter') { hit(t, 'highpass', 2500, 0.05, 0.9, sfxBus); hit(t + 0.07, 'bandpass', 1800, 0.06, 0.7, sfxBus); }
    },
  };
})();

// ---------- 環遊明信片（完成六國後可以下載） ----------
function drawPostcard() {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
  const F = (w, s, fam = 'Huninn, "Noto Sans TC", sans-serif') => `${w} ${s}px ${fam}`;
  x.fillStyle = '#f6efe1'; x.fillRect(0, 0, 1200, 800);
  x.strokeStyle = '#e4d6bd'; x.lineWidth = 3; x.beginPath(); x.moveTo(760, 60); x.lineTo(760, 740); x.stroke();
  // Logo：四張紙膠帶
  ['好', '厝', '邊', '島'].forEach((ch, i) => {
    x.save(); x.translate(80 + i * 92, 110); x.rotate([-0.1, 0.07, -0.05, 0.1][i]);
    x.fillStyle = ['#e8483b', '#f4a7b9', '#5fa8a0', '#e6b422'][i]; x.fillRect(-38, -40, 76, 82);
    x.font = F('400', 54); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 3; x.strokeStyle = '#3a2e2a'; x.strokeText(ch, 0, 4); x.fillStyle = '#fffaf0'; x.fillText(ch, 0, 4);
    x.restore();
  });
  x.fillStyle = '#3a2e2a'; x.font = F('400', 26); x.textAlign = 'left'; x.fillText('環遊六國明信片', 44, 200);
  x.font = F('400', 18, '"Noto Sans TC", sans-serif'); x.fillStyle = '#5e4c40'; x.fillText('鄰近台灣國家漫遊 · GOOD NEIGHBOR ISLES', 44, 232);
  // 六張拍立得
  ORDER.forEach((id, i) => {
    const px = 50 + (i % 3) * 230, py = 270 + Math.floor(i / 3) * 240, st = prog.stamps[id];
    x.save(); x.translate(px + 100, py + 105); x.rotate((i % 2 ? 1 : -1) * 0.04);
    x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.15)'; x.shadowBlur = 8; x.fillRect(-98, -105, 196, 210); x.shadowBlur = 0;
    x.fillStyle = '#efe6d4'; x.fillRect(-88, -95, 176, 160);
    const img = photoImgs[id]; if (img && img.complete && img.naturalWidth) x.drawImage(img, -88, -95, 176, 160);
    x.fillStyle = '#3a2e2a'; x.font = F('400', 18); x.textAlign = 'center'; x.fillText(`${QUIZ[id].who} @ ${COUNTRY[id].name}`, 0, 92);
    x.restore();
  });
  // 右半：旅人資訊與郵戳
  x.textAlign = 'left'; x.fillStyle = '#7a5c46'; x.font = F('700', 18, '"Noto Sans TC", sans-serif'); x.fillText('TO：好厝邊島的大家', 800, 110);
  x.fillStyle = '#3a2e2a'; x.font = F('400', 40); x.fillText(myName || '旅人', 800, 170);
  x.font = F('400', 22, '"Noto Sans TC", sans-serif'); x.fillStyle = '#5e4c40';
  const lines = [`用時　${fmtTime((prog.done || Date.now()) - prog.start)}`, `一次答對　${firstCount()} / 6`, `全班排名　${myRank ? '第 ' + myRank + ' 名' : '—'}`, `日期　${new Date().toLocaleDateString('zh-TW')}`];
  lines.forEach((l, i) => x.fillText(l, 800, 230 + i * 40));
  ORDER.forEach((id, i) => {
    const cx = 850 + (i % 3) * 110, cy = 470 + Math.floor(i / 3) * 110, col = COUNTRY[id].stamp;
    x.save(); x.translate(cx, cy); x.rotate(-0.2 + i * 0.08); x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 4;
    x.beginPath(); x.arc(0, 0, 44, 0, Math.PI * 2); x.stroke(); x.lineWidth = 1.5; x.beginPath(); x.arc(0, 0, 37, 0, Math.PI * 2); x.stroke();
    x.font = F('400', 22); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(COUNTRY[id].name, 0, 0); x.restore();
  });
  // 郵戳圓章 Logo
  x.save(); x.translate(1080, 120); x.rotate(-0.15); x.strokeStyle = '#d1483f'; x.lineWidth = 4; x.beginPath(); x.arc(0, 0, 56, 0, Math.PI * 2); x.stroke();
  x.fillStyle = '#d1483f'; x.font = F('400', 22); x.textAlign = 'center'; x.fillText('好厝邊島', 0, 8); x.restore();
  return c;
}
const photoImgs = {};
function preparePhotos() { ORDER.forEach(id => { const st = prog.stamps[id]; if (st && st.photo && !photoImgs[id]) { const im = new Image(); im.src = st.photo; photoImgs[id] = im; } }); }
function showPostcard() {
  preparePhotos();
  setTimeout(() => {
    const c = drawPostcard(); const url = c.toDataURL('image/png');
    $('pcImg').src = url; $('postcard').classList.add('on');
    $('pcDown').onclick = () => {
      try { const a = document.createElement('a'); a.href = url; a.download = `好厝邊島明信片_${myName || '旅人'}.png`; document.body.append(a); a.click(); a.remove(); $('pcHint').textContent = '已經開始下載；如果沒有反應，請在圖片上按右鍵「另存圖片」。'; }
      catch (e) { $('pcHint').textContent = '這個頁面不能直接下載，請在圖片上按右鍵「另存圖片」。'; }
    };
  }, 200);
}

// ---------- 入境章：第一次踏上每個國家的島，蓋一個入境章 ----------
const ENTRY = {
  tw: { en: 'TAIWAN', hi: '你好', city: '台北', intro: '台灣是一座島，有高山、夜市和珍珠奶茶，好厝邊島的旅程從這裡出發。' },
  jp: { en: 'JAPAN', hi: 'こんにちは', city: '東京', intro: '日本由四座大島和許多小島組成，春天賞櫻、秋天賞楓，到處都有神社。' },
  kr: { en: 'KOREA', hi: '안녕하세요', city: '首爾', intro: '韓國在朝鮮半島南部，有韓屋、泡菜，還有熱鬧的流行音樂。' },
  ph: { en: 'PHILIPPINES', hi: 'Kumusta', city: '馬尼拉', intro: '菲律賓有七千多座島，海灘很漂亮，街上跑著彩色的吉普尼。' },
  vn: { en: 'VIET NAM', hi: 'Xin chào', city: '河內', intro: '越南的國土又細又長，北部有一層層的梯田，大家常戴斗笠、騎機車。' },
  th: { en: 'THAILAND', hi: 'สวัสดี', city: '曼谷', intro: '泰國有金色尖頂的寺廟和可愛的大象，還有酸酸辣辣的泰式料理。' },
};
let visited = load('hcb-visit', {});
let lastArrive = null;
function checkEntry(rg) {
  if (rg.kind !== 'island' || document.body.classList.contains('creating')) return;
  const id = rg.I.id; if (id === lastArrive) return;
  lastArrive = id;
  const first = !visited[id];
  if (first) { visited[id] = Date.now(); save('hcb-visit', visited); }
  Notice.push('arrive', done => { if (first) Sound.sfx('stamp'); showArrive(id, done); }, 'arrive');
  // 電腦版：第一次到某座島，入境卡之後接著跳出國家資訊卡
  if (!isTouch && !infoSeen[id]) Notice.push('info', done => openInfo(id, done), 'info');
}

// ---------- 各國小吃彩蛋 ----------
const SNACK = {
  tw: { name: '珍珠奶茶', fact: '珍珠奶茶在 1980 年代誕生於台灣，Q 彈的粉圓是用樹薯粉做的，現在全世界都喝得到。' },
  jp: { name: '三色糰子', fact: '粉紅、白、綠三色糰子是賞櫻時常吃的點心，三個顏色代表春天的櫻花、冬天的雪和夏天的綠葉。' },
  kr: { name: '辣炒年糕', fact: '韓國街頭最常見的小吃之一，條狀年糕加上紅通通的辣椒醬一起炒，又甜又辣。' },
  ph: { name: '哈囉哈囉', fact: 'Halo-halo 在菲律賓語是「混在一起」的意思：刨冰加上紫山藥冰淇淋、水果和煉乳，攪一攪再吃。' },
  vn: { name: '越南法國麵包', fact: 'Bánh mì 是越南結合法國長棍麵包的三明治，裡面夾肉、醃蘿蔔和香菜，越南街頭到處都買得到。' },
  th: { name: '芒果糯米飯', fact: '泰國的經典甜點：香甜的糯米淋上椰奶，配上新鮮芒果，芒果季的時候最受歡迎。' },
};
let eaten = load('hcb-snacks', {});
function eatSnack(id) {
  const first = !eaten[id];
  eaten[id] = true; save('hcb-snacks', eaten);
  World.eatSnack(id); Sound.sfx('correct');
  stickers.set('me', { type: 'heart', until: performance.now() + 2500 });
  $('snName').textContent = SNACK[id].name + (first ? '・找到了！' : '・再吃一份');
  $('snFact').textContent = SNACK[id].fact;
  $('snCount').textContent = `美食收集 ${Object.keys(eaten).length} / 6`;
  $('snackCard').style.setProperty('--c', COUNTRY[id].stamp);
  const c = $('snackCard'); c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
  clearTimeout(eatSnack.t); eatSnack.t = setTimeout(() => c.classList.remove('on'), 6500);
  if (first && Object.keys(eaten).length === 6) setTimeout(() => toast('六國小吃全部吃到了！你是美食旅人'), 1500);
}

// ---------- 拍照模式（P）：藏起介面、套濾鏡、按快門 ----------
const FILTERS = { none: '', film: 'sepia(.25) saturate(1.25) contrast(1.05) brightness(1.04)', mono: 'grayscale(1) contrast(1.12)', dream: 'saturate(1.35) brightness(1.08) hue-rotate(-12deg)' };
let photoOn = false, photoFilter = 'none', photoFrame = true;
const shots = [];
function setPhoto(on) {
  photoOn = on; document.body.classList.toggle('photo', on); World.setPhotoMode(on);
  $('world').style.filter = on ? FILTERS[photoFilter] : '';
  if (!on) { $('shotCard').classList.remove('on'); }
}
function shutter() {
  const src = World.snapshot(), W = src.width, H = src.height;
  const pad = photoFrame ? Math.round(W * 0.03) : 0, foot = photoFrame ? Math.round(H * 0.12) : 0;
  const c = document.createElement('canvas'); c.width = W + pad * 2; c.height = H + pad + foot + (photoFrame ? pad : 0);
  const x = c.getContext('2d'); x.fillStyle = '#fffaf0'; x.fillRect(0, 0, c.width, c.height);
  x.filter = FILTERS[photoFilter] || 'none'; x.drawImage(src, pad, pad); x.filter = 'none';
  if (photoFrame) {
    const fy = pad + H + foot / 2 + pad / 2, fs = Math.round(foot * 0.34);
    x.fillStyle = '#3a2e2a'; x.font = `${fs}px Huninn, "Noto Sans TC", sans-serif`; x.textBaseline = 'middle';
    x.fillText(`好厝邊島・${$('whereName').textContent}`, pad * 1.5, fy);
    x.textAlign = 'right'; x.fillStyle = '#7a5c46'; x.font = `${Math.round(fs * 0.7)}px "Noto Sans TC", sans-serif`;
    x.fillText(`${myName || '旅人'}　${new Date().toLocaleDateString('zh-TW')}`, c.width - pad * 1.5, fy);
  }
  const url = c.toDataURL('image/jpeg', 0.9);
  shots.unshift(url); if (shots.length > 8) shots.pop();
  Sound.sfx('shutter');
  const fl = $('flash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
  $('shotImg').src = url; $('shotCard').classList.add('on');
  const strip = $('shotStrip'); strip.textContent = '';
  shots.forEach((u, i) => { const b = document.createElement('button'); b.className = 'th'; b.setAttribute('aria-label', `第 ${i + 1} 張照片`); const im = document.createElement('img'); im.src = u; im.alt = ''; b.append(im); b.onclick = () => { $('shotImg').src = u; }; strip.append(b); });
}
function setupPhotoUI() {
  $('camBtn').onclick = () => setPhoto(!photoOn);
  $('phClose').onclick = () => setPhoto(false);
  $('phShutter').onclick = shutter;
  document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
    photoFilter = b.dataset.f; $('world').style.filter = FILTERS[photoFilter];
    document.querySelectorAll('[data-f]').forEach(o => o.classList.toggle('on', o === b));
  });
  $('phFrame').onclick = () => { photoFrame = !photoFrame; $('phFrame').classList.toggle('on', photoFrame); $('phFrame').setAttribute('aria-pressed', photoFrame); };
  document.querySelectorAll('#phEmotes button').forEach(b => b.onclick = () => doEmote(b.dataset.e));
  $('shotClose').onclick = () => $('shotCard').classList.remove('on');
  $('shotDown').onclick = () => {
    try { const a = document.createElement('a'); a.href = $('shotImg').src; a.download = `好厝邊島_${Date.now()}.jpg`; document.body.append(a); a.click(); a.remove(); $('shotHint').textContent = '已開始下載；沒反應的話，在照片上按右鍵「另存圖片」。'; }
    catch (e) { $('shotHint').textContent = '這個頁面不能直接下載，請在照片上按右鍵「另存圖片」。'; }
  };
}

// ---------- 首頁動畫：背景空拍繞島、時間從白天到夜晚、晚上放天燈 ----------
let introTimer = null;
function setClock(n) { $('clock').textContent = n; $('clock').dataset.t = n; }
function startIntro() {
  World.setIntro(true);
  const el = $('intro'); el.classList.remove('play'); void el.offsetWidth; el.classList.add('play');
  clearInterval(introTimer);
  introTimer = setInterval(() => { const n = World.nextTime(); setClock(n); if (n.includes('夜')) World.releaseLanterns(16, { x: 0, z: 0 }, 12); }, 7000);
}
function stopIntro() { clearInterval(introTimer); introTimer = null; World.setIntro(false); setClock(World.setTime(0)); }

// ---------- 回首頁 ----------
function askHome() { $('settings').classList.remove('on'); $('homeAsk').classList.add('on'); $('homeYes').focus(); }
function goHome() {
  $('homeAsk').classList.remove('on');
  if (dlg) closeDialog();
  if (photoOn) setPhoto(false);
  ['passport', 'finish', 'postcard', 'shotCard', 'snackCard', 'info', 'bigMap', 'online', 'emotePop', 'chat', 'settings'].forEach(id => $(id).classList.remove('on'));
  Notice.list = [];
  $('tut').classList.remove('on');
  document.body.classList.add('creating');
  World.setEnabled(false);
  $('intro').classList.remove('hide');
  startIntro();
}

// ---------- 新手教學（小月熊帶路） ----------
const touch = matchMedia('(pointer:coarse)').matches;
const TUT = [
  { title: '先走走看', text: touch ? '用左下角的搖桿走路，推到底就會跑起來。' : '用 <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 或方向鍵走路，按住 <kbd>Shift</kbd> 可以跑。', check: s => Math.hypot(World.player.position.x - s.x, World.player.position.z - s.z) > 4 },
  { title: '轉個視角', text: touch ? '用手指在畫面上拖曳，就能轉視角看看四周。' : '按住滑鼠在畫面上拖曳可以轉視角，滾輪可以拉近拉遠。', check: s => Math.abs(World.camYaw - s.yaw) > 0.6 },
  { title: '來找我說話', text: '我在台灣島的提示亭等你！頭上有「！」的吉祥物都可以說話，走到旁邊按 <kbd>E</kbd>（手機按右下的互動鍵），再按「開始答題」。', check: s => tutFlags.talk },
  { title: '過橋去旅行', text: '台灣島有五座橋，各通往一個鄰近國家。走過去就會蓋一個入境章！', check: s => tutFlags.cross },
  { title: '翻開護照', text: '按 <kbd>J</kbd> 或右上角的護照按鈕，可以看到郵戳、合照和入境紀錄。', check: s => tutFlags.book },
  { title: '還有好多祕密', text: '柵欄上有紅白救生圈的缺口，按 <kbd>空白鍵</kbd> 可以跳水；按 <kbd>C</kbd>（手機按相機按鈕）能拍照；每座島還藏著一份小吃，去找找看吧！', final: true },
];
const tutFlags = { talk: false, cross: false, book: false };
let tutIdx = -1, tutBase = null, tutWait = false, tutTimer = null;
function showTut() {
  const T = TUT[tutIdx], el = $('tut');
  el.classList.remove('done', 'on'); void el.offsetWidth; el.classList.add('on');
  $('tutStep').textContent = `新手教學 ${tutIdx + 1} / ${TUT.length}`;
  $('tutTitle').textContent = T.title; $('tutText').innerHTML = T.text;
  $('tutFace').innerHTML = portrait('tw', T.final ? 'cheer' : 'talk');
  $('tutNext').hidden = !T.final; $('tutNext').textContent = '開始旅行';
  tutBase = { x: World.player.position.x, z: World.player.position.z, yaw: World.camYaw }; tutWait = false;
}
function startTut() {
  Object.keys(tutFlags).forEach(k => tutFlags[k] = false);
  startTour(skipAll => { if (skipAll) endTut(); else startTutPlay(); });
}
function startTutPlay() {
  tutIdx = 0; showTut();
  clearInterval(tutTimer);
  tutTimer = setInterval(() => {
    if (tutIdx < 0 || tutWait || document.body.classList.contains('creating')) return;
    const T = TUT[tutIdx]; if (T.final || !T.check(tutBase)) return;
    tutWait = true; $('tut').classList.add('done'); $('tutTitle').textContent = '做到了！'; Sound.sfx('pop');
    setTimeout(() => { tutIdx++; showTut(); }, 1100);
  }, 250);
}
function endTut() { tutIdx = -1; clearInterval(tutTimer); $('tut').classList.remove('on'); save('hcb-tut', true); }


// ---------- 新手教學第一段：介面導覽（半透明遮罩＋聚光圈＋箭頭） ----------
const TOUR = () => isTouch ? [
  { el: 'nameplate', title: '你的名牌', text: '這裡有你的名字、已經蓋了幾個郵戳，還有現在有幾位同學在線上。點一下可以看線上名單和排行榜。' },
  { el: 'lastChat', title: '最新聊天', text: '同學說的最新一句話會出現在這裡，點一下就能打開聊天。' },
  { el: 'bookBtn', title: '護照', text: '打開旅行護照，看看集到的郵戳、合照和入境紀錄。' },
  { el: 'settingsBtn', title: '設定', text: '調整音樂音量、切換時段、重看教學或回首頁都在這裡。' },
  { el: 'mapCard', title: '小地圖', text: '黑色箭頭是你。點一下會打開大地圖，點哪裡就自動走過去。' },
  { el: 'joy', title: '搖桿', text: '用拇指推搖桿走路，推到底會跑起來。在畫面空白處拖曳可以轉視角。' },
  { el: 'actBtn', title: '互動鍵', text: '靠近吉祥物、小吃或跳水口時，這顆按鈕會亮起來，字也會變成「說話」「吃」「跳水」。' },
  { el: 'camBtn', title: '拍照、表情、聊天', text: '相機可以拍照，笑臉可以做表情給同學看，對話框可以打字聊天。', also: ['emoteBtn', 'chatBtn'] },
  { el: 'nearby', title: '附近有什麼', text: '這裡會告訴你附近有什麼地標和吉祥物，按「看介紹」可以讀這個國家的介紹。' },
] : [
  { el: 'nameplate', title: '你的名牌', text: '這裡有你的名字、已經蓋了幾個郵戳，還有現在有幾位同學在線上。點一下可以看線上名單和排行榜。' },
  { el: 'bookBtn', title: '護照', text: '打開旅行護照（J），看看集到的郵戳、合照和入境紀錄。' },
  { el: 'settingsBtn', title: '設定與暫停', text: '調整音樂音量、切換時段、重看教學或回首頁都在這裡，按 Esc 也會打開。' },
  { el: 'fsBtn', title: '全螢幕', text: '想玩得更沉浸，可以切換成全螢幕。' },
  { el: 'mapCard', title: '小地圖', text: '黑色箭頭是你。點小地圖會自動走過去，按 M 可以打開大地圖。' },
  { el: 'keysBar', title: '鍵盤提示', text: 'WASD 或方向鍵走路，靠近吉祥物、小吃或跳水口時，E 那一格會亮起來，告訴你可以做什麼。' },
  { el: 'chat', title: '聊天', text: '按 Enter 就能打字和同學聊天，笑臉按鈕可以做表情。' },
];
let tourIdx = -1, tourList = [], tourDone = null;
function startTour(done) {
  tourList = TOUR().filter(s => { const e = $(s.el); return e && e.getBoundingClientRect().width > 0; });
  tourIdx = 0; tourDone = done; $('tour').classList.add('on'); showTourStep();
}
function showTourStep() {
  const s = tourList[tourIdx], els = [s.el, ...(s.also || [])].map($);
  const rs = els.map(e => e.getBoundingClientRect());
  const r = { left: Math.min(...rs.map(q => q.left)), top: Math.min(...rs.map(q => q.top)), right: Math.max(...rs.map(q => q.right)), bottom: Math.max(...rs.map(q => q.bottom)) };
  const pad = 8, hole = $('tourHole');
  Object.assign(hole.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.right - r.left + pad * 2 + 'px', height: r.bottom - r.top + pad * 2 + 'px' });
  $('tourStep').textContent = `介面導覽 ${tourIdx + 1} / ${tourList.length}`;
  $('tourTitle').textContent = s.title; $('tourText').textContent = s.text;
  $('tourPrev').disabled = tourIdx === 0;
  $('tourNext').textContent = tourIdx === tourList.length - 1 ? '開始玩' : '下一個';
  // 卡片放在目標旁邊空間比較大的那一側，箭頭從卡片指向目標
  const card = $('tourCard'), W = innerWidth, H = innerHeight, cw = Math.min(isTouch ? 340 : 400, W - 32), ch = card.offsetHeight || 170;
  const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, gap = 70;
  let x, y;
  if (cy < H / 2) y = Math.min(H - ch - 12, r.bottom + gap); else y = Math.max(12, r.top - gap - ch);
  x = Math.min(W - cw - 16, Math.max(16, cx - cw / 2));
  if ((cy < H / 2 && r.bottom + gap + ch > H) || (cy >= H / 2 && r.top - gap - ch < 0)) {   // 上下放不下就放左右
    y = Math.min(H - ch - 12, Math.max(12, cy - ch / 2));
    x = cx < W / 2 ? Math.min(W - cw - 16, r.right + gap) : Math.max(16, r.left - gap - cw);
  }
  Object.assign(card.style, { left: x + 'px', top: y + 'px', width: cw + 'px' });
  // 箭頭：從卡片邊緣最靠近目標的點，畫到目標邊緣
  const from = { x: Math.min(Math.max(cx, x + 20), x + cw - 20), y: Math.min(Math.max(cy, y + 10), y + ch - 10) };
  const to = { x: Math.min(Math.max(from.x, r.left - 4), r.right + 4), y: Math.min(Math.max(from.y, r.top - 4), r.bottom + 4) };
  const ang = Math.atan2(to.y - from.y, to.x - from.x), len = Math.max(10, Math.hypot(to.x - from.x, to.y - from.y) - 12);
  const ar = $('tourArrow');
  Object.assign(ar.style, { left: from.x + 'px', top: from.y + 'px', width: len + 'px', transform: `rotate(${ang}rad)` });
  ar.hidden = len < 16;
  setTimeout(() => $('tourNext').focus({ preventScroll: true }), 30);
}
function endTour(skipAll) {
  $('tour').classList.remove('on'); tourIdx = -1;
  const d = tourDone; tourDone = null; if (d) d(skipAll);
  setTimeout(() => Notice.next(), 300);
}
function setupTour() {
  $('tourNext').onclick = () => { if (tourIdx >= tourList.length - 1) endTour(false); else { tourIdx++; showTourStep(); } };
  $('tourPrev').onclick = () => { if (tourIdx > 0) { tourIdx--; showTourStep(); } };
  $('tourSkip').onclick = () => endTour(true);
  addEventListener('resize', () => { if (tourIdx >= 0) showTourStep(); });
  addEventListener('keydown', e => {
    if (tourIdx < 0) return;
    if (e.code === 'Escape') { e.stopImmediatePropagation(); endTour(true); }
    if (e.code === 'ArrowRight' || e.code === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); $('tourNext').click(); }
    if (e.code === 'ArrowLeft') { e.stopImmediatePropagation(); $('tourPrev').click(); }
  }, true);
}

// ===================== HUD：名牌、入境卡、資訊卡、附近提示、大地圖、提示排隊 =====================
const isTouch = matchMedia('(pointer:coarse)').matches;
if (isTouch) document.body.classList.add('touch');
// 電腦版：螢幕比 1440×900 大的時候，介面跟著放大，字才不會太小
function uiScale() {
  const s = isTouch ? 1 : Math.max(1.1, Math.min(1.45, innerWidth / 1400, innerHeight / 760));
  document.documentElement.style.setProperty('--ui', s.toFixed(3));
}
uiScale(); addEventListener('resize', uiScale);

// 每座島的地標介紹（資訊卡用）
const INFO = {
  tw: { spot: '天燈台', text: '平溪天燈是台灣元宵節的代表活動。大家把願望寫在天燈上，一起放上夜空。', line: '歡迎來到好厝邊島！答對我的問題，就能蓋第一個台灣郵戳喔。',
    art: '<rect y="96" width="320" height="34" fill="#a9d17c"/><rect x="60" y="88" width="200" height="12" rx="6" fill="#e4d6bd"/>' + [[96, 40], [150, 22], [206, 46]].map(([x, y]) => `<rect x="${x}" y="${y}" width="30" height="36" rx="10" fill="#e8483b"/><rect x="${x + 6}" y="${y - 4}" width="18" height="6" fill="#f2c14e"/><rect x="${x + 6}" y="${y + 34}" width="18" height="6" fill="#f2c14e"/><rect x="${x + 13}" y="${y + 40}" width="4" height="${48 - y}" fill="#6b4a2b"/>`).join('') },
  jp: { spot: '鳥居', text: '鳥居是神社的入口。穿過它，就代表從日常走進神社的範圍。', line: '找到我了！答對我的問題就能蓋日本郵戳喔。',
    art: '<rect y="94" width="320" height="36" fill="#a9d17c"/><rect x="116" y="22" width="88" height="9" rx="4" fill="#d1483f"/><rect x="126" y="40" width="68" height="7" fill="#d1483f"/><rect x="134" y="28" width="9" height="76" fill="#d1483f"/><rect x="177" y="28" width="9" height="76" fill="#d1483f"/><circle cx="60" cy="70" r="26" fill="#f4a7b9"/><circle cx="268" cy="74" r="22" fill="#f8c3cf"/>' },
  kr: { spot: '韓屋', text: '韓屋是韓國的傳統房子，屋簷兩端微微翹起，地板下面還有暖炕可以取暖。', line: '안녕！答對我的問題，就能蓋韓國郵戳。',
    art: '<rect y="96" width="320" height="34" fill="#a9d17c"/><rect x="96" y="62" width="128" height="38" fill="#efe6d4"/><rect x="74" y="48" width="172" height="16" rx="4" fill="#3a3a44"/><rect x="104" y="36" width="112" height="14" rx="4" fill="#3a3a44"/><rect x="146" y="72" width="28" height="28" fill="#8a6a4a"/><rect x="262" y="20" width="6" height="76" fill="#e9eef0"/><rect x="254" y="30" width="22" height="10" rx="3" fill="#5fa8a0"/>' },
  ph: { spot: '吉普尼', text: '吉普尼是菲律賓最有名的公車，車身畫滿鮮豔的圖案，每一台都不一樣。', line: '你好～答對我的問題，就能蓋菲律賓郵戳！',
    art: '<rect y="96" width="320" height="34" fill="#f2e3b3"/><rect x="88" y="54" width="150" height="40" rx="6" fill="#2f7fc1"/><rect x="96" y="46" width="134" height="10" fill="#f2c14e"/><rect x="104" y="62" width="22" height="16" fill="#e6f2fb"/><rect x="134" y="62" width="22" height="16" fill="#e6f2fb"/><rect x="164" y="62" width="22" height="16" fill="#e6f2fb"/><rect x="194" y="62" width="22" height="16" fill="#e6f2fb"/><circle cx="114" cy="98" r="10" fill="#3a2e2a"/><circle cx="210" cy="98" r="10" fill="#3a2e2a"/><rect x="40" y="30" width="8" height="66" fill="#8a6440"/><rect x="20" y="22" width="48" height="12" rx="6" fill="#3fa66b"/>' },
  vn: { spot: '梯田與斗笠', text: '越南的稻田沿著山坡一層層往上蓋，叫做梯田。農夫戴的斗笠可以遮陽也能擋雨。', line: 'Xin chào！答對我的問題，就能蓋越南郵戳。',
    art: '<rect y="100" width="320" height="30" fill="#7fae5a"/><rect x="40" y="82" width="240" height="20" fill="#9cc25a"/><rect x="70" y="64" width="180" height="20" fill="#7fae5a"/><rect x="100" y="46" width="120" height="20" fill="#9cc25a"/><path d="M130 42 L160 14 L190 42 Z" fill="#e8d39a"/><rect x="128" y="40" width="64" height="5" fill="#d9c07a"/>' },
  th: { spot: '尖頂寺廟', text: '泰國寺廟的屋頂又尖又高，用金色和橘紅色裝飾，在陽光下閃閃發亮。', line: 'Sawasdee！答對我的問題，就能蓋泰國郵戳。',
    art: '<rect y="98" width="320" height="32" fill="#e9d9b5"/><rect x="106" y="64" width="108" height="36" fill="#fffaf0"/><path d="M96 66 L160 34 L224 66 Z" fill="#e2622b"/><path d="M118 44 L160 14 L202 44 Z" fill="#e0b13a"/><rect x="157" y="2" width="6" height="16" fill="#e0b13a"/><rect x="146" y="76" width="28" height="24" fill="#c4501f"/><ellipse cx="62" cy="104" rx="34" ry="8" fill="#7fc6dd"/><circle cx="54" cy="100" r="6" fill="#ffc4d6"/>' },
};
const chipStyle = (el, id) => { el.style.background = COUNTRY[id].chip; el.style.color = COUNTRY[id].ink; };
const islandOf = rg => rg && rg.kind === 'island' ? rg.I.id : null;
let curIsland = 'tw';

// 名牌
function updatePlate(online) {
  if (online !== undefined) updatePlate.n = online;
  $('npName').textContent = myName || '旅人';
  $('npMeta').textContent = `郵戳 ${stampCount()}/6・在線 ${updatePlate.n || 1} 人`;
  $('npAvatar').style.background = hex(World.CLOTH[app.color]);
  $('npAvatar').style.setProperty('--skin', hex(World.SKINS[app.skin]));
  $('bookCount').textContent = `${stampCount()}/6`;
  $('rtProg').textContent = `進度已保存，郵戳 ${stampCount()}/6`;
}

// 提示排隊：入境卡、資訊卡、聊天提示不會同時跳出，一個結束才換下一個
const Notice = {
  list: [], busy: null,
  push(kind, run, key) {
    if (key) this.list = this.list.filter(n => n.key !== key);  // 同一種只留最新一則
    this.list.push({ kind, run, key }); this.next();
  },
  next() { if (this.busy || !this.list.length || document.body.classList.contains('creating') || tourIdx >= 0) return; const n = this.list.shift(); this.busy = n.kind; n.run(() => { this.busy = null; setTimeout(() => this.next(), 250); }); },
};

// 上方中間：入境提示卡
function showArrive(id, done) {
  const C = COUNTRY[id], el = $('arrive');
  const order = Object.keys(visited).sort((a, b) => visited[a] - visited[b]).indexOf(id) + 1;
  $('arTitle').textContent = `歡迎來到${C.name}`;
  $('arChip').textContent = `${C.name}・第 ${order || 1} 站`; chipStyle($('arChip'), id);
  $('arTape').style.background = World.ISLANDS.find(i => i.id === id).color;
  $('arIntro').textContent = ENTRY[id].intro; $('arCity').textContent = ENTRY[id].city; $('arHi').textContent = ENTRY[id].hi;
  el.classList.remove('out'); el.classList.add('on'); document.body.classList.add('arriving');
  setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.classList.remove('on', 'out'); document.body.classList.remove('arriving'); done(); }, 400); }, 5200);
}

// 國家資訊卡
const infoSeen = {};
function openInfo(id, done) {
  const C = COUNTRY[id], I = INFO[id], done1 = prog.stamps[id];
  $('infoChip').textContent = C.name; chipStyle($('infoChip'), id);
  $('infoTape').style.background = C.stamp;
  $('infoTitle').textContent = I.spot; $('infoText').textContent = I.text;
  $('infoArt').innerHTML = `<svg viewBox="0 0 320 130" preserveAspectRatio="xMidYMax slice"><rect width="320" height="130" fill="#cfe9ff"/>${I.art}</svg>`;
  $('infoWho').textContent = QUIZ[id].who; $('infoLine').textContent = done1 ? '你已經蓋到我的郵戳了，要不要再聊聊？' : I.line;
  $('infoFace').innerHTML = portrait(id, 'talk');
  $('infoQuiz').textContent = done1 ? '再聊一次' : '開始答題';
  $('info').dataset.id = id; $('info').classList.add('on'); tutFlags.talk = true;
  openInfo.done = done || null; infoSeen[id] = true;
  setTimeout(() => $('infoQuiz').focus({ preventScroll: true }), 50);
}
function closeInfo() { $('info').classList.remove('on'); const d = openInfo.done; openInfo.done = null; if (d) d(); }

// 下方：附近提示（手機）／E 鍵提示（電腦）／互動鍵
let nearNow = null;
function updateNear() {
  const it = nearNow, id = curIsland;
  let name, act;
  if (it) {
    name = it.npc ? `${INFO[it.npc].spot}・${QUIZ[it.npc].who}` : it.snack ? SNACK[it.snack].name : it.id === 'dive' ? '跳水口' : it.id === 'dress' ? '更衣室' : it.label;
    act = it.npc ? '說話' : it.snack ? '吃' : it.id === 'dive' ? '跳水' : it.id === 'dress' ? '換裝' : '互動';
  } else if (id) { name = `${INFO[id].spot}・${QUIZ[id].who}`; act = null; }
  else { name = World.mode && World.mode() === 'swim' ? '海上（游到石階就能上岸）' : '橋上'; act = null; }
  $('nearName').textContent = name;
  $('nearInfo').hidden = !id;
  $('actBtn').textContent = act || '互動'; $('actBtn').classList.toggle('idle', !act); $('actBtn').classList.toggle('long', !!act && act.length > 2);
  $('actBtn').setAttribute('aria-label', act ? `${act}：${name}` : '互動（附近沒有可以互動的東西）');
  $('kbE').classList.toggle('near', !!act); $('kbEText').textContent = act ? `${act}・${name}` : '互動';
  $('kbE').querySelector('kbd').textContent = it && it.id === 'dive' ? '空白' : 'E';
}

// 手機：名牌下面的最新聊天（排隊顯示）
function showLastChat(who, text) {
  Notice.push('chat', done => {
    $('lcWho').textContent = who; $('lcText').textContent = text;
    const el = $('lastChat'); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    setTimeout(done, 1800);
  }, 'chat');
}

// 大地圖（M）：另一個 p5 畫布，只有打開時才畫
let bigMapP = null;
function openBigMap() {
  $('bigMap').classList.add('on');
  if (!bigMapP) bigMapP = new p5(p => {
    const S = 520, SC = S / 100;
    p.setup = () => { p.createCanvas(S, S).parent('bigMapCv'); p.pixelDensity(Math.min(2, window.devicePixelRatio || 1)); p.textFont('Noto Sans TC'); };
    p.draw = () => { if ($('bigMap').classList.contains('on')) drawMap(p, S, SC, true); };
    p.mousePressed = () => {
      if (!$('bigMap').classList.contains('on') || p.mouseX < 0 || p.mouseY < 0 || p.mouseX > S || p.mouseY > S) return;
      const x = (p.mouseX - S / 2) / SC, z = (p.mouseY - S / 2 - 2) / SC;
      if (World.groundAt(x, z) !== null) { World.walkTo(x, z); closeTop('bigMap'); }
    };
  });
}
// 大小地圖共用的畫法
function drawMap(p, S, SC, big) {
  const toMap = (x, z) => [S / 2 + x * SC, S / 2 + 2 + z * SC];
  p.clear(); p.noStroke(); p.fill('#8cc8ea'); p.rect(0, 0, S, S, big ? 16 : 12);
  World.BRIDGES.forEach(B => {
    const col = { jp: '#d1483f', kr: '#9a9aa4', ph: '#c9b06a', vn: '#9a6b45', th: '#e0b13a' }[B.to];
    p.stroke(col); p.strokeWeight(big ? 8 : 3.2); p.line(...toMap(B.a.x, B.a.z), ...toMap(B.b.x, B.b.z));
  });
  p.noStroke();
  World.ISLANDS.forEach(I => {
    const [x, y] = toMap(I.x, I.z);
    p.fill(p.color(I.color)); p.circle(x, y, I.r * 2 * SC + (big ? 6 : 3));
    p.fill('#a9d17c'); p.circle(x, y, I.r * 2 * SC - (big ? 6 : 3));
    if (big || !isTouch) { p.fill('#3a2e2a'); p.textAlign(p.CENTER, p.CENTER); p.textSize(big ? 22 : 10); p.textStyle(p.BOLD); p.text(I.short, x, y); }
  });
  World.GAPS.forEach(g => {
    if (g.kind === 'bridge') return;
    const [x, y] = toMap(g.I.x + Math.cos(g.a) * g.I.r, g.I.z + Math.sin(g.a) * g.I.r);
    p.fill(g.kind === 'dive' ? '#e8483b' : '#7d8794'); p.circle(x, y, big ? 12 : 5);
  });
  World.remoteIds().forEach(id => {
    const pos = World.remotePos(id), pr = peers.get(id) || {}; const [x, y] = toMap(pos.x, pos.z);
    p.fill(hex(World.CLOTH[Math.abs(pr.look | 0) % 6])); p.stroke('#3a2e2a'); p.strokeWeight(big ? 2 : 1); p.circle(x, y, big ? 16 : 7); p.noStroke();
    if (big && pr.name) { p.fill('#3a2e2a'); p.textSize(13); p.textStyle(p.NORMAL); p.text(pr.name, x, y - 16); }
  });
  const pl = World.player; const [px, py] = toMap(pl.position.x, pl.position.z), k = big ? 2 : 1;
  p.push(); p.translate(px, py); p.rotate(-pl.rotation.y + Math.PI);
  p.fill('#3a2e2a'); p.stroke('#fffaf0'); p.strokeWeight(1.5 * k); p.triangle(0, -7 * k, 5 * k, 5 * k, -5 * k, 5 * k); p.pop();
}

// 關掉最上層的彈窗；什麼都沒開時，Esc 會打開暫停選單
const POPS = ['homeAsk', 'postcard', 'shotCard', 'bigMap', 'info', 'emotePop', 'online', 'chat', 'settings', 'passport'];
function isOpen(id) { return $(id).classList.contains('on'); }
function closeTop(id) {
  if (id === 'info') return closeInfo();
  if (id === 'passport') return togglePassport();
  if (id === 'finish') return $('finOk').click();
  if (id === 'settings') { $('settings').classList.remove('on'); $('settingsBtn').focus({ preventScroll: true }); return; }
  $(id).classList.remove('on');
  if (id === 'online') $('nameplate').setAttribute('aria-expanded', 'false');
  if (id === 'emotePop') { $('emoteBtn').setAttribute('aria-expanded', 'false'); $('chatEmote').setAttribute('aria-expanded', 'false'); }
}
function escPressed() {
  const top = POPS.find(id => isOpen(id) && !(id === 'chat' && !isTouch));
  if (top) { closeTop(top); return; }
  openSettings('暫停');
}
function openSettings(title) { $('setTitle').textContent = title; $('settings').classList.add('on'); $('resumeBtn').focus({ preventScroll: true }); }

// 開始旅行時：手機（Android Chrome）嘗試全螢幕並鎖定橫向；iPhone 不支援就靠直式提示畫面
async function tryLandscape() {
  if (!isTouch) return;
  try { if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch (e) {}
  try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (e) {}
}

function setupHUD() {
  setupTour();
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => closeTop(b.dataset.close));
  $('nameplate').onclick = () => { const on = !isOpen('online'); $('online').classList.toggle('on', on); $('nameplate').setAttribute('aria-expanded', on); };
  $('settingsBtn').onclick = () => isOpen('settings') ? closeTop('settings') : openSettings('設定');
  $('resumeBtn').onclick = () => closeTop('settings');
  $('fsBtn').onclick = () => { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch (e) {} };
  $('nearInfo').onclick = () => { if (curIsland) { $('info').classList.contains('on') ? closeInfo() : openInfo(curIsland); } };
  $('infoQuiz').onclick = () => { const id = $('info').dataset.id; closeInfo(); openDialog(id); };
  $('infoPhoto').onclick = () => { closeInfo(); setPhoto(true); };
  const emoteToggle = btn => { const on = !isOpen('emotePop'); $('emotePop').classList.toggle('on', on); btn.setAttribute('aria-expanded', on); };
  $('emoteBtn').onclick = () => emoteToggle($('emoteBtn'));
  $('chatEmote').onclick = () => emoteToggle($('chatEmote'));
  $('chatBtn').onclick = () => { $('chat').classList.add('on'); $('chatIn').focus(); };
  $('lastChat').onclick = () => { $('chat').classList.add('on'); $('chatIn').focus(); };
  $('startBtn').addEventListener('click', tryLandscape);
  updatePlate(); updateNear();
}

// ---------- 介面：時段貼紙、設定、所在位置、互動提示、搖桿 ----------
function setupUI() {
  $('clock').onclick = () => { const n = World.nextTime(); $('clock').textContent = n; $('clock').dataset.t = n; };
  setupHUD();
  document.querySelectorAll('[data-keys]').forEach(b => b.onclick = () => {
    World.setKeyMode(b.dataset.keys);
    document.querySelectorAll('[data-keys]').forEach(x => x.classList.toggle('on', x === b));
    save('hcb-keys', b.dataset.keys);
    $('keyHint').textContent = { both: 'WASD／方向鍵', wasd: 'WASD', arrows: '方向鍵' }[b.dataset.keys];
  });
  const k = load('hcb-keys', null); if (k) { const b = document.querySelector(`[data-keys="${k}"]`); if (b) b.click(); }
  World.onRegion((name, rg) => {
    $('whereName').textContent = rg.kind === 'island' ? rg.I.short + '島' : name;
    curIsland = islandOf(rg);
    if (curIsland) { $('rtChip').textContent = COUNTRY[curIsland].name + '島'; chipStyle($('rtChip'), curIsland); }
    if (!curIsland && rg.kind === 'bridge') lastArrive = null;
    updateNear();
    checkEntry(rg);
    if (rg.kind === 'island' && rg.I.id !== 'tw') tutFlags.cross = true;
  });
  setupPhotoUI();
  $('homeBtn').onclick = askHome; $('homeNo').onclick = () => $('homeAsk').classList.remove('on'); $('homeYes').onclick = goHome;
  $('tutSkip').onclick = endTut; $('tutNext').onclick = endTut;
  $('tutAgain').onclick = () => { $('settings').classList.remove('on'); startTut(); };
  Object.keys(eaten).forEach(id => World.setSnackEaten(id));
  let nearIt = null;
  World.onNear(it => { nearIt = it; nearNow = it; updateNear(); });
  // 互動：靠近吉祥物先打開國家資訊卡，從卡片上的「開始答題」進入對話
  const interact = () => { if (!nearIt) return; if (nearIt.id === 'dress') openCreator('dress'); else if (nearIt.id === 'dive') World.dive(); else if (nearIt.snack) eatSnack(nearIt.snack); else if (nearIt.npc) { if (isOpen('info')) closeInfo(); openInfo(nearIt.npc); } };
  $('actBtn').onclick = interact;
  window.togglePassport = () => { const on = !$('passport').classList.contains('on'); if (on) tutFlags.book = true; renderPassport(); $('passport').classList.toggle('on', on); };
  $('bookBtn').onclick = togglePassport; $('ppClose').onclick = togglePassport;
  window.addEventListener('resize', () => {});
  $('finOk').onclick = () => { $('finish').classList.remove('on'); World.setEnabled(true); };
  $('finCard_pc').onclick = showPostcard; $('ppPostcard').onclick = () => { if (stampCount() === 6) showPostcard(); else toast('集滿六國郵戳就能做明信片喔'); };
  $('pcClose').onclick = () => $('postcard').classList.remove('on');
  World.setSfx(k => Sound.sfx(k));
  const setMusicBtn = () => { $('muteBtn').textContent = '背景音樂：' + (Sound.on ? '開' : '關'); $('muteBtn').classList.toggle('on', Sound.on); $('muteBtn').setAttribute('aria-pressed', Sound.on); };
  $('muteBtn').onclick = () => { Sound.music(!Sound.on); save('hcb-music', Sound.on); setMusicBtn(); };
  $('startBtn').addEventListener('click', () => { Sound.unlock(); if (load('hcb-music', true)) Sound.music(true); setMusicBtn(); });
  // 音量滑桿
  [['mVol', 'm'], ['sVol', 's']].forEach(([el, k]) => {
    const r = $(el), out = $(el + 'Out'); r.value = Math.round(Sound.vol[k] * 100); out.textContent = r.value;
    r.oninput = () => { out.textContent = r.value; Sound.setVolume(k, r.value / 100); if (k === 'm' && r.value > 0 && !Sound.on) { Sound.music(true); setMusicBtn(); } };
    r.onchange = () => { if (k === 's') { Sound.unlock(); Sound.sfx('correct'); } };
  });
  // 手動切換天氣

  World.onWeather(w => { if (w === 'rain') toast('開始下雨了，傘自動撐開～'); if (w === 'rainbow') toast('雨停了，快看天空的彩虹！'); });
  $('dlgClose').onclick = closeDialog;
  Object.keys(prog.stamps).forEach(id => World.setNpcDone(id, true));
  renderPassport();
  addEventListener('keydown', e => {
    if (/INPUT|TEXTAREA/.test(e.target.tagName) || document.body.classList.contains('creating')) return;
    if (dlg) {                                // 對話中：1～4 選答案、Enter 或空白鍵繼續、Esc 離開
      const n = Number(e.key); const bs = [...document.querySelectorAll('#dlgOpts .ans')];
      if (n >= 1 && n <= bs.length && !bs[n - 1].disabled) bs[n - 1].click();
      if ((e.code === 'Enter' || e.code === 'Space') && !$('dlgNext').hidden) { e.preventDefault(); $('dlgNext').click(); }
      if (e.code === 'Escape') closeDialog();
      return;
    }
    if (photoOn) {                            // 拍照模式：空白鍵或 Enter 按快門、Esc 或 P 離開
      if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); shutter(); return; }
      if (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'KeyC') { setPhoto(false); return; }
      if (e.code === 'KeyG') doEmote('wave');
      return;
    }
    if ((e.code === 'KeyP' || e.code === 'KeyC') && !$('passport').classList.contains('on') && !isOpen('settings')) { closeInfo(); setPhoto(true); return; }
    if ($('finish').classList.contains('on')) { if (e.code === 'Escape' || e.code === 'Enter') $('finOk').click(); return; }
    if (e.code === 'Escape') { escPressed(); return; }
    if (isOpen('settings') || isOpen('homeAsk')) return;
    if (e.code === 'KeyJ') togglePassport();
    if (e.code === 'KeyE') interact();
    if (e.code === 'KeyM') { isOpen('bigMap') ? closeTop('bigMap') : openBigMap(); }
    if (e.code === 'Space' && nearIt && nearIt.id === 'dive') World.dive();
    if (e.code === 'KeyG') doEmote('wave');
    if (e.code === 'Enter') { e.preventDefault(); $('chat').classList.add('on'); $('chatIn').focus(); }
  });
  // 手機：虛擬搖桿
  const pad = $('joy'), knob = $('knob');
  let jid = null, cx = 0, cy = 0;
  pad.addEventListener('pointerdown', e => { jid = e.pointerId; const r = pad.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; pad.setPointerCapture(jid); move(e); });
  pad.addEventListener('pointermove', e => { if (e.pointerId === jid) move(e); });
  const end = () => { jid = null; World.joy.x = World.joy.y = 0; knob.style.transform = ''; };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  function move(e) {
    let dx = (e.clientX - cx) / 45, dy = (e.clientY - cy) / 45; const d = Math.hypot(dx, dy);
    if (d > 1) { dx /= d; dy /= d; }
    World.joy.x = dx; World.joy.y = dy; knob.style.transform = `translate(${dx * 30}px, ${dy * 30}px)`;
  }
  $('introNet').textContent = Net.ok ? '已找到老師的伺服器，捏好角色就能和同學一起玩' : '找不到老師的伺服器，可以先單人遊玩';
  renderOnline([]);
}

// ---------- p5：主迴圈與小地圖 ----------
new p5(p => {
  const S = 190, SCALE = S / 100;           // 小地圖 190px 顯示 100 個世界單位
  const toMap = (x, z) => [S / 2 + x * SCALE, S / 2 + 2 + z * SCALE];
  p.setup = () => {
    const c = p.createCanvas(S, S); c.parent('minimap');
    p.pixelDensity(Math.min(2, window.devicePixelRatio || 1));
    World.init($('world'));
    World.setAppearance(app);
    World.setEnabled(false);
    setupUI();
    startIntro();
    c.mousePressed(() => {                  // 電腦：點小地圖就自動走過去；手機：點了打開大地圖
      if (isTouch) { openBigMap(); return; }
      const x = (p.mouseX - S / 2) / SCALE, z = (p.mouseY - S / 2 - 2) / SCALE;
      if (World.groundAt(x, z) !== null) World.walkTo(x, z);
    });
    $('loading').classList.add('done');
  };
  p.draw = () => {
    const dt = Math.min(0.05, p.deltaTime / 1000 || 0.016);
    World.update(dt);
    Net.tick();
    drawTags();
    drawMinimap();
  };
  function drawMinimap() { drawMap(p, S, SCALE, false); }
}, 'minimap');

// 這頁的空白鍵與方向鍵是給遊戲用的，不要捲動頁面
addEventListener('keydown', e => { if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && !/INPUT|TEXTAREA/.test(e.target.tagName)) e.preventDefault(); });
