// 아바타 소개팅 — 조종자 폰 화면
// 칠판 번호(또는 QR의 ?c=번호)로 들어와 조종 자리를 잡고, 지시를 보내면 칠판에 뜹니다.
import { connect, fmt, clean, clientId, within, CODE_RE } from "./core.js";
import { PRESETS } from "./presets.js";

const $ = (id) => document.getElementById(id);
const thread = $("thread"), say = $("say"), num = $("num");
const cid = clientId();
const COOL = 1000; // 지시 사이 최소 간격(ms) — 칠판이 도배되지 않게

let fb = null, code = "", meta = null, online = false, everOnline = false, subs = [];
let coolUntil = 0, lastPing = 0, typing = false, tab = 0, lastDice = "", joining = false, toastTimer = 0;
const bubbles = new Map(); // 지시 id → 말풍선
const pending = new Set(); // 아직 칠판에 닿지 않은 지시 id

function view(name) {
  for (const v of ["join", "gone", "chat"]) $(v).hidden = v !== name;
}
function toBottom() { thread.scrollTop = thread.scrollHeight; }
function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- 들어가기 ---------- */
async function join(c) {
  if (joining) return;
  joining = true;
  $("go").disabled = true;
  $("go").textContent = "들어가는 중";
  $("jerr").textContent = "";
  let why = "";
  try {
    fb = await within(connect(), 15000);
    fb.wake();
    const { D } = fb;
    const m = (await within(D.get(fb.at(c, "meta")), 10000)).val();
    if (!m) why = "그 번호로 열린 판이 없어요. 칠판 번호를 다시 봐요.";
    else if (m.st === "done") why = "이미 끝난 판이에요. 칠판의 새 번호를 넣어요.";
    else {
      const cur = (await within(D.get(fb.at(c, "ctrl")), 10000)).val();
      if (cur && cur !== cid) why = "다른 조종자가 먼저 들어왔어요.";
      else if (!cur) {
        // 자리가 비어 있을 때만 내 id를 적음(동시에 눌러도 한 명만 성공)
        const r = await within(D.runTransaction(fb.at(c, "ctrl"), (v) => (v === null ? cid : undefined)), 10000);
        if (!r.committed || r.snapshot.val() !== cid) why = "다른 조종자가 먼저 들어왔어요.";
      }
    }
  } catch (e) {
    why = "연결하지 못했어요. 인터넷을 확인하고 다시 눌러요.";
    console.warn("들어가기 실패", e);
  }
  joining = false;
  $("go").disabled = false;
  $("go").textContent = "들어가기";
  if (why) {
    num.value = c;
    $("jerr").textContent = why;
    view("join");
    if (fb) fb.rest();
    return;
  }
  enter(c);
}
function enter(c) {
  code = c;
  meta = null;
  say.value = "";
  bubbles.forEach((li) => li.remove());
  bubbles.clear();
  pending.clear();
  try { history.replaceState(null, "", "?c=" + c); } catch (e) {}
  view("chat");
  panel(false);
  paint();
  fitViewport();
  const { D } = fb;
  subs.push(D.onValue(fb.at(c, "meta"), (s) => {
    meta = s.val();
    if (!meta) return leave("칠판에 새 번호가 뜨면 다시 들어와요.");
    paint();
  }));
  subs.push(D.onValue(fb.at(c, "ctrl"), (s) => {
    if (s.val() !== cid) leave("조종 자리가 비워졌어요. 칠판 번호로 다시 들어와요.");
  }));
  subs.push(D.onChildAdded(fb.at(c, "m"), (s) => addBubble(s.key, s.val())));
  subs.push(D.onChildRemoved(fb.at(c, "m"), (s) => dropBubble(s.key)));
  subs.push(fb.onOnline((v) => { online = v; if (v) everOnline = true; paint(); }));
  D.onDisconnect(fb.at(c, "typ")).remove().catch(() => {});
}
function leave(why) {
  if (!code) return;
  subs.forEach((off) => { try { off(); } catch (e) {} });
  subs = [];
  code = "";
  meta = null;
  typing = false;
  $("why").textContent = why;
  view("gone");
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  if (fb) fb.rest();
}

/* ---------- 대화 ---------- */
function addBubble(k, v) {
  if (!v || typeof v.t !== "string" || bubbles.has(k)) return;
  const li = document.createElement("li");
  li.className = "me";
  li.textContent = v.t;
  bubbles.set(k, li);
  thread.insertBefore(li, $("tick"));
  paint();
  toBottom();
}
function dropBubble(k) {
  const li = bubbles.get(k);
  if (!li) return;
  li.remove();
  bubbles.delete(k);
  if (!pending.has(k)) toast("진행자가 지시를 지웠어요");
  paint();
}
function canSend() {
  return !!code && !!meta && meta.st !== "done" && Date.now() >= coolUntil;
}
async function send(text) {
  text = clean(text);
  if (!text || !canSend()) return false;
  const { D } = fb, room = code;
  const ref = D.push(fb.at(room, "m")), k = ref.key;
  coolUntil = Date.now() + COOL;
  cool();
  pending.add(k);
  quiet();
  paint();
  try {
    await D.set(ref, { t: text, at: D.serverTimestamp(), by: cid });
    pending.delete(k);
    paint();
    return true;
  } catch (e) {
    const li = bubbles.get(k);
    if (li) { li.remove(); bubbles.delete(k); }
    pending.delete(k);
    if (code === room) toast("못 보냈어요. 다시 보내요.");
    paint();
    return false;
  }
}
function cool() {
  $("chat").classList.add("cool");
  syncSend();
  setTimeout(() => {
    if (Date.now() >= coolUntil) $("chat").classList.remove("cool");
    syncSend();
  }, COOL + 30);
}
function syncSend() {
  $("send").disabled = !say.value.trim() || !canSend();
}

// 입력 중이면 칠판에 점 세 개가 뜸
function ping() {
  if (!code || !fb) return;
  if (!say.value.trim()) return quiet();
  const n = Date.now();
  if (n - lastPing < 1500) return;
  lastPing = n;
  typing = true;
  fb.D.set(fb.at(code, "typ"), fb.D.serverTimestamp()).catch(() => {});
}
function quiet() {
  if (!typing || !code || !fb) return;
  typing = false;
  lastPing = 0;
  fb.D.remove(fb.at(code, "typ")).catch(() => {});
}

function paint() {
  if (!code) return;
  const done = !!meta && meta.st === "done";
  $("st").textContent = "칠판 " + code + (online ? "에 연결됨" : everOnline ? " 연결 끊김" : " 연결 중");
  $("note").hidden = bubbles.size > 0 || done;
  const tick = $("tick");
  tick.hidden = bubbles.size === 0;
  const lastKey = Array.from(bubbles.keys()).pop();
  tick.textContent = pending.has(lastKey) ? "보내는 중" : "칠판에 떴어요";
  $("composer").hidden = done;
  $("closed").hidden = !done;
  $("sent").textContent = bubbles.size;
  if (done) panel(false);
  syncSend();
  clock();
}
function clock() {
  if (!code || !fb) return;
  let left = ((meta && +meta.dur) || 180) * 1000;
  if (meta && meta.st === "run") left = (+meta.end || 0) - fb.now();
  if (meta && meta.st === "done") left = 0;
  $("clock").textContent = fmt(left);
  $("clock").classList.toggle("low", !!meta && meta.st !== "wait" && left <= 10000);
}
setInterval(clock, 250);

/* ---------- 지시 목록 ---------- */
function panel(on) {
  const p = $("panel");
  const show = on === undefined ? p.hidden : on;
  p.hidden = !show;
  $("open").setAttribute("aria-expanded", String(show));
  if (show) { say.blur(); drawTabs(); drawList(); }
  toBottom();
}
function drawTabs() {
  const box = $("tabs");
  box.textContent = "";
  PRESETS.forEach((g, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tab";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(i === tab));
    b.textContent = g.name;
    b.addEventListener("click", () => { tab = i; drawTabs(); drawList(); });
    box.append(b);
  });
  const dice = document.createElement("button");
  dice.type = "button";
  dice.className = "tab dice";
  dice.textContent = "아무거나";
  dice.addEventListener("click", () => {
    const every = PRESETS.flatMap((g) => g.items).filter((t) => t !== lastDice);
    lastDice = every[Math.floor(Math.random() * every.length)];
    send(lastDice);
  });
  box.append(dice);
}
function drawList() {
  const ul = $("plist");
  ul.textContent = "";
  ul.scrollTop = 0;
  (PRESETS[tab] ? PRESETS[tab].items : []).forEach((text) => {
    const li = document.createElement("li"), b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.addEventListener("click", () => send(text));
    li.append(b);
    ul.append(li);
  });
}

/* ---------- 입력 ---------- */
$("open").addEventListener("click", () => panel());
say.addEventListener("focus", () => panel(false));
say.addEventListener("input", () => { syncSend(); ping(); });
say.addEventListener("blur", quiet);
$("send").addEventListener("pointerdown", (e) => e.preventDefault()); // 눌러도 키보드가 내려가지 않게
$("composer").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = say.value;
  if (!clean(text) || !canSend()) return;
  say.value = "";
  syncSend();
  send(text).then((ok) => {
    if (!ok && !say.value) { say.value = text; syncSend(); }
  });
});

num.addEventListener("input", () => {
  num.value = num.value.replace(/\D/g, "").slice(0, 4);
  $("jerr").textContent = "";
  if (num.value.length === 4) join(num.value);
});
$("jf").addEventListener("submit", (e) => {
  e.preventDefault();
  if (CODE_RE.test(num.value)) join(num.value);
  else $("jerr").textContent = "번호 4자리를 넣어요.";
});
$("back").addEventListener("click", () => {
  num.value = "";
  $("jerr").textContent = "";
  view("join");
  num.focus();
});

/* ---------- 키보드가 올라와도 입력줄이 보이게 ---------- */
const vv = window.visualViewport;
function fitViewport() {
  document.documentElement.style.setProperty("--vvh", (vv ? vv.height : innerHeight) + "px");
  if (vv && vv.offsetTop) scrollTo(0, 0);
  toBottom();
}
if (vv) {
  vv.addEventListener("resize", fitViewport);
  vv.addEventListener("scroll", fitViewport);
}
addEventListener("resize", fitViewport);
fitViewport();

/* ---------- 시작: QR로 왔으면 바로 들어가기 ---------- */
const fromQr = new URLSearchParams(location.search).get("c") || "";
if (CODE_RE.test(fromQr)) {
  num.value = fromQr;
  join(fromQr);
}
