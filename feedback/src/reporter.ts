// A short, salted, one-way code for the reporter's address: used for one report per trace per reporter and as the
// rate limit key. The address itself is never stored or logged. For IPv6 only the /64 is used, since one connection
// often has a whole /64 and could otherwise rotate through it.

export async function reporterHash(ip: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(salt), { name: "HMAC", hash: "SHA-256" },
    false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip.includes(":") ? prefix64(ip) : ip));
  return [...new Uint8Array(mac).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// The first four groups of an IPv6 address, normalised: "2001:0DB8::1" → "2001:db8:0:0".
function prefix64(ip: string): string {
  const [head, tail] = ip.split("::");
  const groups = (s: string | undefined) => (s ? s.split(":") : []);
  const full = tail === undefined
    ? groups(head)
    : [...groups(head), ...Array(8 - groups(head).length - groups(tail).length).fill("0"), ...groups(tail)];
  return full.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
}
