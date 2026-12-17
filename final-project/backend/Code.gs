function hash_(s) {
  return Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    s,
    Utilities.Charset.UTF_8,
  )
    .map((b) => ("0" + (b & 255).toString(16)).slice(-2))
    .join("");
}
function setup() {
  const props = PropertiesService.getScriptProperties();
  check(!props.getProperty("DB"));
  const state = initial(ROSTER);
  const book = Sheets.Spreadsheets.create({
    properties: { title: "SBS Group Project 2 – Evaluation" },
    sheets: [{ properties: { sheetId: 0, title: "Evaluation" } }],
  });
  store_(book.spreadsheetId, state);
  props.setProperty("DB", book.spreadsheetId);
}
function store_(db, state) {
  const encoded = Utilities.base64Encode(
    JSON.stringify(state),
    Utilities.Charset.UTF_8,
  );
  let cells = [hash_(encoded), ...encoded.match(/.{1,40000}/g)];
  check(cells.length <= 500);
  Sheets.Spreadsheets.batchUpdate(
    {
      requests: [
        {
          updateCells: {
            range: {
              sheetId: 0,
              startRowIndex: 0,
              endRowIndex: 500,
              startColumnIndex: 0,
              endColumnIndex: 1,
            },
            rows: cells.map((stringValue) => ({
              values: [{ userEnteredValue: { stringValue } }],
            })),
            fields: "userEnteredValue",
          },
        },
      ],
    },
    db,
  );
}
function load_(db) {
  const [[sum], ...rows] = Sheets.Spreadsheets.Values.get(
    db,
    "Evaluation!A1:A500",
  ).values;
  const encoded = rows.flat().join("");
  check(hash_(encoded) === sum, "SERVER");
  return JSON.parse(
    Utilities.newBlob(Utilities.base64Decode(encoded)).getDataAsString(),
  );
}
function verifyDatabase() {
  const s = load_(PropertiesService.getScriptProperties().getProperty("DB"));
  initial(s.groups);
  const v1 = s.receipts, v2 = s.serialPoll?.used;
  check(
    s.votes.length === Object.keys(v1.vote).length + Object.keys(v2?.vote ?? {}).length &&
      Object.keys(v1.vote).length === Object.values(s.voteCounts).reduce((a, b) => a + b, 0)
  );
  check(s.reviews.length === Object.keys(v1.peer).length + Object.keys(v2?.peer ?? {}).length);
  check(s.reviews.every((r) => (r.group === null || s.groups.some((g) => g.id === r.group)) &&
    str(r.note, 1000) && r.note.trim()));
  for (const g of s.groups) {
    check(s.voteCounts[g.id] <= g.members.length);
    check(s.reviews.filter((r) => r.group === g.id).length <= g.members.length);
  }
}
function serialCrypto_() {
  return {
    encode: (bytes) => Utilities.base64EncodeWebSafe(Array.from(bytes, (b) => b > 127 ? b - 256 : b)).replace(/=+$/, ""),
    decode: (value) => Uint8Array.from(Utilities.base64DecodeWebSafe(value + "=".repeat((4 - value.length % 4) % 4))),
    hash: hash_,
    sha384: (bytes) => Uint8Array.from(Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_384, Array.from(bytes, (b) => b > 127 ? b - 256 : b)
    )),
    serialMarker: (salt, code) => Utilities.computeHmacSha256Signature("sbs-serial:" + code, salt)
      .map((b) => (b & 255).toString(16).padStart(2, "0")).join(""),
    blindFactor: (salt, message) => Uint8Array.from(Utilities.computeHmacSha256Signature(
      "sbs-rsa:" + Utilities.getUuid() + ":" + message, salt
    )),
  };
}
function installSerialPoll_(config, probe) {
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  check(lock.tryLock(15000), "BUSY");
  try {
    const db = props.getProperty("DB");
    const state = load_(db);
    check(!state.serialPoll && state.settings.vote !== "open" && state.settings.peer !== "open");
    check(config.allowed.length === 40 && new Set(config.allowed).size === 40);
    const crypto = serialCrypto_();
    check(serialBlindSign(crypto.decode(probe.blind), config, crypto) === probe.blindSignature);
    check(serialVerify(crypto.decode(probe.token), crypto.decode(probe.signature), config, crypto));
    state.settings.vote = state.settings.peer = "off";
    state.settings.count = 3;
    const updatedGroup = state.groups.find((group) => group.id === "G05" && group.order === 3);
    check(updatedGroup, "SERVER");
    updatedGroup.title = "AI舌面自動追蹤";
    state.serialPoll = { issued: {}, used: { vote: {}, peer: {} } };
    state.audit.push({ actor: "Willy", action: "staff.installSerialPoll", at: new Date().toISOString(), rev: ++state.rev });
    props.setProperty("serialCredentials", JSON.stringify(config));
    store_(db, state);
  } finally {
    lock.releaseLock();
  }
}
function doPost(e) {
  const reply = (x) =>
    ContentService.createTextOutput(JSON.stringify(x)).setMimeType(
      ContentService.MimeType.JSON,
    );
  try {
    check(e.contentLength > 0 && e.contentLength <= 24000);
    let q = JSON.parse(e.postData.contents),
      props = PropertiesService.getScriptProperties();
    authorize(q, props.getProperties(), hash_);
    const lock = LockService.getScriptLock();
    check(lock.tryLock(15000), "BUSY");
    try {
      const keys = props.getProperties(),
        role = authorize(q, keys, hash_),
        s = load_(keys.DB);
      const { data, write } = role === "student" && s.serialPoll
        ? serialRequest(s, q, JSON.parse(keys.serialCredentials), serialCrypto_())
        : handle(s, q, role, hash_);
      if (write) store_(keys.DB, s);
      return reply({ ok: true, data });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    return reply({ ok: false, error: errorCode(e) });
  }
}
