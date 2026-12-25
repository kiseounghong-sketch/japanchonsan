// 아바타 소개팅 — 칠판 화면
// 판 하나 = 번호 하나. [새 판]을 누르면 지난 방을 지우고 새 번호를 받아요.
import { connect, store, fmt, within, CODE_RE } from "./core.js";

const $ = (id) => document.getElementById(id);
const thread = $("thread");
const DURS = [120, 180, 300];
const SHOW = 6; // 칠판에 남겨 두는 말풍선 수

let dur = +store("avatar.dur");
if (!DURS.includes(dur)) dur = 180;
let sound = store("avatar.snd") !== "0";

let fb = null, code = "", meta = null, ctrl = null, typ = 0, online = false, everOnline = false;
let subs = [], all = [];
const nodes = new Map(); // 지시 id → 말풍선
let switching = false, starting = false, ending = false, finShown = false, armed = 0, reopenAt = 0;

/* ---------- 소리: 지시가 오면 '띵', 시간이 끝나면 종 ---------- */
let ac = null, unlocked = false, lockedAtDown = false;
// 브라우저는 화면을 한 번 눌러야 소리를 허락함 → 처음 누를 때 풀어 둠
function unlock() {
  lockedAtDown = !unlocked;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    return (ac.state === "suspended" ? ac.resume() : Promise.resolve()).then(() => {
      const was = unlocked;
      unlocked = ac.state === "running";
      if (unlocked !== was) paintOpts();
    }).catch(() => {});
  } catch (e) { return Promise.resolve(); }
}
function tone(freq, at, len, vol) {
  const a = ac;
  if (!a || a.state !== "running") return;
  const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + at;
  o.type = "triangle";
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + len + 0.05);
}
function ding() { if (sound) { tone(880, 0, 0.18, 0.2); tone(1318.5, 0.1, 0.34, 0.2); } }
function bell() { if (sound) { tone(1046.5, 0, 0.3, 0.22); tone(784, 0.22, 0.3, 0.22); tone(523.25, 0.44, 0.8, 0.22); } }
addEventListener("pointerdown", unlock, { passive: true });

/* ---------- 대기 화면 ---------- */
function drawQr(text) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += "M" + c + " " + r + "h1v1h-1z";
  $("qr").innerHTML =
    '<svg viewBox="-2 -2 ' + (n + 4) + " " + (n + 4) + '" shape-rendering="crispEdges" role="img" aria-label="조종자 입장 QR">' +
    '<path fill="#2A1730" d="' + d + '"/></svg>';
}
function drawLobby() {
  $("code").textContent = code || "····";
  $("url").textContent = location.host + new URL("./", location.href).pathname.replace(/\/$/, "");
  if (code) drawQr(new URL("./?c=" + code, location.href).href);
  else $("qr").textContent = "";
}
function paintOpts() {
  document.querySelectorAll("[data-dur]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.dur === dur)));
  $("snd").textContent = !sound ? "소리 꺼짐" : unlocked ? "소리 켜짐" : "소리 켜기";
  $("snd").setAttribute("aria-pressed", String(sound && unlocked));
}

/* ---------- 말풍선 ---------- */
function paint(freshKey) {
  const show = all.slice(-SHOW);
  const keep = new Set(show.map((m) => m.k));
  for (const [k, el] of nodes) if (!keep.has(k)) { el.remove(); nodes.delete(k); }
  show.forEach((m, i) => {
    let el = nodes.get(m.k);
    if (!el) {
      el = document.createElement("li");
      el.className = "msg";
      el.textContent = m.t;
      nodes.set(m.k, el);
    }
    const now = i === show.length - 1;
    if (!now) el.style.fontSize = "";
    el.classList.toggle("now", now);
    el.classList.toggle("pop", now && m.k === freshKey);
    if (thread.children[i] !== el) thread.insertBefore(el, thread.children[i] || null);
  });
  $("count").textContent = all.length;
  $("empty").hidden = all.length > 0;
  fit();
}
// 방금 온 지시를 칸에 꽉 차게: 짧으면 크게, 길면 줄여서
function fit() {
  const el = thread.querySelector(".msg.now");
  if (!el || !thread.clientHeight) return;
  const vh = $("unit").getBoundingClientRect().width / 100; // CSS의 --u 한 칸(px)
  const room = thread.clientHeight * (all.length > 1 ? 0.64 : 0.86) - 4 * vh;
  let lo = 4.2 * vh, hi = 13 * vh;
  el.style.transition = "none";
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    el.style.fontSize = mid + "px";
    if (el.offsetHeight <= room && el.scrollWidth <= el.clientWidth + 1) lo = mid;
    else hi = mid;
  }
  el.style.fontSize = lo + "px";
  void el.offsetHeight;
  el.style.transition = "";
}
function addMsg(k, v) {
  if (!v || typeof v.t !== "string" || all.some((m) => m.k === k)) return;
  all.push({ k, t: v.t });
  const fresh = Math.abs(fb.now() - (+v.at || 0)) < 6000; // 다시 불러온 옛 지시는 소리·튀는 효과 없이
  render();
  paint(fresh ? k : "");
  if (fresh) ding();
}
function dropMsg(k) {
  const i = all.findIndex((m) => m.k === k);
  if (i < 0) return;
  all.splice(i, 1);
  render();
  paint("");
}

/* ---------- 방(판) ---------- */
function stop() {
  subs.forEach((off) => { try { off(); } catch (e) {} });
  subs = [];
  all = [];
  nodes.forEach((el) => el.remove());
  nodes.clear();
  code = ""; meta = null; ctrl = null; typ = 0; finShown = false;
}
function watch(c) {
  stop();
  code = c;
  const { D } = fb;
  drawLobby();
  paint("");
  render();
  subs.push(D.onValue(fb.at(c, "meta"), (s) => {
    meta = s.val();
    if (!meta) return reopen(); // 방이 사라졌으면 새로 열기
    render();
  }));
  subs.push(D.onValue(fb.at(c, "ctrl"), (s) => { ctrl = s.val(); render(); }));
  subs.push(D.onValue(fb.at(c, "typ"), (s) => { typ = +s.val() || 0; }));
  subs.push(D.onChildAdded(fb.at(c, "m"), (s) => addMsg(s.key, s.val())));
  subs.push(D.onChildRemoved(fb.at(c, "m"), (s) => dropMsg(s.key)));
}
async function newRoom() {
  const { D } = fb;
  for (let i = 0; i < 40; i++) {
    const c = String(1000 + Math.floor(Math.random() * 9000));
    const m = (await within(D.get(fb.at(c, "meta")), 8000)).val();
    if (m && fb.now() - (+m.at || 0) < 6 * 3600e3) continue; // 다른 칠판이 쓰는 번호
    await within(D.remove(fb.room(c)), 8000); // 버려진 방의 찌꺼기가 있으면 치우고 씀
    await within(D.set(fb.at(c, "meta"), { at: D.serverTimestamp(), st: "wait", dur }), 8000);
    store("avatar.board", c);
    return c;
  }
  throw new Error("no free code");
}
async function openRoom() {
  let c = store("avatar.board") || "";
  if (CODE_RE.test(c)) {
    const m = (await within(fb.D.get(fb.at(c, "meta")), 8000)).val();
    if (!m || fb.now() - (+m.at || 0) > 3 * 3600e3) c = "";
  } else c = "";
  watch(c || (await newRoom()));
}
async function nextRound() {
  if (switching || !fb) return;
  switching = true;
  const old = code;
  stop();
  drawLobby();
  render();
  $("net").textContent = "새 번호 받는 중";
  try { if (old) await within(fb.D.remove(fb.room(old)), 8000); } catch (e) {}
  try {
    watch(await newRoom());
    $("net").textContent = "";
  } catch (e) {
    $("net").textContent = "새 판을 못 열었어요. [번호 바꾸기]를 다시 눌러요.";
  }
  switching = false;
}
function reopen() {
  if (switching || Date.now() < reopenAt) return;
  reopenAt = Date.now() + 3000;
  nextRound();
}

/* ---------- 화면 ---------- */
function render() {
  const done = !!meta && meta.st === "done";
  const onStage = !!ctrl || done || all.length > 0;
  $("lobby").hidden = onStage;
  $("stage").hidden = !onStage;
  const lost = everOnline ? "인터넷 끊김" : "연결 중";
  $("who").textContent = !online ? lost : ctrl ? "조종자 연결됨" : "조종자 없음, 번호 " + code;
  $("whoBox").classList.toggle("off", !online || !ctrl);
  if (!switching) $("net").textContent = online ? "" : lost;
  $("fin").hidden = !done;
  if (done && !finShown) {
    finShown = true;
    $("finCount").textContent = all.length;
    bell();
  }
  if (!done) finShown = false;
  if (onStage) fit();
  begin();
}
// 첫 지시가 오면 시계 시작
function begin() {
  if (starting || !meta || meta.st !== "wait" || !all.length || !ctrl) return;
  starting = true;
  const len = (+meta.dur || dur) * 1000;
  fb.D.update(fb.at(code, "meta"), { st: "run", end: fb.now() + len })
    .catch(() => {})
    .finally(() => { starting = false; });
}
function tick() {
  if (!fb) return;
  const now = fb.now();
  const done = !!meta && meta.st === "done";
  $("typing").hidden = !(ctrl && typ && now - typ < 3500 && !done);
  let left = ((meta && +meta.dur) || dur) * 1000;
  if (meta && meta.st === "run") left = (+meta.end || 0) - now;
  if (done) left = 0;
  $("clock").textContent = fmt(left);
  $("clock").classList.toggle("low", !!meta && meta.st === "run" && left <= 10000);
  if (meta && meta.st === "run" && left <= 0 && !ending) {
    ending = true;
    fb.D.update(fb.at(code, "meta"), { st: "done" })
      .catch(() => {})
      .finally(() => { setTimeout(() => { ending = false; }, 1500); });
  }
}

/* ---------- 버튼 ---------- */
document.querySelectorAll("[data-dur]").forEach((b) => b.addEventListener("click", () => {
  dur = +b.dataset.dur;
  store("avatar.dur", dur);
  paintOpts();
  if (fb && code && meta && meta.st === "wait") fb.D.update(fb.at(code, "meta"), { dur }).catch(() => {});
}));
$("snd").addEventListener("click", () => {
  if (sound && lockedAtDown) { unlock().then(ding); return; } // 처음 누른 것은 '켜기'
  sound = !sound;
  store("avatar.snd", sound ? "1" : "0");
  paintOpts();
  if (sound) ding();
});
$("full").addEventListener("click", () => {
  const el = document.documentElement;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
});
$("renew").addEventListener("click", nextRound);
$("again").addEventListener("click", nextRound);
$("undo").addEventListener("click", () => {
  const last = all[all.length - 1];
  if (fb && code && last) fb.D.remove(fb.at(code, "m/" + last.k)).catch(() => {});
});
// 진행 중 실수로 누르지 않게 두 번 눌러야 새 판
$("next").addEventListener("click", () => {
  const b = $("next");
  const reset = () => { armed = 0; b.textContent = "새 판"; b.classList.remove("warn"); };
  if (Date.now() < armed) { reset(); nextRound(); return; }
  armed = Date.now() + 3000;
  b.textContent = "한 번 더 누르면 새 판";
  b.classList.add("warn");
  setTimeout(() => { if (armed && Date.now() >= armed) reset(); }, 3100);
});
addEventListener("resize", fit);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

/* ---------- 시작 ---------- */
(async function boot() {
  paintOpts();
  drawLobby();
  try {
    fb = await within(connect(), 15000);
    fb.onOnline((v) => { online = v; if (v) everOnline = true; render(); });
    await openRoom();
  } catch (e) {
    $("net").textContent = "연결하지 못했어요. 인터넷을 확인하고 새로 고침 해요.";
    console.warn("칠판 연결 실패", e);
  }
  setInterval(tick, 200);
})();
