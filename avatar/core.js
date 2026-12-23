// 아바타 소개팅 — 칠판(board.html)과 폰(index.html)이 같이 쓰는 실시간 연결
// 데이터: avatar/r/{번호 4자리}/meta · ctrl · m/{id} · typ   (규칙: database.rules.json의 "avatar")
//   meta  { at, st: "wait" | "run" | "done", dur(초), end(끝나는 서버 시각) }  — 칠판이 씀
//   ctrl  조종자 기기 id — 먼저 들어온 폰 한 대만
//   m     { t: 지시, at, by: 조종자 id }
//   typ   조종자가 입력 중일 때의 서버 시각

const FB = {
  apiKey: "AIzaSyCXNr_vRO-PaZMEuiFYdLzqNqTKRef3Yf4",
  authDomain: "chongsangojapan.firebaseapp.com",
  databaseURL: "https://chongsangojapan-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "chongsangojapan",
  appId: "1:318409475372:web:f784ed0bd9cc44f5c89889",
};
const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";

export const CODE_RE = /^[0-9]{4}$/;
export const MAX_TEXT = 60; // 규칙은 80자까지. 칠판에서 읽히는 길이로 더 짧게 잡음

// localStorage 읽기/쓰기 (막혀 있어도 멈추지 않게)
export function store(key, val) {
  try {
    if (val === undefined) return localStorage.getItem(key);
    if (val === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(val));
  } catch (e) {}
  return null;
}

// 이 기기 id — 새로 고쳐도 조종 자리를 이어 가려고 저장해 둠
export function clientId() {
  let id = store("avatar.cid");
  if (!/^[a-z0-9]{12}$/.test(id || "")) {
    const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
    const rnd = new Uint8Array(12);
    crypto.getRandomValues(rnd);
    id = Array.from(rnd, (n) => abc[n % abc.length]).join("");
    store("avatar.cid", id);
  }
  return id;
}

let live = null;
export function connect() {
  if (!live) {
    live = (async () => {
      const [A, D] = await Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-database.js")]);
      const db = D.getDatabase(A.initializeApp(FB, "avatar"));
      let skew = 0;
      D.onValue(D.ref(db, ".info/serverTimeOffset"), (s) => { skew = +s.val() || 0; });
      return {
        D,
        db,
        now: () => Date.now() + skew, // 서버 기준 지금
        room: (code) => D.ref(db, "avatar/r/" + code),
        at: (code, sub) => D.ref(db, "avatar/r/" + code + "/" + sub),
        onOnline: (fn) => D.onValue(D.ref(db, ".info/connected"), (s) => fn(!!s.val())),
        rest: () => D.goOffline(db), // 안 쓰는 폰은 연결을 내려놓음(무료 요금제 동시 접속 100개)
        wake: () => D.goOnline(db),
      };
    })().catch((e) => { live = null; throw e; });
  }
  return live;
}

// 정해진 시간 안에 안 끝나면 실패로 처리
export function within(promise, ms) {
  return Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
}

export function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

export function clean(text) {
  let t = String(text || "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  const last = t.charCodeAt(t.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) t = t.slice(0, -1); // 잘린 이모지 반쪽 버리기
  return t;
}
