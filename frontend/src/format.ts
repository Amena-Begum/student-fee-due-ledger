const TZ = 'Asia/Dhaka'

export const taka = (n: number) => '৳' + n.toLocaleString('en-US')

/** Always Bangladesh time, whatever timezone the cashier's computer is set to. */
export function dhakaDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(iso))
}
export function dhakaTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date(iso))
}

function parts(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]))
  return p as Record<string, string>
}
/** YYYY-MM-DD of "today" in Bangladesh. */
export function todayDhaka(now = new Date()): string { const p = parts(now); return `${p.year}-${p.month}-${p.day}` }
/** YYYY-MM-DDTHH:mm in Bangladesh, for <input type=datetime-local max=...>. */
export function nowDhakaLocal(now = new Date()): string { const p = parts(now); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` }
/** Value from a datetime-local input (Bangladesh wall-clock) -> unambiguous ISO with +06:00. */
export function dhakaLocalToIso(v: string): string { return `${v}:00+06:00` }
export const isIntegerText = (s: string) => /^\d+$/.test(s.trim())

/**
 * Live preview of the admission maths. The server stays the authority; this mirrors its rule
 * (total = round-half-up(sum × pct ÷ 100), split by largest remainder) with BigInt so it is exact.
 */
export function discountSplit(fees: number[], pct: string): { total: number; parts: number[] } | null {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(pct.trim())) return null
  const [w, f = ''] = pct.trim().split('.')
  const h = BigInt(w) * 100n + BigInt((f + '00').slice(0, 2)) // percent in hundredths
  if (h > 10000n) return null
  const big = fees.map(x => BigInt(x))
  const sum = big.reduce((a, b) => a + b, 0n)
  const total = (sum * h + 5000n) / 10000n
  const parts = big.map(x => (x * h) / 10000n)
  let rest = total - parts.reduce((a, b) => a + b, 0n)
  const order = big.map((x, i) => ({ i, frac: (x * h) % 10000n })).sort((a, b) => (a.frac === b.frac ? a.i - b.i : a.frac > b.frac ? -1 : 1))
  for (let k = 0; rest > 0n && order.length; k++, rest--) parts[order[k % order.length].i] += 1n
  return { total: Number(total), parts: parts.map(Number) }
}
