import {request} from "./transport.js";
import { RSABSSA } from "@cloudflare/blindrsa-ts";

const suite = RSABSSA.SHA384.PSS.Randomized();
const app = document.querySelector("#app");
const announce = (text) => { document.querySelector("[role=status]").textContent = text; };
const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const decode = (value) => Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sessionKey = "sbs-student-2026-session";
const draftKey = "sbs-student-2026-notes";
function readStorage(name, field) {
  try { return JSON.parse(window[name].getItem(field) || "null"); }
  catch { return null; }
}
const freshState = () => ({ choices: [], note: "", done: {} });
const scores = readStorage("localStorage", draftKey) ?? { scores: {}, notes: {} };
let state = readStorage("sessionStorage", sessionKey) ?? freshState();
const save = () => {
  try {
    sessionStorage.setItem(sessionKey, JSON.stringify(state));
    return true;
  } catch { return false; }
};
const keyFromHash = () => new URLSearchParams(location.hash.slice(1)).get("key");
const incoming = keyFromHash();
if (incoming) {
  if (state.key && state.key !== incoming) state = freshState();
  state.key = incoming;
  if (save()) history.replaceState(null, "", location.pathname + location.search);
}
const saveNotes = () => {
  try { localStorage.setItem(draftKey, JSON.stringify(scores)); }
  catch { announce("這個瀏覽器無法保留筆記，請保留本分頁。"); }
};
let channel;
async function issueLink(publicKey, auth, changed, label) {
  if (state.signature) return;
  if (!state.pending) {
    const token = suite.prepare(crypto.getRandomValues(new Uint8Array(32)));
    const { blindedMsg, inv } = await suite.blind(publicKey, token);
    state.pending = { token: encode(token), blind: encode(blindedMsg), inv: encode(inv) };
    save();
  }
  const pending = state.pending;
  const channelId = crypto.randomUUID().replaceAll("-", "");
  channel = new BroadcastChannel("sbs-auth-" + channelId);
  auth.href = "./serial.html#" + new URLSearchParams({ channel: channelId, blind: pending.blind, key: state.key });
  auth.hidden = false;
  auth.onclick = () => announce("請在新分頁完成驗證，再回到這裡。");
  channel.onmessage = async ({ data }) => {
    try {
      const signature = await suite.finalize(publicKey, decode(pending.token), decode(data), decode(pending.inv));
      state.signature = encode(signature);
      state.token = pending.token;
      delete state.pending;
      save();
      channel.close();
      auth.hidden = true;
      label.textContent = "已取得匿名投票資格。";
      changed();
      announce("驗證完成。選好三組後就可以送出。");
    } catch {
      announce("資格驗證無法完成，請重新開啟驗證頁。");
    }
  };
}

async function start() {
  if (!state.key) return;
  const config = await request(state.key, "bootstrap");
  channel?.close();
  const canVote=config.settings.vote==="open"&&!state.done.vote;
  const canPeer=config.settings.peer==="open"&&!state.done.peer;
  const phase=(kind)=>state.done[kind]?"已送出":({off:"尚未開放",open:"開放中",closed:"已截止"})[config.settings[kind]];
  const publicKey = await crypto.subtle.importKey("jwk", config.publicKey, { name: "RSA-PSS", hash: "SHA-384" }, true, ["verify"]);
  const groups = [...config.groups].sort((a, b) => a.order - b.order);
  app.innerHTML = `
    <section>
      <h2>逐組記分 <small>選填</small></h2>
      <p>每聽完一組，可記下 1–5 分的整體印象。也可在下方記筆記，供最後選三組時參考。</p>
      <p>分數和筆記存在同一台裝置的這個瀏覽器，關閉後再開仍可查看。兩者都不會上傳。共用裝置請在離開前清除。</p>
      <div class="row"><span id="progress"></span> <button id="clear-notes" type="button">清除本機分數與筆記</button></div>
      <div id="scores">${groups.map((g) => `
        <fieldset><legend>第 ${g.order} 組 · ${esc(g.title)}</legend>
          <div class="score-options" role="group" aria-label="第 ${g.order} 組印象分數">
            ${[1, 2, 3, 4, 5].map((n) => `<button class="score" type="button" data-id="${esc(g.id)}" data-score="${n}" aria-pressed="false">${n}</button>`).join("")}
          </div><small>再按一次已選分數可清除。</small>
          <label>第 ${g.order} 組筆記<textarea class="group-note" data-id="${esc(g.id)}" rows="2" maxlength="500"></textarea></label>
        </fieldset>`).join("")}
      </div>
      <button id="go-to-ballot" type="button">到投票區</button>
    </section>
    <section id="ballot">
      <h2>匿名投票 · ${phase("vote")}</h2><button type="button" id="refresh-status">更新開放狀態</button>
      <p>請選出三個不同組別，可以投自己的組別</p>
      <p id="count" aria-live="polite"></p>
      <div id="choices"></div>
    </section>
    <section>
      <h2><label for="note">匿名短答 · ${phase("peer")} <small>選填</small></label></h2>
      <p>分組合作中有什麼想讓老師和助教知道的事？可以寫下具體情況。此題完全匿名，請放心作答。</p>
      <textarea id="note" maxlength="1000" rows="5" placeholder="可留白，無須署名。" ${canPeer ? "" : "disabled"}></textarea>
      <small id="note-length"></small>
    </section>
    <section>
      <h2>驗證並送出</h2>
      <p>序號只用來確認投票資格，你的選票不會記錄序號。</p>
      <p id="login-label">${canVote || canPeer ? "請輸入老師或助教發放的一次性序號。" : "目前無法送出。"} </p>
      <div class="row">
        <a id="verify" class="action" target="_blank" rel="noopener noreferrer" hidden>輸入一次性序號</a>
        <button id="submit" class="primary" type="button" aria-describedby="vote-receipt-hint" disabled>確認送出一份</button>
        <p id="vote-receipt-hint">看到「已收到匿名選票」才算完成。如果沒收到確認，請留在原分頁，用原選項重試。</p>
      </div>
    </section>`;
  const button = document.querySelector("#submit");
  const note = document.querySelector("#note");
  const label = document.querySelector("#login-label");
  const auth = document.querySelector("#verify");
  const choices = document.querySelector("#choices");
  function updateScores() {
    document.querySelector("#progress").textContent = "已記分 " + Object.keys(scores.scores).length + " / " + groups.length + " 組";
    for (const score of document.querySelectorAll(".score")) {
      score.setAttribute("aria-pressed", String(scores.scores[score.dataset.id] === Number(score.dataset.score)));
    }
  }
  function updateChoices() {
    document.querySelector("#count").textContent = "已選 " + state.choices.length + " / 3 組";
    for (const input of choices.querySelectorAll("input")) {
      input.checked = state.choices.includes(input.value);
      input.disabled = !canVote || (!input.checked && state.choices.length === 3);
    }
    button.disabled = !state.signature || !((canVote && state.choices.length === 3) || (canPeer && state.note.trim()));
  }
  function renderChoices() {
    const ranked = [...groups].sort((a, b) => (scores.scores[b.id] ?? 0) - (scores.scores[a.id] ?? 0) || a.order - b.order);
    choices.innerHTML = ranked.map((g) => `<label class="card"><input type="checkbox" value="${esc(g.id)}"><span>第 ${g.order} 組 · ${esc(g.title)} <small>${scores.scores[g.id] ? "筆記 " + scores.scores[g.id] + "/5" : ""}</small></span></label>`).join("");
    updateChoices();
  }
  for (const score of document.querySelectorAll(".score")) {
    score.onclick = () => {
      const { id, score: value } = score.dataset;
      if (scores.scores[id] === Number(value)) delete scores.scores[id];
      else scores.scores[id] = Number(value);
      saveNotes();
      updateScores();
      renderChoices();
    };
  }
  choices.onchange = ({ target }) => {
    state.choices = [...choices.querySelectorAll(":checked")].map((input) => input.value);
    save();
    updateChoices();
    target.focus();
  };
  document.querySelector("#go-to-ballot").onclick = () => {
    document.querySelector("#ballot").scrollIntoView();
    document.querySelector("#refresh-status").focus({ preventScroll: true });
  };
  document.querySelector("#refresh-status").onclick=refresh;
  const groupNotes=[...document.querySelectorAll(".group-note")];
  for(const input of groupNotes){
    input.value=scores.notes[input.dataset.id]??"";
    input.oninput=()=>{
      scores.notes[input.dataset.id]=input.value;
      saveNotes();
    };
  }
  document.querySelector("#clear-notes").onclick=()=>{
    if(!confirm("確定清除本瀏覽器的分數和逐組筆記？"))return;
    scores.scores={};scores.notes={};
    groupNotes.forEach((input)=>{input.value="";});
    saveNotes();updateScores();renderChoices();
  };
  note.value = state.note;
  note.oninput = () => {
    state.note = note.value;
    document.querySelector("#note-length").textContent = note.value.length + " / 1000";
    save();
    updateChoices();
  };
  note.oninput();
  updateScores();
  renderChoices();
  if (state.signature) label.textContent = "已取得匿名投票資格。";
  if(canVote || canPeer) await issueLink(publicKey, auth, updateChoices, label);

  button.onclick = async () => {
    const vote=canVote&&state.choices.length===3?state.choices:null;
    const feedback=canPeer&&state.note.trim()?state.note.trim():null;
    if (!vote&&!feedback)return;
    const selected = vote?groups.filter((g) => vote.includes(g.id)).map((g) => "第 " + g.order + " 組 · " + g.title):[];
    if(feedback)selected.push("送出匿名短答");
    if (!confirm(selected.join("\n") + "\n確定送出？送出後無法修改。")) return;
    app.inert = true;
    try {
      const data = await request(state.key,"submit",{token:state.token,signature:state.signature,choices:vote,note:feedback});
      if (!data.accepted) throw Error("SERVER");
      if(data.vote)state.done.vote=true;
      if(data.peer){state.done.peer=true;state.note="";}
      save();
      await start();
      announce("已收到"+[data.vote?"匿名選票":"",data.peer?"匿名短答":""].filter(Boolean).join("與")+"。");
    } catch (error) {
      const messages={CLOSED:"收件已關閉，請更新開放狀態。",SUBMITTED:"此序號已送出過，無法改交其他內容。"};
      announce(messages[error.message]??"未收到送件確認，請保留此頁並用原內容重試。");
    } finally {
      app.inert = false;
    }
  };
}
function refresh() {
  if (!state.key) {
    app.innerHTML = "<section>請使用課程公告的學生端連結開啟本頁。</section>";
    return;
  }
  start().catch((error) => {
    if (error.message === "DENIED") {
      state = freshState();
      save();
      app.innerHTML = "<section>這個連結已失效，請向授課團隊確認最新連結。</section>";
    } else if (app.querySelector("#refresh-status")) {
      announce("無法更新開放狀態，請稍後再試。");
    } else {
      app.innerHTML = "<section>暫時無法載入，請稍後重新整理。</section>";
    }
  });
}
window.addEventListener("hashchange", () => { if (keyFromHash()) location.reload(); });
refresh();
