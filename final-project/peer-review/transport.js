const endpoint = 'https://script.google.com/macros/s/AKfycbyeKT-eUMeKTG1CF_cG_DkByz6NzYxUOCAv0iugCvQzNyNbve4u3Vjpi7MfMuviML_w/exec';
export async function request(key, operation, fields = {}) {
  const response = await fetch(endpoint, {
    method: "POST", credentials: "omit", cache: "no-store",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({key, action:"student."+operation, ...fields}),
    signal: AbortSignal.timeout(45000),
  });
  const reply = await response.json();
  if (!response.ok || !reply.ok) throw Error(reply.error ?? "SERVER");
  return reply.data;
}
