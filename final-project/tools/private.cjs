const fs = require("node:fs"),
  crypto = require("node:crypto"),
  path = require("node:path");
const [mode, file, dest] = process.argv.slice(2);
const save = (file, data) =>
  fs.writeFileSync(file, data, { flag: "wx", mode: 0o600 });
if (mode === "links") {
  for (let role of dest ? [dest] : ["student", "staff"]) {
    if (!["student", "staff"].includes(role)) throw Error();
    let key = crypto.randomBytes(32).toString("hex");
    save(
      path.join(file, role + ".txt"),
      role +
        " = " +
        crypto.createHash("sha256").update(key).digest("hex") +
        "\nhttps://sbs-ntu.github.io/inclass-activities/final-project/" +
        (role === "staff" ? "grading" : "peer-review") +
        "/#key=" +
        key +
        "\n",
    );
  }
} else if (mode === "import") {
  const groups = fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((x) => /^\| [1-9] \| G0\d \|/.test(x))
    .map((line) => {
      let [, order, id, title, names] = line.split("|").map((x) => x.trim());
      return {
        order: +order,
        id,
        title,
        members: names
          .split("、")
          .map((name) => ({
            name,
            id: crypto.randomBytes(16).toString("hex"),
          })),
      };
    });
  require("../backend/Core.js").initial(groups);
  if (
    groups.map((g) => g.id).join() !== "G01,G06,G05,G08,G09,G03,G02,G07,G04" ||
    new Set(groups.flatMap((g) => g.members.map((m) => m.name))).size !== 32
  )
    throw Error("Review roster");
  save(dest, "const ROSTER=" + JSON.stringify(groups, null, 2) + ";\n");
  console.log("Validated 9 groups, 32 unique members, fixed order");
} else
  throw Error("import input.md output.gs | links directory [student|staff]");
