import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { taka } from '../format'
import { Empty, ErrorBox, Spinner, useLoad } from '../ui'

export default function Students() {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [onlyDue, setOnlyDue] = useState(false)
  const [sort, setSort] = useState<'new' | 'due' | 'name'>('new')
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t) }, [q])
  const { data, error, loading, reload } = useLoad(() => api.students(term), [term])
  const rows = useMemo(() => {
    const r = (data ?? []).filter(s => !onlyDue || s.due > 0)
    if (sort === 'due') r.sort((a, b) => b.due - a.due)
    if (sort === 'name') r.sort((a, b) => a.name.localeCompare(b.name))
    return r
  }, [data, onlyDue, sort])
  const sum = useMemo(() => rows.reduce((a, s) => ({ pay: a.pay + s.totalPayable, paid: a.paid + s.totalPaid, due: a.due + s.due }), { pay: 0, paid: 0, due: 0 }), [rows])
  return (
    <section className="card">
      <div className="card-h"><h2>Student তালিকা</h2>{!error && data && <span className="muted">{rows.length} জন</span>}</div>
      <div className="toolbar">
        <input className="search" value={q} onChange={e => setQ(e.target.value)} placeholder="🔍  নাম বা মোবাইল দিয়ে খুঁজুন" aria-label="খুঁজুন" />
        <label className="toggle">সাজান
          <select value={sort} onChange={e => setSort(e.target.value as 'new' | 'due' | 'name')} aria-label="সাজান" style={{ width: 'auto' }}>
            <option value="new">নতুন আগে</option><option value="due">Due বেশি আগে</option><option value="name">নাম (A–Z)</option>
          </select>
        </label>
        <label className="toggle"><input type="checkbox" checked={onlyDue} onChange={e => setOnlyDue(e.target.checked)} /> শুধু যাদের due আছে</label>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Spinner />}
      {data && rows.length === 0 && <Empty title={term || onlyDue ? 'কোনো student পাওয়া যায়নি' : 'এখনো কোনো student ভর্তি হয়নি'} hint={term || onlyDue ? 'অন্য নাম/নম্বর বা filter দিয়ে দেখুন।' : '"ভর্তি" পাতা থেকে প্রথম student ভর্তি করুন।'} />}
      {rows.length > 0 && (
        <>
          <div className="stats">
            <div><span>মোট payable</span><b>{taka(sum.pay)}</b></div>
            <div><span>মোট জমা</span><b className="ok-t">{taka(sum.paid)}</b></div>
            <div><span>মোট due</span><b className="bad-t">{taka(sum.due)}</b></div>
          </div>
          <div className="scroll">
            <table className="stack-sm">
              <thead><tr><th>নাম</th><th>মোবাইল</th><th>Program</th><th className="num">Payable</th><th className="num">জমা</th><th className="num">Due</th></tr></thead>
              <tbody>
                {rows.map(s => (
                  <tr key={s.id}>
                    <td data-label="নাম"><Link to={`/students/${s.id}`} className="strong">{s.name}</Link><div className="muted sm">{s.branchName}</div></td>
                    <td data-label="মোবাইল">{s.mobile}</td><td data-label="Program">{s.programName}</td>
                    <td className="num" data-label="Payable">{taka(s.totalPayable)}</td><td className="num" data-label="জমা">{taka(s.totalPaid)}</td>
                    <td className="num" data-label="Due">{s.due === 0 ? <span className="badge ok">পরিশোধিত</span> : <span className="badge bad">{taka(s.due)}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
