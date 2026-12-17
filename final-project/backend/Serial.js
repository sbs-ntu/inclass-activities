// RSABSSA-SHA384-PSS-Randomized (RFC 9474). The browser performs
// Prepare, Blind and Finalize with @cloudflare/blindrsa-ts.
// The signature is blind to the message that authorizes a vote.
function serialInt(bytes) {
  return new SbsInteger.BigInteger(Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(""), 16);
}
function serialBytes(integer, size) {
  const hex = integer.toString(16).padStart(size * 2, "0");
  check(hex.length === size * 2, "SERVER");
  return Uint8Array.from(hex.match(/.{2}/g), (value) => parseInt(value, 16));
}
function serialDecode(value, length, crypto) {
  check(typeof value === "string" && value.length === Math.ceil(length * 4 / 3) && /^[A-Za-z0-9_-]+$/.test(value));
  const bytes = crypto.decode(value);
  check(bytes.length === length && crypto.encode(bytes) === value);
  return bytes;
}
function serialBlindSign(blind, config, crypto) {
  const n = serialInt(crypto.decode(config.key.n));
  const e = serialInt(crypto.decode(config.key.e));
  const d = serialInt(crypto.decode(config.key.d));
  const value = serialInt(blind);
  check(value.signum() > 0 && value.compareTo(n) < 0);
  // Derive a per-operation RSA blinding factor from a dedicated private seed
  // and a fresh nonce. Check the final result before returning the signature.
  const r = serialInt(crypto.blindFactor(config.salt, crypto.encode(blind))).add(new SbsInteger.BigInteger("2", 10));
  const masked = value.multiply(r.modPow(e, n)).mod(n);
  const inverse = r.modInverse(n);
  check(inverse.signum() > 0, "SERVER");
  const signature = masked.modPow(d, n).multiply(inverse).mod(n);
  check(signature.modPow(e, n).equals(value), "SERVER");
  return crypto.encode(serialBytes(signature, 256));
}
function serialVerify(message, signature, config, crypto) {
  const n = serialInt(crypto.decode(config.key.n));
  const e = serialInt(crypto.decode(config.key.e));
  const value = serialInt(signature);
  if (value.signum() === 0 || value.compareTo(n) >= 0) return false;
  const digestLength = 48; // SHA-384
  const block = serialBytes(value.modPow(e, n), 256);
  if ((block[0] & 128) || block[255] !== 188) return false;

  const maskedLength = block.length - digestLength - 1;
  const expectedHash = block.slice(maskedLength, -1);
  const data = block.slice(0, maskedLength);
  for (let index = 0, offset = 0; offset < data.length; index++, offset += digestLength) {
    const mask = crypto.sha384(Uint8Array.of(...expectedHash, 0, 0, 0, index));
    for (let j = 0; j < mask.length && offset + j < data.length; j++) data[offset + j] ^= mask[j];
  }
  data[0] &= 127;
  const delimiter = data.length - digestLength - 1;
  if (data[delimiter] !== 1 || data.slice(0, delimiter).some(Boolean)) return false;
  const actualHash = crypto.sha384(Uint8Array.of(
    ...new Uint8Array(8), ...crypto.sha384(message), ...data.slice(delimiter + 1),
  ));
  return actualHash.every((byte, i) => byte === expectedHash[i]);
}

function serialRequest(state, request, config, crypto) {
  const exactFields = (expected) => Object.keys(request).sort().join(",") === expected;
  const { vote, peer } = state.settings;
  if (request.action === "student.bootstrap") {
    check(exactFields("action,key"));
    return { data: {
      settings: { vote, peer },
      groups: state.groups.map(({ id, order, title }) => ({ id, order, title })),
      publicKey: { kty: "RSA", n: config.key.n, e: config.key.e },
    } };
  }
  const serial = state.serialPoll;
  if (request.action === "student.issue") {
    check(exactFields("action,blind,key,serial"));
    check(vote === "open" || peer === "open", "CLOSED");
    const code = typeof request.serial === "string" && request.serial.length <= 12
      ? request.serial.toUpperCase().replace(/-/g, "")
      : "";
    check(/^[A-Z0-9]{8}$/.test(code), "INVALID_SERIAL");
    const marker = crypto.serialMarker(config.salt, code);
    check(config.allowed.includes(marker), "INVALID_SERIAL");
    const blind = serialDecode(request.blind, 256, crypto);
    const digest = crypto.hash(request.blind);
    const entry = serial.issued[marker];
    if (entry) {
      check(entry.digest === digest, "ALREADY_ISSUED");
      return { data: { signedBlind: entry.signedBlind } };
    }
    const signedBlind = serialBlindSign(blind, config, crypto);
    serial.issued[marker] = { digest, signedBlind };
    serial.issued = orderedSerialRecords(serial.issued);
    return { write: true, data: { signedBlind } };
  }

  check(request.action === "student.submit");
  check(exactFields("action,choices,key,note,signature,token"));
  const { choices, note } = request;
  const voted = choices !== null;
  const wrote = note !== null;
  check(voted || wrote);
  if (voted) check(Array.isArray(choices) && choices.length === 3 &&
    new Set(choices).size === 3 && choices.every((id) => state.groups.some((g) => g.id === id)));
  if (wrote) check(str(note, 1000) && note.trim().length > 0);

  const message = serialDecode(request.token, 64, crypto);
  const signature = serialDecode(request.signature, 256, crypto);
  const votes = voted ? [...choices].sort() : null;
  const feedback = wrote ? note.trim() : null;
  const record = (kind, value) => {
    if (value === null) return null;
    const marker = crypto.hash(kind + ":" + request.token);
    const digest = crypto.hash(JSON.stringify(value));
    const prior = serial.used[kind][marker];
    if (prior) check(prior === digest, "SUBMITTED");
    else check(state.settings[kind] === "open", "CLOSED");
    return { marker, digest, fresh: !prior };
  };
  const voteRecord = record("vote", votes);
  const peerRecord = record("peer", feedback);
  check(serialVerify(message, signature, config, crypto), "TICKET");

  if (voteRecord?.fresh) {
    serial.used.vote[voteRecord.marker] = voteRecord.digest;
    serial.used.vote = orderedSerialRecords(serial.used.vote);
    state.votes.push(votes);
    state.votes.sort((a, b) => a.join().localeCompare(b.join()));
  }
  if (peerRecord?.fresh) {
    serial.used.peer[peerRecord.marker] = peerRecord.digest;
    serial.used.peer = orderedSerialRecords(serial.used.peer);
    state.reviews.push({ group: null, note: feedback });
    state.reviews.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return {
    write: !!(voteRecord?.fresh || peerRecord?.fresh),
    data: { accepted: true, vote: voted, peer: wrote },
  };
}

function orderedSerialRecords(records) {
  return Object.fromEntries(Object.entries(records).sort(([a], [b]) => a.localeCompare(b)));
}

if (typeof module !== "undefined") module.exports = { serialRequest, serialBlindSign, serialVerify };
