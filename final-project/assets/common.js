"use strict";
const endpoint = "https://script.google.com/macros/s/AKfycbyeKT-eUMeKTG1CF_cG_DkByz6NzYxUOCAv0iugCvQzNyNbve4u3Vjpi7MfMuviML_w/exec",
  demo = location.hostname === "127.0.0.1",
  staff = document.body.className === "grading";
const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)],
  main = $("main"),
  statusBox = $("aside");
const accessSession = staff ? "sbs-staff-2026-access" : "sbs-preview-2026-access";
const incomingKey = new URLSearchParams(location.hash.slice(1)).get("key");
let key = incomingKey;
try {
  if (incomingKey) {
    sessionStorage.setItem(accessSession, incomingKey);
    history.replaceState(null, "", location.pathname + location.search);
  } else {
    key = sessionStorage.getItem(accessSession);
  }
} catch {
  // Keep the original link intact when the browser blocks session storage.
}
if (demo)
  $("header div").textContent = "本機演練　 /　 虛構名單 · 請勿輸入真實資料";
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const join = (a, f) => a.map(f).join(""),
  option = (id, label, v) =>
    `<option value="${esc(id)}" ${id === v ? "selected" : ""}>${esc(label)}</option>`;
const selected = () => all("input[name=pick]:checked").map((el) => el.value);
const labels = { vote: "組間投票", peer: "組內回饋（選填）" },
  phases = { off: "尚未開放", open: "可填寫", closed: "已截止" };
const errors = {
  FULL: "此項收件數已達上限，請聯絡授課團隊。",
  BUSY: "多人同時提交，請稍候再試。",
  SERVER: "服務異常，尚未確認收件。請保留畫面並通知授課團隊。",
  DENIED: "連結無效或已撤銷。請使用最新連結。",
  INVALID: "資料不完整或超出範圍，請檢查後重試。",
  CLOSED: "目前未開放，請更新狀態。",
  DUPLICATE: "原內容已收件，無法變更。",
  STALE: "另一位評分者已儲存異動。請先複製未存內容，再更新資料。",
  LOCKED: "目前的票數或自投規則已鎖定，請更新資料後再試。",
  AWARDS: "請截止投票並依排名選足前三組。",
};
let s,
  group,
  actor = "",
  tab = 0,
  dirty = false;
const guard = () => !dirty || confirm("尚有未儲存內容，確定捨棄？");
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
};
main.oninput = (e) => {
  if (e.target.closest("form")) dirty = true;
};
async function api(action, fields, render, msg = "") {
  if (main.inert) return;
  main.inert = true;
  statusBox.textContent = "連線中…";
  try {
    const res = await fetch(demo ? "/api" : endpoint, {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({
        key,
        action: (staff ? "staff." : "student.") + action,
        ...fields,
      }),
      signal: AbortSignal.timeout(45000),
    });
    const r = await res.json();
    if (
      !res.ok ||
      r.ok !== true ||
      !r.data ||
      (["peer", "vote"].includes(action) && !r.data.receipt)
    ) {
      if (action === "bootstrap" && r.error === "DENIED") {
        key = null;
        try { sessionStorage.removeItem(accessSession); } catch {}
        main.innerHTML = "<section>這個連結已失效，請向授課團隊確認最新連結。</section>";
        statusBox.textContent = "";
        return;
      }
      if (action === "bootstrap" && !s) {
        main.innerHTML = "<section>暫時無法載入，請稍後重新整理。</section>";
      }
      statusBox.textContent = errors[r.error] || "未確認收件，請稍後重試。";
      return;
    }
    statusBox.textContent = msg;
    render(r.data);
    dirty = false;
  } catch {
    statusBox.textContent = "無法確認結果。請保留此頁，稍後以原內容重試。";
    if (action === "bootstrap" && !s) {
      main.innerHTML = "<section>暫時無法載入，請稍後重新整理。</section>";
      statusBox.textContent = "";
    }
  } finally {
    main.inert = false;
  }
}
function start() {
  api("bootstrap", {}, (data) => {
    s = data;
    if (staff) {
      group = group || s.groups[0].id;
      dashboard();
    } else student();
  });
}
if (
  key &&
  (demo ||
    /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint))
)
  queueMicrotask(start);
else if (key) statusBox.textContent = "尚未設定正式收件服務。";
else main.innerHTML = staff
  ? "<section>請使用授課團隊的教師端連結開啟本頁。</section>"
  : "<section>請使用課程公告的學生端連結開啟本頁。</section>";

// Separate retry nonces for voting and optional group feedback.
let voted = false,
  reviewed = false;
const attempts = new Map();
function student() {
  const locked = voted || reviewed;
  main.innerHTML = `<section><h2>選擇你的組別</h2><p>只需選組別，不必登入或填寫姓名、學號。請每人投票一次。</p>
  <label>報告組別<select id="group" ${locked ? "disabled" : ""}>${option("", "請依報告順序選擇")}${join(s.groups, (g) => option(g.id, g.order + " · " + g.title, group))}</select></label></section>
  <section id="tasks" ${group ? "" : "hidden"}></section><div id="form"></div>`;
  $("#group").onchange = (e) => {
    if (!guard()) {
      e.target.value = group || "";
      return;
    }
    group = e.target.value;
    dirty = false;

    student();
  };
  if (!group) return;
  const done = {
    vote: voted,
    peer: reviewed,
  };
  $("#tasks").innerHTML =
    "<h2>匿名填寫</h2>" +
    join(
      Object.keys(labels),
      (k) =>
        `<div class="line"><b>${labels[k]}</b><button id="${k}" ${done[k] || s.settings[k] !== "open" ? "disabled" : ""}>${done[k] ? "✓ 已提交" : phases[s.settings[k]]}</button></div>`,
    ) +
    '<p>系統不記錄填答者姓名。此頁只顯示本次進度，請勿重新整理或重複提交。</p><button id="refresh">更新開放狀態</button>';
  $("#refresh").onclick = () => guard() && start();
  $("#vote").onclick = () => {
    if (guard()) form("vote");
  };
  $("#peer").onclick = () => {
    if (guard()) form("peer");
  };
}
function form(k) {
  dirty = false;
  const vote = k === "vote",
    p = s.settings;
  $("#form").innerHTML = `<section><form><h2>${labels[k]}</h2>${
    vote
      ? `請選 ${p.count} 組，每組一票，不排名。<br><output></output>${join(s.groups, (g) => `<label class="card"><input type="checkbox" name="pick" value="${g.id}" ${g.id === group && !p.self ? "disabled" : ""}>${g.order} · ${esc(g.title)} ${g.id === group ? "（本組）" : ""}</label>`)}`
      : `<label for="feedback">這次分組合作，有什麼想讓老師和助教知道的事嗎？</label>
<p>可以分享大家如何分工、哪些協助讓你印象深刻，或遇到哪些困難。如果有工作沒有按約定完成，可以寫下原本的分工、實際情況和對小組的影響。需要時可直接提及相關組員。</p>
<textarea id="feedback" rows="7" maxlength="1000" placeholder="請自由描述，不需要署名。" aria-describedby="privacy"></textarea>
<div class="line"><small>沒有要補充的話，可以略過。</small><small id="count">0 / 1000</small></div>
<p id="privacy">內容僅供授課團隊參考。組別和描述的細節可能讓人推知身分，請避免填寫與分工無關的私事。</p>`
  }<button class="primary">確認內容並送出</button></form></section>`;
  const f = $("form");
  if (vote) {
    f.onchange = () => {
      const n = selected().length;
      $("output").textContent =
        `已選 ${n} 組　還需 ${Math.max(0, p.count - n)} 組`;
      f.querySelector("button").disabled = n !== p.count;
    };
    f.onchange();
  } else {
    const field = $("#feedback");
    field.oninput = () => {
      $("#count").textContent = field.value.length + " / 1000";
      f.querySelector("button").disabled = !field.value.trim();
    };
    field.oninput();
  }
  f.scrollIntoView();
  const slot = k;
  f.onsubmit = (e) => {
    e.preventDefault();
    const data = vote ? selected() : $("#feedback").value.trim();
    const summary = vote
      ? s.groups
          .filter((g) => data.includes(g.id))
          .map((g) => g.order + " · " + g.title)
          .join("\n")
      : data;
    if (!confirm(labels[k] + "\n" + summary + "\n送出後無法修改，確定送出？"))
      return;
    if (!attempts.has(slot))
      attempts.set(slot, crypto.randomUUID().replaceAll("-", ""));
    api(
      k,
      { group, data, nonce: attempts.get(slot) },
      () => {
        if (vote) voted = true;
        else reviewed = true;
        student();
        scrollTo(0, 0);
      },
      labels[k] + "已收件。",
    );
  };
}
const tracks = {
    A: [
      "研究問題與動機",
      "研究設計與方法",
      "定量分析與視覺化",
      "結果解釋與批判思考",
      "簡報與團隊合作",
    ],
    B: [
      "設計目標與動機",
      "模型設計與科學原理",
      "模型實作與功能展示",
      "機制解釋與批判思考",
      "簡報與團隊合作",
    ],
  },
  max = [20, 25, 25, 20, 10];
function save(action, data, member) {
  api(
    action,
    { data, actor, group, id: member, rev: s.rev },
    (x) => {
      s = x;
      dashboard();
    },
    "已儲存變更。",
  );
}
function dashboard() {
  main.innerHTML = `<section><div class="grid"><label>評分者<select id="actor">${option("", "請選擇評分者")}${join(Object.keys(s.grades), (x) => option(x, x, actor))}</select></label><p>兩人共用管理權限，請確認目前身分。<br>評分時只顯示自己的紀錄。</p></div><nav></nav></section><div id="work"></div>`;
  $("#actor").onchange = (e) => {
    if (!guard()) {
      e.target.value = actor;
      return;
    }
    actor = e.target.value;
    dirty = false;
    tab = 0;
    dashboard();
  };
  if (!actor) return;
  $("nav").innerHTML =
    join(
      ["逐組評分", "投票與獎項", "成績總表", "開放設定"],
      (x, i) => `<button class="${tab === i ? "on" : ""}">${x}</button>`,
    ) + "<button>↻ 更新資料</button>";
  all("nav button").forEach(
    (b, i) =>
      (b.onclick = () => {
        if (!guard()) return;
        if (i === 4) return start();
        tab = i;
        dirty = false;
        dashboard();
      }),
  );
  let g = s.groups.find((g) => g.id === group);
  if (tab === 0 || tab === 2) {
    $("#work").innerHTML =
      `<div class="row">${join(s.groups, (x) => `<button class="${x === g ? "on" : ""}">${x.order}${s.grades[actor][x.id]?.done ? " ✓" : s.grades[actor][x.id] ? " •" : ""}</button>`)}</div><section><b>第 ${g.order} 組　/　${g.id}</b><h2>${esc(g.title)}</h2>${g.members.map((m) => esc(m.name)).join("　")}${s.byGroup[group].conflict ? "<p><b>兩位評分者的 Track 不同，請確認。</b></p>" : ""}</section>`;
    all("#work button").forEach(
      (b, i) =>
        (b.onclick = () => {
          if (guard()) {
            group = s.groups[i].id;
            dirty = false;
            dashboard();
          }
        }),
    );
  }
  let panel = document.createElement("section");
  $("#work").append(panel);
  [grade, awards, overview, settings][tab](panel);
}
function grade(el) {
  let old = s.grades[actor][group] || {};
  el.innerHTML = `<form><div class="line"><b>${actor}　·　${old.done ? "已確認" : old.track ? "草稿" : "未評"}</b><output></output></div><label>主要評分途徑<select required id="track">${option("", "依主要專題目標選擇")}${option("A", "Track A　實證研究", old.track)}${option("B", "Track B　實體模型", old.track)}</select></label><p id="tip"></p><div id="scores"></div><label>評分備註<textarea maxlength="800">${esc(old.note)}</textarea></label><div class="row"><button>儲存草稿</button><button class="primary">確認評分</button></div></form>`;
  const f = $("form"),
    score = () =>
      all("#scores input").map((x) => (x.value === "" ? null : +x.value));
  function sum() {
    let vals = score();
    $("output").textContent =
      vals.length !== 5 || vals.includes(null)
        ? "未評完"
        : Math.round(vals.reduce((a, b) => a + b) * 100) / 100 + " / 100";
  }
  function track() {
    let t = $("#track").value;
    $("#tip").textContent =
      t === "A"
        ? "不以統計顯著性或技術複雜度評分。"
        : t === "B"
          ? "重視科學正確性、設計合理性與功能展示，不以價格或外觀評分。"
          : "";
    $("#scores").innerHTML = join(
      tracks[t] || [],
      (x, i) =>
        `<label class="line">${x} / ${max[i]} <input type="number" min="0" step="0.01" max="${max[i]}" value="${old.track === t ? (old.scores[i] ?? "") : ""}"></label>`,
    );
    sum();
  }
  $("#track").onchange = track;
  track();
  f.oninput = sum;
  f.onsubmit = (e) => {
    e.preventDefault();
    let done = e.submitter.matches(".primary");
    if (done && score().includes(null)) return alert("請完成所有分項。");
    if (
      (done || old.done) &&
      !confirm(done ? "確認本組評分？" : "改存草稿會取消原確認，確定？")
    )
      return;
    save("grade", {
      track: $("#track").value,
      scores: score(),
      note: $("textarea").value,
      done,
    });
  };
}
function awards(el) {
  const r = s.ranking;
  el.innerHTML = `<form><h2>有效投票 ${s.voters} 份　·　${phases[s.settings.vote]}</h2><p>${r[2].n === r[3].n ? "第三名同票，須人工決定。" : ""}截止後選定前三組，各加 5 分。重新開放會取消確認。</p>${join(r, (x) => `<label class="card"><input type="checkbox" name="pick" value="${x.id}" ${s.awards.includes(x.id) ? "checked" : ""}>#${x.rank} ${x.tie ? "同票" : ""}　${x.n} 票　${esc(s.groups.find((g) => g.id === x.id).title)}</label>`)}<button class="primary" ${s.settings.vote !== "closed" || !s.voters ? "disabled" : ""}>確認獲獎三組</button></form>`;
  $("form").onsubmit = (e) => {
    e.preventDefault();
    if (confirm("確認套用選定獎項？")) save("awards", selected());
  };
  const feedback = document.createElement("div");
  feedback.innerHTML = `<h2>全班匿名短答</h2>${s.settings.peer !== "closed"
    ? "<p>短答截止後顯示原文。</p>"
    : s.feedback.length
      ? join(s.feedback, (entry) => `<blockquote>${esc(entry.note)}</blockquote>`)
      : "<p>目前沒有匿名短答。</p>"}`;
  el.append(feedback);

}
function adjustments(el) {
  el.innerHTML =
    "<h2>本組個人成績調整</h2><p>請逐人儲存，無調整也請確認 0。</p>" +
    join(
      s.rows.filter((x) => x.group === group),
      (r) =>
        `<details><summary>${esc(r.name)}　·　${r.adj?.done ? "已確認" : "待確認"}</summary><form data-id="${r.id}"><label>調整分數 <input type="number" required step=".01" min="-100" max="100" value="${r.adj?.value ?? 0}"></label><label>理由（有調整必填）<textarea maxlength="500">${esc(r.adj?.note)}</textarea></label><button>存草稿</button> <button class="primary">確認調整</button></form></details>`,
    );
  all("form").forEach((f) => {
    f.oninput = () => {
      for (let other of all("form")) if (other !== f) other.inert = true;
    };
    f.onsubmit = (e) => {
      e.preventDefault();
      const done = e.submitter.matches(".primary");
      if (confirm(done ? "確認個人調整？" : "存為未確認草稿？"))
        save(
          "adjust",
          {
            value: +f.querySelector("input").value,
            note: f.querySelector("textarea").value,
            done,
          },
          f.dataset.id,
        );
    };
  });
}
function overview(el) {
  let rows = [
    [
      "順序",
      "組別",
      "姓名",
      "Chenhao",
      "Willy",
      "平均",
      "加分",
      "組分",

      "已確認調整",
      "個人成績",
      "狀態",
    ],
    ...s.rows.map((r) => {
      let g = s.byGroup[r.group];
      return [
        s.groups.find((x) => x.id === r.group).order,
        r.group,
        r.name,
        g.A,
        g.B,
        g.base,
        g.bonus,
        g.score,

        r.adj?.done ? r.adj.value : null,
        r.final,
        g.conflict ? "Track 不一致" : r.final === null ? "未定稿" : "已定稿",
      ];
    }),
  ];
  el.innerHTML = `<h2>個人成績　·　${s.rows.filter((x) => x.final !== null).length} / ${s.rows.length} 已定稿</h2><p>未確認的項目留空。匯出含未定稿列，僅供授課團隊使用。</p><button>下載 CSV</button><div class="scroll"><table>${join(rows, (row, i) => "<tr>" + join(row, (v) => (i ? "<td>" + esc(v) + "</td>" : "<th>" + esc(v) + "</th>")) + "</tr>")}</table></div>`;
  el.querySelector("button").onclick = () => {
    const csv = rows
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              (typeof v === "string" && /^\s*[=+@\-＝＋＠－]/u.test(v)
                ? "'"
                : "") +
              String(v ?? "").replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
    );
    a.download = "SBS-private-v" + s.rev + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
  const panel = document.createElement("div");
  el.prepend(panel);
  adjustments(panel);

}
function settings(el) {
  const p = s.settings;
  const policy = s.serialMode
    ? "<p>每人等權，每份選票須選三個不同組別，可以投自己的組別。</p>"
    : `<p>收票後票數與自投規則鎖定。</p>
       <label>每人恰投 <input id="vote-count" type="number" required min="1" max="8" value="${p.count}"> 組</label>
       <label class="card"><input type="checkbox" id="self" ${p.self ? "checked" : ""}>可投自己組</label>`;
  el.innerHTML = `<form>
    <h2>收件與計分政策</h2>
    <div class="grid">${join(Object.keys(labels), (k) => `<label>${labels[k]}<select id="${k}">${join(Object.keys(phases), (v) => option(v, phases[v], p[k]))}</select></label>`)}</div>
    ${policy}
    <p>重新開放或改回尚未開放會取消獎項。封頂及取整會重算個人成績。</p>
    <label class="card"><input type="checkbox" id="cap" ${p.cap ? "checked" : ""}>個人成績封頂 100</label>
    <label class="card"><input type="checkbox" id="round" ${p.round ? "checked" : ""}>個人成績四捨五入至整數</label>
    <button class="primary">套用設定</button>
  </form>`;
  $("form").onsubmit = (e) => {
    e.preventDefault();
    if (confirm("確認變更收件狀態及計分政策？"))
      save("settings", {
        vote: $("#vote").value,
        peer: $("#peer").value,
        count: s.serialMode ? p.count : $("#vote-count").valueAsNumber,
        self: s.serialMode ? p.self : $("#self").checked,
        cap: $("#cap").checked,
        round: $("#round").checked,
      });
  };
}
window.addEventListener("hashchange", () => {
  if (new URLSearchParams(location.hash.slice(1)).has("key")) location.reload();
});
