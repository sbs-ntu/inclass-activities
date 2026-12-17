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
  check(
    s.votes.length === Object.keys(s.receipts.vote).length &&
      s.votes.length === Object.values(s.voteCounts).reduce((a, b) => a + b, 0),
  );
  check(
    s.reviews.every(
      (r) =>
        s.groups.some((g) => g.id === r.group) &&
        str(r.note, 1000) &&
        r.note.trim(),
    ),
  );
  check(s.reviews.length === Object.keys(s.receipts.peer).length);
  for (const g of s.groups) {
    check(s.voteCounts[g.id] <= g.members.length);
    check(s.reviews.filter((r) => r.group === g.id).length <= g.members.length);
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
      const { data, write } = handle(s, q, role, hash_);
      if (write) store_(keys.DB, s);
      return reply({ ok: true, data });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    return reply({ ok: false, error: errorCode(e) });
  }
}
