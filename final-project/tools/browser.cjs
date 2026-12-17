const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const server = require("node:child_process").fork(
    __dirname + "/preview.cjs",
    ["5418"],
  );
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage({ viewport: { width: 375, height: 812 } }),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    p.setDefaultTimeout(5000);
    let base = "http://127.0.0.1:5418/",
      click = (t) => p.getByText(t, { exact: true }).first().click(),
      fits = async () =>
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
    const q = {
      action: "student.vote",
      key: "a".repeat(32),
      group: "G09",

      data: ["G02", "G03", "G04"],
    };
    const submit = (nonce) =>
      fetch(base + "api", {
        method: "POST",
        body: JSON.stringify({ ...q, nonce }),
      }).then((r) => r.json());
    let replies = await Promise.all(
      Array.from({ length: 12 }, () => submit("0".repeat(32))),
    );
    assert.equal(replies.filter((x) => x.ok).length, 12);
    assert.equal(new Set(replies.map((x) => x.data.receipt)).size, 1);
    const seed = async (action, data, nonce) => {
      const response = await fetch(base + "api", { method: "POST", body: JSON.stringify({
        action, data, nonce: nonce.repeat(32), group: "G01", key: "a".repeat(32),
      }) });
      assert((await response.json()).ok);
    };
    await seed("student.vote", ["G02","G03","G04"], "1");
    await seed("student.peer", "<test>", "2");
    await p.setViewportSize({ width: 820, height: 1100 });
    await p.goto(base + "grading/#key=" + "b".repeat(32));
    await p.locator("#actor").waitFor();
    assert.equal(new URL(p.url()).hash, "");
    await p.reload();
    await p.selectOption("#actor", "Willy");
    assert.equal(await p.getByRole("button", {name: "回饋與調整", exact:true}).count(),0);
    await p.selectOption("#track", "A");
    await fits();
    for (let i = 0; i < 5; i++)
      await p.locator("#scores input").nth(i).fill("10");
    await click("確認評分");
    await p.waitForSelector("text=已儲存變更");
    await click("開放設定");
    await p.selectOption("#peer", "closed");
    await click("套用設定");
    await p.waitForSelector("text=已儲存變更");
    await click("投票與獎項");
    await p.waitForSelector("blockquote:has-text('<test>')");
    await click("成績總表");
    assert(await p.locator(".scroll").evaluate(el => !!el.previousElementSibling && el.parentElement.firstElementChild.textContent.includes("本組個人成績調整")));
    await p.locator("summary").last().click();
    await p.locator("details[open] .primary").click();
    await p.waitForSelector('summary:has-text("已確認")');
    await click("開放設定");
    await p.selectOption("#vote", "closed");
    await click("套用設定");
    await p.waitForSelector("text=已儲存變更");
    await click("投票與獎項");
    await p.waitForSelector("text=有效投票 2 份");
    console.log(
      "PASS test submissions, 12 concurrent retries counted once",
    );
    for (let i = 0; i < 3; i++) await p.locator("[name=pick]").nth(i).check();
    await click("確認獲獎三組");
    await p.waitForSelector("text=已儲存變更");
    await p.setViewportSize({ width: 1366, height: 900 });
    await click("成績總表");
    await fits();
    const [download] = await Promise.all([
      p.waitForEvent("download"),
      click("下載 CSV"),
    ]);
    let csv = require("fs").readFileSync(await download.path(), "utf8");
    assert(!csv.includes("<test>"));
    assert(csv.startsWith("\uFEFF"));
    assert.equal(csv.split("\r\n").length, 33);
    assert.deepEqual(errors, []);
    console.log(
      "PASS teacher UI 820 / 1366, grade, class feedback, adjustment, close, awards, CSV BOM + 32",
    );
  } finally {
    server.kill();
    await b.close();
  }
})();
