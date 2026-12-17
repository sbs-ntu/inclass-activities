const { initial, handle, authorize, errorCode } = require("../backend/Core.js");
const hash = (x) =>
  require("node:crypto").createHash("sha256").update(x).digest("hex");
const keys = { student: hash("a".repeat(32)), staff: hash("b".repeat(32)) };
let s = initial(require("./demo.json"));
s.settings.vote = s.settings.peer = "open";
const port = Number(process.argv[2] || 5416);
require("node:http")
  .createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const files = {
      "/grading/": "grading/index.html",
      "/peer-review/": "peer-review/index.html",
      "/assets/common.js": "assets/common.js",
      "/assets/styles.css": "assets/styles.css",
    };
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (Object.hasOwn(files, pathname)) {
      let file = files[pathname];
      res.setHeader(
        "Content-Type",
        { html: "text/html", css: "text/css", js: "text/javascript" }[
          file.split(".").pop()
        ] + "; charset=utf-8",
      );
      return res.end(
        require("node:fs").readFileSync(__dirname + "/../" + file),
      );
    }
    if (req.url !== "/api" || req.method !== "POST") {
      res.writeHead(404);
      return res.end();
    }
    res.setHeader("Content-Type", "application/json");
    try {
      let body = "";
      for await (let chunk of req) {
        body += chunk;
        if (body.length > 24000) throw Error("INVALID");
      }
      let q = JSON.parse(body),
        draft = structuredClone(s);
      const { data, write } = handle(draft, q, authorize(q, keys, hash), hash);
      if (write) s = draft;
      res.end(JSON.stringify({ ok: true, data }));
    } catch (e) {
      res.end(JSON.stringify({ ok: false, error: errorCode(e) }));
    }
  })
  .listen(port, "127.0.0.1", () => console.log("Demo ready on", port));
