(function () {
  "use strict";

  var cfg = window.APP_CONFIG || {};
  var survey = window.SURVEY || { categories: [] };
  var CATS = survey.categories;
  var TOTAL_DISHES = CATS.reduce(function (n, c) { return n + c.dishes.length; }, 0);
  var STORAGE_KEY = "frozen-dish-survey-v1";

  var app = document.getElementById("app");
  var submitting = false;
  var notice = "";
  var status = null; // { count, max } 來自 survey_status()

  var state = loadState();

  function newSessionId() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  function loadState() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (raw && raw.sessionId && raw.ratings && typeof raw.ratings === "object") {
        return {
          sessionId: raw.sessionId,
          name: typeof raw.name === "string" ? raw.name : "",
          ratings: raw.ratings,
          stage: Number.isInteger(raw.stage) ? raw.stage : -1,
          done: !!raw.done
        };
      }
    } catch (e) { /* 忽略毀損的暫存資料 */ }
    return { sessionId: newSessionId(), name: "", ratings: {}, stage: -1, done: false };
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) { /* 無痕模式可能無法寫入 */ }
  }

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function countRated(cat) {
    return cat.dishes.filter(function (d) { return state.ratings[d.id]; }).length;
  }

  function allRated(cat) {
    return countRated(cat) === cat.dishes.length;
  }

  function totalRated() {
    return CATS.reduce(function (n, c) { return n + countRated(c); }, 0);
  }

  function allDone() {
    return CATS.every(allRated);
  }

  function missingConfig() {
    return !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY;
  }

  function isFull() {
    return !!(status && status.max && status.count >= status.max);
  }

  function render() {
    if (state.done) return renderDone(false);
    if (isFull()) return renderFull();
    if (!state.name || state.stage < 0 || state.stage >= CATS.length) return renderIntro();
    renderStage();
  }

  function quotaText() {
    if (!status) return "";
    var left = Math.max(0, status.max - status.count);
    return "已收 " + status.count + " / " + status.max + " 份，還有 " + left + " 個名額。";
  }

  function catList() {
    return '<ul class="cat-list">' +
      CATS.map(function (c, i) {
        return '<li><span class="num">' + (i + 1) + '</span><span>' + esc(c.name) +
          '</span><span class="muted">' + c.dishes.length + ' 道 · 選 ' + (c.pick || 1) + '</span></li>';
      }).join("") +
    '</ul>';
  }

  function renderIntro() {
    app.innerHTML =
      '<div class="shell">' +
        '<header class="topbar"><span class="brand">年菜喜好調查</span>' +
          '<span class="step">共 ' + CATS.length + ' 個階段</span></header>' +
        '<main class="intro">' +
          '<p class="eyebrow">1～5 顆星</p>' +
          '<h1>' + esc(survey.title) + '</h1>' +
          '<p class="lede">' + esc(survey.subtitle) + '</p>' +
          catList() +
          '<label class="name-label" for="name">你的名稱</label>' +
          '<input class="name-input" id="name" type="text" maxlength="40" autocomplete="nickname" placeholder="例如：王小明" value="' + esc(state.name) + '">' +
          '<p class="hint">名稱會顯示在結果頁的「誰選了什麼」，方便大家對照是誰投的。</p>' +
          '<button class="btn primary" id="start">開始評分</button>' +
          (missingConfig()
            ? '<p class="hint warn">展示模式：尚未在 config.js 填入 Supabase 網址與 key，最後無法送出。</p>'
            : '<p class="hint">' +
                (quotaText() || "評分會先存在這台裝置，送出後才寫入資料庫。") +
                '<br>同一個瀏覽器只能送出一份。' +
              '</p>') +
          (notice ? '<p class="notice" role="alert">' + esc(notice) + '</p>' : "") +
        '</main>' +
      '</div>';
  }

  function starButtons(dish) {
    var value = state.ratings[dish.id] || 0;
    var html = "";
    for (var i = 1; i <= 5; i++) {
      html += '<button type="button" class="star' + (i <= value ? " on" : "") + '"' +
        ' data-dish="' + esc(dish.id) + '" data-star="' + i + '"' +
        ' aria-label="' + i + ' 顆星" aria-pressed="' + (value === i) + '">★</button>';
    }
    return '<div class="stars" role="group" aria-label="' + esc(dish.name) + ' 評分">' + html + '</div>';
  }

  function dishCard(dish) {
    var value = state.ratings[dish.id] || 0;
    return '<article class="dish">' +
      '<img src="' + esc(dish.img) + '" alt="' + esc(dish.name) + '" loading="lazy" width="900" height="675">' +
      '<h2>' + esc(dish.name) + '</h2>' +
      starButtons(dish) +
      '<p class="score">' + (value ? value + " 顆星" : "尚未評分") + '</p>' +
    '</article>';
  }

  function renderStage() {
    var cat = CATS[state.stage];
    var isLast = state.stage === CATS.length - 1;
    var done = totalRated();
    var pct = Math.round((done / TOTAL_DISHES) * 100);

    app.innerHTML =
      '<div class="shell">' +
        '<header class="topbar"><span class="brand">年菜喜好調查</span>' +
          '<span class="step">第 ' + (state.stage + 1) + ' / ' + CATS.length + ' 階段</span></header>' +
        '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + TOTAL_DISHES +
          '" aria-valuenow="' + done + '"><i style="width:' + pct + '%"></i></div>' +
        '<main class="stage">' +
          '<p class="eyebrow">' + esc(cat.name) + '</p>' +
          '<h1>' + esc(cat.name) + '</h1>' +
          '<p class="lede">' + esc(cat.note || "") + '</p>' +
          '<p class="pick-badge">此階段最後從 ' + cat.dishes.length + ' 道中選 <b>' + (cat.pick || 1) + '</b> 道</p>' +
          '<div class="grid">' + cat.dishes.map(dishCard).join("") + '</div>' +
        '</main>' +
        '<input class="hp" type="text" id="website" tabindex="-1" autocomplete="off" aria-hidden="true">' +
        '<footer class="navbar">' +
          '<button class="btn ghost" id="back">' + (state.stage === 0 ? "回說明" : "上一階段") + '</button>' +
          '<span class="counter" id="counter">' + countRated(cat) + ' / ' + cat.dishes.length + ' 已評分</span>' +
          '<button class="btn primary" id="next"' + (allRated(cat) ? "" : " disabled") + '>' +
            (isLast ? "送出問卷" : "下一階段") + '</button>' +
        '</footer>' +
        (notice ? '<p class="notice" role="alert">' + esc(notice) + '</p>' : "") +
      '</div>';
  }

  function renderDone(duplicate) {
    app.innerHTML =
      '<div class="shell">' +
        '<main class="done">' +
          '<div class="check">✓</div>' +
          '<h1>' + (duplicate ? "這個瀏覽器已經送出過了" : "已收到你的評分") + '</h1>' +
          '<p class="lede">' + (duplicate
            ? "一份問卷只收一次，所以不需要再填。"
            : "謝謝你，結果會彙整在另一個頁面。") + '</p>' +
          (cfg.RESULTS_URL
            ? '<a class="btn primary" href="' + esc(cfg.RESULTS_URL) + '">查看目前結果</a>'
            : "") +
        '</main>' +
      '</div>';
  }

  function renderFull() {
    app.innerHTML =
      '<div class="shell">' +
        '<main class="done">' +
          '<div class="check">✓</div>' +
          '<h1>問卷已額滿</h1>' +
          '<p class="lede">' + (status
            ? "已經收到 " + status.count + " / " + status.max + " 份回覆，謝謝大家。"
            : "名額已滿，謝謝大家。") + '</p>' +
          (cfg.RESULTS_URL
            ? '<a class="btn primary" href="' + esc(cfg.RESULTS_URL) + '">查看結果</a>'
            : "") +
        '</main>' +
      '</div>';
  }

  function refreshNav() {
    var cat = CATS[state.stage];
    var counter = document.getElementById("counter");
    var next = document.getElementById("next");
    var bar = document.querySelector(".progress i");
    var wrap = document.querySelector(".progress");
    var done = totalRated();

    if (counter) counter.textContent = countRated(cat) + " / " + cat.dishes.length + " 已評分";
    if (next) next.disabled = !allRated(cat);
    if (bar) bar.style.width = Math.round((done / TOTAL_DISHES) * 100) + "%";
    if (wrap) wrap.setAttribute("aria-valuenow", String(done));
  }

  function nextStage() {
    var cat = CATS[state.stage];
    if (!allRated(cat)) {
      notice = "請先為這一階段的每道菜評分。";
      render();
      return;
    }
    notice = "";
    if (state.stage === CATS.length - 1) return submit();
    state.stage += 1;
    save();
    render();
    window.scrollTo(0, 0);
  }

  function applyStatus(data) {
    if (data && typeof data.count === "number" && typeof data.max === "number") {
      status = { count: data.count, max: data.max };
    }
  }

  function submit() {
    if (submitting) return;
    if (!allDone()) {
      notice = "還有菜色尚未評分。";
      render();
      return;
    }
    if (missingConfig()) {
      notice = "尚未設定 Supabase：請在 config.js 填入 SUPABASE_URL 與 key。";
      render();
      return;
    }

    var honey = document.getElementById("website");
    if (honey && honey.value) {
      state.done = true;
      save();
      render();
      return;
    }

    submitting = true;
    notice = "";
    var button = document.getElementById("next");
    if (button) {
      button.disabled = true;
      button.textContent = "送出中…";
    }

    fetch(cfg.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/rpc/submit_survey", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY
      },
      body: JSON.stringify({
        payload: { session_id: state.sessionId, name: state.name, ratings: state.ratings }
      })
    }).then(function (res) {
      return res.text().then(function (text) {
        if (!res.ok) throw new Error(text || ("HTTP " + res.status));
        // 舊版 submit_survey() 回傳 void，所以是 204 空內容：視為成功，但沒有名額資訊。
        if (!text) return null;
        try {
          return JSON.parse(text);
        } catch (e) {
          return null;
        }
      });
    }).then(function (data) {
      applyStatus(data);
      if (data && data.status === "full") {
        renderFull();
        return;
      }
      if (data && data.status === "duplicate") {
        state.done = true;
        save();
        renderDone(true);
        return;
      }
      state.done = true;
      save();
      renderDone(false);
      window.scrollTo(0, 0);
    }).catch(function (err) {
      notice = "送出失敗：" + (err && err.message ? err.message : "請稍後再試");
      render();
    }).then(function () {
      submitting = false;
    });
  }

  function loadStatus() {
    if (missingConfig()) return;
    fetch(cfg.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/rpc/survey_status", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY
      },
      body: "{}"
    }).then(function (res) {
      return res.ok ? res.json() : null;
    }).then(function (data) {
      applyStatus(data);
      render();
    }).catch(function () { /* 讀不到名額就照常讓人填，送出時由資料庫把關 */ });
  }

  app.addEventListener("click", function (event) {
    var star = event.target.closest(".star");
    if (star) {
      var dishId = star.getAttribute("data-dish");
      var value = Number(star.getAttribute("data-star"));
      state.ratings[dishId] = value;
      save();

      var group = star.parentElement;
      var buttons = group.querySelectorAll(".star");
      for (var i = 0; i < buttons.length; i++) {
        var n = Number(buttons[i].getAttribute("data-star"));
        buttons[i].classList.toggle("on", n <= value);
        buttons[i].setAttribute("aria-pressed", String(n === value));
      }
      var card = star.closest(".dish");
      var score = card.querySelector(".score");
      if (score) score.textContent = value + " 顆星";
      refreshNav();
      return;
    }

    var id = event.target.id;

    if (id === "start") {
      var nameInput = document.getElementById("name");
      var name = nameInput ? nameInput.value.trim().replace(/\s+/g, " ") : state.name;
      if (!name) {
        notice = "請先輸入你的名稱，結果頁才知道這份是誰選的。";
        render();
        return;
      }
      state.name = name.slice(0, 40);
      state.stage = Math.max(0, state.stage);
      notice = "";
      save();
      render();
      window.scrollTo(0, 0);
    } else if (id === "back") {
      state.stage = Math.max(-1, state.stage - 1);
      notice = "";
      save();
      render();
      window.scrollTo(0, 0);
    } else if (id === "next") {
      nextStage();
    }
  });

  render();
  loadStatus();
})();
