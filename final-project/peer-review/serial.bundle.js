(() => {
  // peer-review/transport.js
  var endpoint = "https://script.google.com/macros/s/AKfycbyeKT-eUMeKTG1CF_cG_DkByz6NzYxUOCAv0iugCvQzNyNbve4u3Vjpi7MfMuviML_w/exec";
  async function request(key2, operation, fields = {}) {
    const response = await fetch(endpoint, {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ key: key2, action: "student." + operation, ...fields }),
      signal: AbortSignal.timeout(45e3)
    });
    const reply = await response.json();
    if (!response.ok || !reply.ok) throw Error(reply.error ?? "SERVER");
    return reply.data;
  }

  // peer-review/serial.mjs
  var query = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, "", location.pathname);
  var key = query.get("key");
  var blind = query.get("blind");
  var channel = query.get("channel");
  var message = document.querySelector("#message");
  var container = document.querySelector("#sign-in");
  if (key && blind && /^[a-f0-9]{32}$/.test(channel ?? "")) {
    const broadcast = new BroadcastChannel("sbs-auth-" + channel);
    const form = document.createElement("form");
    form.innerHTML = '<label for="serial">一次性序號</label><input id="serial" name="serial" type="text" required maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" pattern="[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}"><button class="primary">領取資格</button>';
    form.onsubmit = async (event) => {
      event.preventDefault();
      container.inert = true;
      message.textContent = "驗證中…";
      try {
        const { signedBlind } = await request(key, "issue", { serial: form.elements.serial.value, blind });
        broadcast.postMessage(signedBlind);
        container.replaceChildren();
        message.textContent = "驗證完成。請關閉此分頁，回原頁送出。";
      } catch (error) {
        container.inert = false;
        const messages = {
          INVALID_SERIAL: "序號無效，請確認手上的 8 碼序號。",
          ALREADY_ISSUED: "這組序號已領過資格，請回到原先的投票分頁。",
          CLOSED: "投票及短答均未開放，請稍後再試。"
        };
        message.textContent = messages[error.message] ?? "暫時無法驗證，請稍後重試。";
      }
    };
    container.append(form);
  } else message.textContent = "請回投票頁開啟序號驗證。";
})();
