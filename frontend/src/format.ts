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
