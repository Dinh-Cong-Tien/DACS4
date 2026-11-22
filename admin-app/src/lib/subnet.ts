/** Dải IP phòng: "a.b.c.d" hoặc "a.b.c.d/n" – mỗi số 0–255 (không số 0 thừa ở đầu), n 0–32. Khớp Server AdminService.validSubnet. */
export function validSubnet(s: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(s);
  if (!m) return false;
  for (const part of m.slice(1, 5)) {
    if (part.length > 1 && part.startsWith('0')) return false;
    if (Number(part) > 255) return false;
  }
  return m[5] === undefined || Number(m[5]) <= 32;
}
