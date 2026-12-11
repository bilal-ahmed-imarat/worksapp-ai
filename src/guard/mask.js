// Keep only the fields a tool is allowed to return, and mask contact details.
export function pick(obj, fields) {
  const out = {};
  for (const f of fields) if (obj && obj[f] !== undefined) out[f] = obj[f];
  return out;
}

export function maskPhone(v) {
  if (!v) return v;
  const s = String(v).replace(/\s+/g, '');
  return s.length <= 4 ? '****' : '*'.repeat(Math.max(0, s.length - 4)) + s.slice(-4);
}

export function maskEmail(v) {
  if (!v || !String(v).includes('@')) return v;
  const [u, d] = String(v).split('@');
  return `${u.slice(0, 1)}***@${d}`;
}
