import { describe, expect, it } from 'vitest'
import { dhakaLocalToIso, dhakaDateTime, nowDhakaLocal, taka, todayDhaka } from './format'

describe('format', () => {
  it('formats taka', () => expect(taka(21251)).toBe('৳21,251'))
  it('computes Bangladesh date across the UTC boundary', () => {
    // 19:30 UTC on 11 Dec is already 01:30 on 12 Dec in Dhaka
    expect(todayDhaka(new Date('2026-12-11T19:30:00Z'))).toBe('2026-12-12')
    expect(nowDhakaLocal(new Date('2026-12-11T19:30:00Z'))).toBe('2026-12-12T01:30')
    expect(todayDhaka(new Date('2026-12-11T17:59:00Z'))).toBe('2026-12-11')
  })
  it('renders timestamps in Dhaka time', () => expect(dhakaDateTime('2026-12-11T19:30:00Z').toLowerCase()).toContain('01:30 am'))
  it('adds +06:00 to local input', () => expect(dhakaLocalToIso('2026-12-12T10:00')).toBe('2026-12-12T10:00:00+06:00'))
})
