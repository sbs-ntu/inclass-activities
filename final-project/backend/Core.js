function check(ok, code = "INVALID") {
  if (!ok) throw new Error(code);
}
function str(v, n) {
  return typeof v === "string" && v.length <= n;
}
function initial(groups) {
  check(Array.isArray(groups) && groups.length === 9);
  let ids = new Set();
  groups.forEach((g, i) => {
    check(
      g.order === i + 1 &&
        /^G0[1-9]$/.test(g.id) &&
        str(g.title, 300) &&
        g.title.trim() &&
        g.members.length >= 2 &&
        g.members.length <= 4,
    );
    g.members.forEach((m) => {
      check(
        str(m.name, 50) &&
          m.name.trim() &&
          typeof m.id === "string" &&
          /^[a-f0-9]{32}$/.test(m.id) &&
          !ids.has(m.id),
      );
      ids.add(m.id);
    });
  });
  check(new Set(groups.map((g) => g.id)).size === 9 && ids.size === 32);
  return {
    groups,
    settings: {
      vote: "off",
      peer: "off",
      count: 3,
      self: false,
      cap: false,
      round: false,
    },
    receipts: { vote: {}, peer: {} },
    voteCounts: Object.fromEntries(groups.map((g) => [g.id, 0])),
    votes: [],
    reviews: [],
    grades: { Chenhao: {}, Willy: {} },
    adjust: {},
    awards: [],
    audit: [],
    rev: 0,
  };
}
function ranking(s) {
  let rows = s.groups
    .map((g) => ({
      id: g.id,
      n: s.votes.filter((v) => v.includes(g.id)).length,
    }))
    .sort((a, b) => b.n - a.n);
  return rows.map((r) => ({
    ...r,
    rank: 1 + rows.filter((x) => x.n > r.n).length,
    tie: rows.filter((x) => x.n === r.n).length > 1,
  }));
}
function results(s) {
  const rows = [],
    byGroup = {};
  for (const g of s.groups) {
    const [a, b] = Object.values(s.grades).map((x) => x[g.id]);
    const conflict = !!(a && b && a.track !== b.track);
    const total = (x) =>
      x?.done
        ? x.scores.reduce((p, v) => p + Math.round(v * 100), 0) / 100
        : null;
    const A = total(a),
      B = total(b),
      base =
        !conflict && A !== null && B !== null
          ? (Math.round(A * 100) + Math.round(B * 100)) / 200
          : null;
    const bonus = s.awards.length ? (s.awards.includes(g.id) ? 5 : 0) : null;
    const score =
      base !== null && bonus !== null
        ? (base * 1000 + bonus * 1000) / 1000
        : null;
    byGroup[g.id] = { A, B, base, bonus, score, conflict };
    for (const m of g.members) {
      let adj = s.adjust[m.id],
        final = null;
      if (score !== null && adj?.done) {
        final =
          (Math.round(score * 1000) + Math.round(adj.value * 1000)) / 1000;
        if (s.settings.cap) final = Math.min(100, final);
        if (s.settings.round) final = Math.round(final);
      }
      rows.push({
        group: g.id,
        ...m,
        adj,
        final,
      });
    }
  }
  return {
    feedback: s.settings.peer === "closed" ? s.reviews : [],
    rows,
    byGroup,
    ranking: ranking(s),
    voters: s.votes.length,
  };
}
function decimal(x, min, max) {
  return (
    Number.isFinite(x) && x >= min && x <= max && Number(x.toFixed(2)) === x
  );
}
function handle(s, q, role, digest) {
  const { action, group, id, data, actor } = q,
    g = s.groups.find((x) => x.id === group),
    p = s.settings;
  check(typeof action === "string" && action.startsWith(role + "."), "DENIED");
  const read = (data) => ({ data });
  if (role === "student") {
    const info = {
      settings: p,
      groups: s.groups.map(({ id, title, order }) => ({ id, title, order })),
    };
    const k = action.slice(8);
    const fields = [
      "key",
      "action",
      ...(k === "bootstrap" ? [] : ["group"]),
      ...(["vote", "peer"].includes(k) ? ["nonce", "data"] : []),
    ];
    check(Object.keys(q).every((x) => fields.includes(x)));
    if (k === "bootstrap") return read(info);
    check(g);
    check(
      ["vote", "peer"].includes(k) &&
        typeof q.nonce === "string" &&
        /^[a-f0-9]{32}$/.test(q.nonce),
    );
    const retry = digest(k + q.nonce),
      receipt = digest(JSON.stringify([q.nonce, k, group, data]));
    if (s.receipts[k][retry]) {
      check(s.receipts[k][retry] === receipt, "DUPLICATE");
      return read({ receipt });
    }
    check(p[k] === "open", "CLOSED");
    if (k === "vote") {
      check(
        Array.isArray(data) &&
          data.length === p.count &&
          new Set(data).size === p.count &&
          data.every(
            (x) => s.groups.some((y) => y.id === x) && (p.self || x !== group),
          ),
      );
      check(s.voteCounts[group] < g.members.length, "FULL");
      s.voteCounts[group]++;
      s.votes.push(data.slice().sort());
      s.votes.sort((a, b) => a.join().localeCompare(b.join()));
    } else {
      check(str(data, 1000) && data.trim().length > 0);
      check(
        s.reviews.filter((r) => r.group === group).length < g.members.length,
        "FULL",
      );
      s.reviews.push({ group, note: data.trim() });
      s.reviews.sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
      );
    }
    s.receipts[k][retry] = receipt;
    s.receipts[k] = Object.fromEntries(Object.entries(s.receipts[k]).sort());
    return { write: true, data: { receipt } };
  }
  check(role === "staff", "DENIED");
  const view = () => ({
    groups: s.groups,
    settings: p,
    grades: s.grades,
    rev: s.rev,
    awards: s.awards,
    serialMode: !!s.serialPoll,
    ...results(s),
  });
  if (action === "staff.bootstrap") return read(view());
  check(["Chenhao", "Willy"].includes(actor));
  // A second examiner can save a different scorecard without losing work.
  const independent =
    action === "staff.grade" &&
    Number.isInteger(q.rev) &&
    q.rev >= 0 &&
    q.rev < s.rev &&
    s.audit
      .slice(q.rev)
      .every(
        (event) =>
          event.action === "staff.grade" &&
          (event.actor !== actor || event.change.group !== group),
      );
  check(s.rev === q.rev || independent, "STALE");
  let change;
  switch (action) {
    case "staff.settings": {
      const { vote, peer, count, self, cap, round } = data;
      check(
        [vote, peer].every((x) => ["off", "open", "closed"].includes(x)) &&
          Number.isInteger(count) &&
          count >= 1 &&
          count <= 8 &&
          [self, cap, round].every((x) => typeof x === "boolean"),
      );
      check(
        !s.votes.length || (count === p.count && self === p.self),
        "LOCKED",
      );
      if (s.serialPoll) check(count === 3 && self === p.self, "LOCKED");
      if (vote !== "closed") s.awards = [];
      change = { vote, peer, count, self, cap, round };
      Object.assign(p, change);
      break;
    }
    case "staff.grade": {
      let { scores, track, note, done } = data;
      check(
        g &&
          ["A", "B"].includes(track) &&
          typeof done === "boolean" &&
          str(note, 800) &&
          Array.isArray(scores) &&
          scores.length === 5 &&
          scores.every(
            (v, i) =>
              (!done && v === null) || decimal(v, 0, [20, 25, 25, 20, 10][i]),
          ),
      );
      change = { group, scores, track, note, done };
      s.grades[actor][group] = change;
      break;
    }
    case "staff.awards": {
      let r = ranking(s),
        cut = r[2].n;
      check(
        p.vote === "closed" &&
          s.votes.length &&
          Array.isArray(data) &&
          data.length === 3 &&
          new Set(data).size === 3 &&
          data.every((id) => r.some((x) => x.id === id && x.n >= cut)) &&
          r.every((x) => x.n <= cut || data.includes(x.id)),
        "AWARDS",
      );
      change = s.awards = data;
      break;
    }
    case "staff.adjust": {
      let { value, note, done } = data;
      check(
        g &&
          g.members.some((m) => m.id === id) &&
          decimal(value, -100, 100) &&
          str(note, 500) &&
          (value === 0 || note.trim()) &&
          typeof done === "boolean",
      );
      change = { id, value, note, done };
      s.adjust[id] = change;
      break;
    }
    default:
      check(false);
  }
  s.audit.push({
    actor,
    action,
    change,
    at: new Date().toISOString(),
    rev: ++s.rev,
  });
  return { write: true, data: view() };
}
function authorize(q, keys, hash) {
  check(
    q && str(q.key, 128) && q.key.length >= 32 && keys.student !== keys.staff,
    "DENIED",
  );
  const h = hash(q.key),
    role = ["student", "staff"].find((r) => keys[r] === h);
  check(
    role && typeof q.action === "string" && q.action.startsWith(role + "."),
    "DENIED",
  );
  return role;
}
function errorCode(e) {
  return [
    "DENIED",
    "INVALID",
    "STALE",
    "LOCKED",
    "DUPLICATE",
    "CLOSED",
    "AWARDS",
    "BUSY",
    "FULL",
    "INVALID_SERIAL",
    "ALREADY_ISSUED",
    "SUBMITTED",
    "TICKET",
  ].includes(e?.message)
    ? e.message
    : "SERVER";
}
if (typeof module !== "undefined")
  module.exports = { initial, handle, authorize, errorCode, results };
