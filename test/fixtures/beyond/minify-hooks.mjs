const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const vlq = (n) => {
  let v = n < 0 ? (-n << 1) | 1 : n << 1, out = "";
  do { let d = v & 31; v >>>= 5; if (v) d |= 32; out += B64[d]; } while (v);
  return out;
};

export async function load(url, context, next) {
  const loaded = await next(url, context);
  if (!url.includes("/beyond/src/")) return loaded;
  let code = "", line = 0, column = 0, at = 0;
  const segments = [];
  String(loaded.source).split("\n").forEach((text, row) => {
    for (const m of text.replace(/(^|\s)\/\/ [^"`]*$/, "").matchAll(/\w+|[^\s\w]/g)) {
      if (m.index && /\s/.test(text[m.index - 1]) || !m.index) code += " ";
      segments.push(vlq(code.length - at) + vlq(0) + vlq(row - line) + vlq(m.index - column));
      at = code.length; line = row; column = m.index;
      code += m[0];
    }
  });
  const map = { version: 3, sources: [url], names: [], mappings: segments.join(",") };
  return { ...loaded, source: `${code}\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString("base64")}` };
}
