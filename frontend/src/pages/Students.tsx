import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { taka } from '../format'
import { ErrorBox, useLoad } from '../ui'

export default function Students() {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t) }, [q])
  const { data, error, loading, reload } = useLoad(() => api.students(term), [term])
  return (
    <section className="card">
      <h2>Student তালিকা</h2>
      <input className="wide" value={q} onChange={e => setQ(e.target.value)} placeholder="নাম বা মোবাইল দিয়ে খুঁজুন" aria-label="খুঁজুন" />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <p className="muted">লোড হচ্ছে…</p>}
      {data && data.length === 0 && <p className="muted">{term ? 'কোনো student পাওয়া যায়নি।' : 'এখনো কোনো student ভর্তি হয়নি।'}</p>}
      {data && data.length > 0 && (
        <div className="scroll">
          <table>
            <thead><tr><th>নাম</th><th>মোবাইল</th><th>Program</th><th>Branch</th><th className="num">মোট payable</th><th className="num">মোট জমা</th><th className="num">Due</th></tr></thead>
            <tbody>
              {data.map(s => (
                <tr key={s.id}>
                  <td><Link to={`/students/${s.id}`}>{s.name}</Link></td>
                  <td>{s.mobile}</td><td>{s.programName}</td><td>{s.branchName}</td>
                  <td className="num">{taka(s.totalPayable)}</td><td className="num">{taka(s.totalPaid)}</td>
                  <td className={'num ' + (s.due === 0 ? 'paid' : 'due')}>{s.due === 0 ? 'পরিশোধিত' : taka(s.due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
