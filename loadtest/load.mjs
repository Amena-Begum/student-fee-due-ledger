// Load test: hammer POST /students/{id}/payments from many "cashiers" at once, then verify the rules still hold.
// Usage: node loadtest/load.mjs [baseUrl[,baseUrl2,...]] [students] [totalRequests] [concurrency]
// Give several comma-separated URLs to spread requests over several app instances sharing one database.
const BASES = (process.argv[2] ?? process.env.API_URL ?? 'http://localhost:8080').split(',')
const BASE = BASES[0]
const pick = () => BASES[Math.floor(Math.random() * BASES.length)]
const STUDENTS = Number(process.argv[3] ?? 200)
const TOTAL = Number(process.argv[4] ?? 6000)
const CONC = Number(process.argv[5] ?? 100)
const J = { 'Content-Type': 'application/json' }
const post = (p, b) => fetch(pick() + p, { method: 'POST', headers: J, body: JSON.stringify(b) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))
const get = p => fetch(BASE + p).then(r => r.json())
const tag = Date.now().toString(36)

const branches = []
for (let i = 0; i < 3; i++) branches.push((await post('/branches', { name: `Load ${tag}-${i}` })).body)
const prog = (await post('/programs', { name: `Load program ${tag}`, courses: [{ name: 'A', fee: 6000 }, { name: 'B', fee: 4000 }] })).body
const ids = prog.courses.map(c => c.id)
const students = []
for (let i = 0; i < STUDENTS; i++) {
  const s = await post('/students', { name: `Load ${i}`, mobile: '01' + String(700000000 + i), branchId: branches[i % 3].id, programId: prog.id, courseIds: ids, discountPercent: 10 })
  students.push(s.body.student.id) // payable 9000
}
console.log(`setup: ${branches.length} branches, ${STUDENTS} students (payable ৳9,000 each)`)

// Each student gets TOTAL/STUDENTS attempts of ৳500: 18 fit, the rest must be refused with 422.
const jobs = Array.from({ length: TOTAL }, (_, i) => ({ s: students[i % STUDENTS], b: branches[Math.floor(Math.random() * 3)].id }))
for (let i = jobs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [jobs[i], jobs[j]] = [jobs[j], jobs[i]] }
const lat = [], codes = {}, receipts = []
let next = 0
const t0 = performance.now()
await Promise.all(Array.from({ length: CONC }, async () => {
  while (next < jobs.length) {
    const j = jobs[next++]
    const t = performance.now()
    const r = await post(`/students/${j.s}/payments`, { branchId: j.b, amount: 500 })
    lat.push(performance.now() - t)
    codes[r.status] = (codes[r.status] ?? 0) + 1
    if (r.status === 201) receipts.push(r.body.receiptNo)
  }
}))
const secs = (performance.now() - t0) / 1000
lat.sort((a, b) => a - b)
const q = p => lat[Math.min(lat.length - 1, Math.floor(lat.length * p))].toFixed(0)

// ---- verification ----
let bad = 0
const fail = m => { bad++; console.log('FAIL:', m) }
for (const id of students) {
  const d = await get(`/students/${id}`)
  if (d.student.totalPaid > d.student.totalPayable) fail(`student ${id} overpaid`)
  if (d.student.due < 0) fail(`student ${id} negative due`)
}
if (new Set(receipts).size !== receipts.length) fail('duplicate receipt numbers')
for (const b of branches) {
  const nums = receipts.filter(r => r.startsWith(String(b.code))).map(r => Number(r.slice(3))).sort((a, b) => a - b)
  for (let i = 0; i < nums.length; i++) if (nums[i] !== i + 1) { fail(`branch ${b.code}: gap/skip at ${i + 1} (saw ${nums[i]})`); break }
}
const expectedOk = STUDENTS * 18
if ((codes[201] ?? 0) !== expectedOk) fail(`expected exactly ${expectedOk} accepted payments, got ${codes[201] ?? 0}`)

console.log(`instances: ${BASES.length}`)
console.log(`requests: ${TOTAL} at concurrency ${CONC} in ${secs.toFixed(1)}s = ${(TOTAL / secs).toFixed(0)} req/s`)
console.log(`status codes:`, codes)
console.log(`latency ms  p50=${q(0.5)}  p95=${q(0.95)}  p99=${q(0.99)}  max=${lat[lat.length - 1].toFixed(0)}`)
console.log(bad === 0 ? 'ALL CHECKS PASSED: no overpayment, receipt numbers unique and gap-free per branch' : `${bad} CHECK(S) FAILED`)
process.exit(bad ? 1 : 0)
