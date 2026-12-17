const assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { handle, initial, authorize, results } = require("../backend/Core.js"),
  groups = require("./demo.json");
const hash = (x) => crypto.createHash("sha256").update(x).digest("hex"),
  key = "a".repeat(32),
  keys = { student: hash(key), staff: hash("b".repeat(32)) };
let s = initial(groups),
  group = "G01",
  id = groups[0].members[0].id;
const fail = (fn, code = "INVALID") => assert.throws(fn, new RegExp(code));
for (let k of [undefined, "", "c".repeat(32)])
  fail(
    () => authorize({ action: "student.bootstrap", key: k }, keys, hash),
    "DENIED",
  );
for (let action of [
  "bootstrap",
  "settings",
  "grade",
  "adjust",
  "awards",
  "export",
])
  fail(
    () => authorize({ action: "staff." + action, key }, keys, hash),
    "DENIED",
  );
fail(
  () =>
    authorize(
      { action: "student.bootstrap", key },
      { staff: keys.staff },
      hash,
    ),
  "DENIED",
);
assert.equal(
  authorize({ action: "student.bootstrap", key }, keys, hash),
  "student",
);
const send = (q, role = "student") => {
  let draft = structuredClone(s),
    out = handle(draft, q, role, hash);
  if (out.write) s = draft;
  return out.data;
};
const staff = (action, data, actor = "Willy", rev = s.rev) =>
  send({ action: "staff." + action, data, rev, actor, group, id }, "staff");
let q = {
  group,
  nonce: "1".repeat(32),
  action: "student.vote",
  data: ["G02", "G03", "G04"],
};
fail(() => send(q), "CLOSED");
staff("settings", { ...s.settings, vote: "open", peer: "open" });
fail(() => staff("settings", s.settings, "Willy", 0), "STALE");
for (let data of [
  ["G01", "G02", "G03"],
  ["G02", "G03", "G03"],
  ["G02"],
  ["G02", "G03", "G77"],
])
  fail(() => send({ ...q, data }));
fail(() => send({ ...q, group: "G02" }));
assert.deepEqual(send(q), send(q));
assert.equal(s.votes.length, 1);
fail(() => send({ ...q, id }));
fail(() => send({ action: "student.status", group, id }));
fail(() => send({ ...q, data: [...q.data].reverse() }), "DUPLICATE");
assert(!s.states);

fail(() => staff("settings", { ...s.settings, count: 1 }), "LOCKED");
fail(() => send({ action: "student.members", group }));
assert(!JSON.stringify(send({ action: "student.bootstrap" })).includes(id));
for (const g of [groups[0], groups[1], groups[3]]) {
  const a = {
    action: "student.peer",
    group: g.id,
    data: "<test>\n分工",
    nonce: crypto.randomBytes(16).toString("hex"),
  };
  for (const data of [
    "  ",
    "",
    null,
    "a".repeat(1001),
    { id, note: "text", scores: [1, 2, 3] },
  ])
    fail(() => send({ ...a, data }));
  for (let i = 0; i < g.members.length; i++) {
    a.nonce = crypto.randomBytes(16).toString("hex");
    assert.deepEqual(send(a), send(a));
  }
  fail(() => send({ ...a, nonce: "f".repeat(32) }), "FULL");
}
assert.equal(s.reviews.length, 9);
assert.equal(results(s).feedback.length, 0);
staff("settings", { ...s.settings, peer: "closed" });
assert.equal(results(s).feedback.length, 9);
assert.deepEqual(Object.keys(s.reviews[0]), ["group", "note"]);
assert(!JSON.stringify(results(s).rows).includes("<test>"));
send({
  ...q,
  nonce: "2".repeat(32),
  group: "G04",
  data: ["G01", "G02", "G03"],
});
fail(() => staff("awards", q.data), "AWARDS");
staff("settings", { ...s.settings, vote: "closed" });
assert.equal(results(s).ranking[2].tie, true);
assert.equal(s.awards.length, 0);
fail(() => staff("awards", ["G01", "G02", "G04"]), "AWARDS");
staff("awards", ["G01", "G02", "G03"]);
const grade = { track: "A", scores: [20, 25, 25, 20, 0], note: "", done: true };
for (let x of [-1, 21, 0.001, null, "0"])
  fail(() => staff("grade", { ...grade, scores: [x, 25, 25, 20, 0] }));
const previous = s.rev;
staff("grade", grade, "Chenhao");
fail(() => staff("grade", grade, "Chenhao", previous), "STALE");
assert.equal(results(s).byGroup.G01.score, null);
staff("grade", { ...grade, track: "B" }, "Willy", previous);
assert.equal(results(s).byGroup.G01.score, null);
staff("grade", { ...grade, scores: [16, 25, 25, 20, 0] });
assert.equal(results(s).byGroup.G01.score, 93);
assert.equal(results(s).rows[0].final, null);
staff("adjust", { value: -3, note: "demo", done: true });
assert.equal(results(s).rows[0].final, 90);
staff("settings", { ...s.settings, vote: "open" });
assert.equal(results(s).rows[0].final, null);
console.log(
  "PASS authorization, validation, retry, group comments, ties, scores, overrides and reopening",
);
const vm = require("node:vm"),
  fs = require("node:fs");
let cells,
  broken = false,
  locked = false;
const env = {
  Utilities: {
    Charset: { UTF_8: "utf8" },
    DigestAlgorithm: { SHA_256: "sha256" },
    computeDigest: (_, v) => [...Buffer.from(hash(v), "hex")],
    base64Encode: (x) => Buffer.from(x).toString("base64"),
    base64Decode: (x) => Buffer.from(x, "base64"),
    newBlob: (x) => ({ getDataAsString: () => x.toString() }),
  },
  Sheets: {
    Spreadsheets: {
      batchUpdate: ({ requests }) => {
        if (broken) throw Error();
        cells = requests[0].updateCells.rows.map((r) => [
          r.values[0].userEnteredValue.stringValue,
        ]);
      },
      Values: { get: () => ({ values: cells }) },
    },
  },
  LockService: {
    getScriptLock: () => ({ tryLock: () => !locked, releaseLock: () => {} }),
  },
  PropertiesService: {
    getScriptProperties: () => ({ getProperties: () => keys }),
  },
  ContentService: {
    MimeType: {},
    createTextOutput: (x) => ({ setMimeType: () => JSON.parse(x) }),
  },
};
vm.runInNewContext(
  ["Core.js", "Code.gs"]
    .map((f) => fs.readFileSync(__dirname + "/../backend/" + f, "utf8"))
    .join("\n"),
  env,
);
let fresh = initial(groups);
fresh.settings.vote = "open";
env.store_("", fresh);
const post = () =>
  env.doPost({
    contentLength: 500,
    postData: { contents: JSON.stringify({ ...q, key }) },
  });
locked = true;
assert.equal(post().error, "BUSY");
locked = false;
broken = true;
assert.equal(post().error, "SERVER");
assert.equal(env.load_("").votes.length, 0);
broken = false;
assert(post().ok);
assert(post().ok);
assert.equal(env.load_("").votes.length, 1);
cells[1][0] += "x";
assert.equal(post().error, "SERVER");
console.log(
  "PASS simulated Apps Script lock, failed batch, lost response retry, corruption check",
);
