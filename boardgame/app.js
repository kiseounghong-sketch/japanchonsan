// 2학년을 이겨라 — 보드게임 부스 전광판 (전자칠판에서 손으로 눌러 씀)
// 기록은 이 브라우저(localStorage)에만 저장돼요. 서버·로그인·이름 입력 없음.
(function () {
  "use strict";

  // 종목과 도전자 구분 — 이름을 바꾸거나 줄을 더하면 화면에 그대로 반영돼요.
  // (종목을 더하면 index.html의 종목 칸도 하나 더 만들어야 해요)
  var GAMES = [
    { id: "halli", name: "할리갈리" },
    { id: "gonggi", name: "공기" },
    { id: "uno", name: "우노" },
    { id: "chess", name: "체스" }
  ];
  var GROUPS = [
    { id: "g1", name: "1학년" },
    { id: "g3", name: "3학년" },
    { id: "t", name: "선생님" },
    { id: "v", name: "손님" }
  ];
  var KEY = "boardgame.v1";

  var $ = function (id) { return document.getElementById(id); };
  var get = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  var put = function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} };
  var nameOf = function (list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return "";
  };

  // S.results: [{ g: 종목, who: 도전자 구분, win: 도전자가 이겼는지, at }]  ·  S.live: { 종목: { who, at } }
  var S = load();
  var sound = get("boardgame.snd") !== "0";
  var sheetGame = "", splashTimer = 0, toastTimer = 0, last = { home: -1, away: -1 };

  function load() {
    var s = null;
    try { s = JSON.parse(get(KEY) || "null"); } catch (e) {}
    if (!s || !Array.isArray(s.results) || typeof s.live !== "object" || !s.live) return { results: [], live: {} };
    s.results = s.results.filter(function (r) { return r && nameOf(GAMES, r.g) && nameOf(GROUPS, r.who); });
    Object.keys(s.live).forEach(function (g) {
      if (!nameOf(GAMES, g) || !s.live[g] || !nameOf(GROUPS, s.live[g].who)) delete s.live[g];
    });
    return s;
  }
  function save() { put(KEY, JSON.stringify(S)); }

  /* ---------- 소리 (칠판을 누른 뒤부터 남) ---------- */
  var ac = null;
  function unlock() {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === "suspended") ac.resume();
    } catch (e) { ac = null; }
  }
  function tone(freq, at, len) {
    if (!sound || !ac || ac.state !== "running") return;
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
    o.type = "triangle";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g);
    g.connect(ac.destination);
    o.start(t);
    o.stop(t + len + 0.05);
  }
  function play(kind) {
    if (kind === "start") { tone(660, 0, 0.14); tone(880, 0.1, 0.2); }
    if (kind === "away") { tone(523.25, 0, 0.16); tone(659.25, 0.13, 0.16); tone(783.99, 0.26, 0.16); tone(1046.5, 0.39, 0.5); }
    if (kind === "home") { tone(392, 0, 0.18); tone(587.33, 0.15, 0.45); }
  }
  addEventListener("pointerdown", unlock, { passive: true });

  /* ---------- 화면 ---------- */
  function fmt(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }
  function count(test) {
    var n = 0;
    for (var i = 0; i < S.results.length; i++) if (test(S.results[i])) n++;
    return n;
  }
  function bump(el) {
    el.classList.remove("bump");
    void el.offsetWidth;
    el.classList.add("bump");
  }
  function render() {
    var away = count(function (r) { return r.win; }), home = S.results.length - away;
    $("home").textContent = home;
    $("away").textContent = away;
    if (last.home >= 0 && home > last.home) bump($("home"));
    if (last.away >= 0 && away > last.away) bump($("away"));
    last = { home: home, away: away };
    $("played").textContent = S.results.length ? "지금까지 " + S.results.length + "판" : "첫 도전자를 기다려요";

    var ul = $("groups");
    ul.textContent = "";
    GROUPS.forEach(function (gr) {
      var li = document.createElement("li"), b = document.createElement("b");
      b.textContent = count(function (r) { return r.win && r.who === gr.id; }) + "승";
      li.append(gr.name + " ", b);
      ul.append(li);
    });

    document.querySelectorAll(".game").forEach(function (card) {
      var g = card.dataset.g;
      var a = count(function (r) { return r.g === g && r.win; });
      var h = count(function (r) { return r.g === g && !r.win; });
      var rec = card.querySelector(".grec");
      rec.textContent = "";
      var sep = document.createElement("i");
      sep.textContent = ":";
      rec.append(String(h), sep, String(a));
      rec.setAttribute("aria-label", "2학년 " + h + "승, 도전자 " + a + "승");
      card.classList.toggle("live", !!S.live[g]);
    });
    tick();

    var feed = $("feed");
    feed.textContent = "";
    if (S.results.length) {
      var lab = document.createElement("span");
      lab.className = "lab";
      lab.textContent = "최근 결과";
      feed.append(lab);
      S.results.slice(-5).reverse().forEach(function (r) {
        var sp = document.createElement("span");
        sp.className = "r" + (r.win ? " won" : "");
        sp.textContent = nameOf(GAMES, r.g) + ", " + (r.win ? nameOf(GROUPS, r.who) + " 승" : "2학년 승");
        feed.append(sp);
      });
    }
    $("undo").disabled = !S.results.length;
    $("snd").textContent = sound ? "소리 켜짐" : "소리 꺼짐";
  }
  // 대결 중인 칸의 시간 표시
  function tick() {
    var now = Date.now();
    document.querySelectorAll(".game").forEach(function (card) {
      var m = S.live[card.dataset.g];
      card.querySelector(".gstate").textContent = m ? nameOf(GROUPS, m.who) + " 도전 중 " + fmt(now - m.at) : "도전자 구함";
    });
  }
  function toast(text) {
    var t = $("toast");
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2400);
  }
  function splash(r) {
    var el = $("splash");
    el.className = "splash" + (r.win ? " won" : "");
    $("splashBig").textContent = r.win ? "도전자 승!" : "2학년 승!";
    $("splashSub").textContent = nameOf(GAMES, r.g) + "에서 " + nameOf(GROUPS, r.who) + (r.win ? "이 이겼어요" : "을 막았어요");
    el.hidden = false;
    play(r.win ? "away" : "home");
    clearTimeout(splashTimer);
    splashTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }

  /* ---------- 고르기 창 ---------- */
  function choice(text, cls, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "c" + (cls ? " " + cls : "");
    b.textContent = text;
    b.addEventListener("click", fn);
    return b;
  }
  function openSheet(g) {
    var box = $("choices"), m = S.live[g];
    sheetGame = g;
    box.textContent = "";
    if (m) {
      $("sheetTitle").textContent = nameOf(GAMES, g) + ", 누가 이겼나요?";
      $("sheetSub").textContent = nameOf(GROUPS, m.who) + " 도전 중";
      box.append(
        choice("2학년 승", "home", function () { finish(g, false); }),
        choice("도전자 승", "away", function () { finish(g, true); }),
        choice("대결 취소", "wide", function () { cancel(g); })
      );
    } else {
      $("sheetTitle").textContent = nameOf(GAMES, g) + ", 누가 도전하나요?";
      $("sheetSub").textContent = "고르면 대결이 시작돼요";
      GROUPS.forEach(function (gr) {
        box.append(choice(gr.name, "", function () { start(g, gr.id); }));
      });
    }
    $("dim").hidden = false;
  }
  function closeSheet() {
    $("dim").hidden = true;
    sheetGame = "";
  }

  /* ---------- 동작 ---------- */
  function start(g, who) {
    S.live[g] = { who: who, at: Date.now() };
    save();
    closeSheet();
    render();
    play("start");
  }
  function finish(g, win) {
    var m = S.live[g];
    if (!m) return closeSheet();
    var r = { g: g, who: m.who, win: !!win, at: Date.now() };
    S.results.push(r);
    if (S.results.length > 999) S.results.shift();
    delete S.live[g];
    save();
    closeSheet();
    render();
    splash(r);
  }
  function cancel(g) {
    delete S.live[g];
    save();
    closeSheet();
    render();
    toast("대결을 취소했어요");
  }
  // 실수로 누르지 않게 두 번 눌러야 동작
  function twice(btn, label, fn) {
    var armed = 0, timer = 0;
    var reset = function () { armed = 0; btn.textContent = label; btn.classList.remove("warn"); };
    btn.addEventListener("click", function () {
      clearTimeout(timer);
      if (armed && Date.now() < armed) { reset(); fn(); return; }
      armed = Date.now() + 3000;
      btn.textContent = "한 번 더 누르면 " + label;
      btn.classList.add("warn");
      timer = setTimeout(reset, 3000);
    });
  }

  document.querySelectorAll(".game").forEach(function (card) {
    card.addEventListener("click", function () { openSheet(card.dataset.g); });
  });
  $("close").addEventListener("click", closeSheet);
  $("dim").addEventListener("click", function (e) { if (e.target === $("dim")) closeSheet(); });
  $("splash").addEventListener("click", function () { $("splash").hidden = true; });
  addEventListener("keydown", function (e) { if (e.key === "Escape") { closeSheet(); $("splash").hidden = true; } });
  twice($("undo"), "방금 결과 취소", function () {
    if (!S.results.length) return;
    S.results.pop();
    save();
    render();
    toast("방금 결과를 취소했어요");
  });
  twice($("reset"), "기록 지우기", function () {
    S = { results: [], live: {} };
    save();
    render();
    toast("기록을 모두 지웠어요");
  });
  $("snd").addEventListener("click", function () {
    sound = !sound;
    put("boardgame.snd", sound ? "1" : "0");
    render();
    if (sound) { unlock(); setTimeout(function () { play("start"); }, 60); }
  });
  $("full").addEventListener("click", function () {
    var el = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
    else if (el.requestFullscreen) el.requestFullscreen().catch(function () {});
  });

  render();
  setInterval(tick, 500);
})();
