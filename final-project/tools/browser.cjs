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
    await p.goto(base + "peer-review/");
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
    const sent = [];
    p.on("request", (r) => {
      if (r.method() === "POST" && r.url() === base + "api")
        sent.push(JSON.parse(r.postData()));
    });
    assert.equal(await p.locator("select").count(), 0);
    await p.goto(base + "peer-review/#key=" + "a".repeat(32));
    await p.selectOption("#group", "G01");
    assert.equal(await p.locator("select").count(), 1);
    assert.equal(await p.locator("#member").count(), 0);
    assert(!sent.some((r) => r.action === "student.members"));
    await p.click("#vote");
    await fits();
    for (let i = 1; i < 4; i++) await p.locator("[name=pick]").nth(i).check();
    await click("確認內容並送出");
    await p.waitForSelector("#vote:disabled");
    await p.click("#peer");
    assert.equal(await p.locator("select").count(), 1);
    assert.equal(await p.locator("textarea").count(), 1);
    assert(await p.locator("form button").isDisabled());
    await p.fill("textarea", "<test>");
    await fits();
    await click("確認內容並送出");
    await p.waitForSelector("#peer:disabled");
    assert(
      sent.every(
        (r) => !("id" in r) && !("name" in r) && r.action !== "student.status",
      ),
    );
    const reviews = sent.filter((x) => x.action === "student.peer");
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0].data, "<test>");
    assert(!sent.some((r) => r.action === "student.members"));
    await p.setViewportSize({ width: 820, height: 1100 });
    await p.goto(base + "grading/#key=" + "b".repeat(32));
    await p.selectOption("#actor", "Willy");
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
    await click("回饋與調整");
    await p.waitForSelector("blockquote:has-text('<test>')");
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
      "PASS group-only form, no voter ID, 12 concurrent retries counted once",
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
      "PASS Chrome 375 / 820 / 1366, both submissions, grade, adjustment, close, awards, CSV BOM + 32",
    );
  } finally {
    server.kill();
    await b.close();
  }
})();
