import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { dhakaTime, taka, todayDhaka } from '../format'
import { ErrorBox, NeedBranch, useBranch, useLoad } from '../ui'

function Report() {
  const { branch } = useBranch()
  const [date, setDate] = useState(todayDhaka())
  const { data, error, loading, reload } = useLoad(() => api.collections(branch!.id, date), [branch!.id, date])
  return (
    <section className="card">
      <h2>দৈনিক collection <span className="muted">· {branch!.name}</span></h2>
      <label className="inline">তারিখ (বাংলাদেশ)<input type="date" value={date} max={todayDhaka()} onChange={e => e.target.value && setDate(e.target.value)} /></label>
      <button className="secondary" onClick={reload}>রিফ্রেশ</button>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <p className="muted">লোড হচ্ছে…</p>}
      {data && (
        <>
          <div className="totals">
            <div><span>Payment ({data.paymentsCount}টি)</span><b>{taka(data.paymentsTotal)}</b></div>
            <div><span>Reversal ({data.reversalsCount}টি)</span><b>− {taka(data.reversalsTotal)}</b></div>
            <div className="paid"><span>ক্যাশ (net)</span><b>{taka(data.netTotal)}</b></div>
          </div>
          <h3>Payment</h3>
          {data.payments.length === 0 ? <p className="muted">এই দিনে কোনো payment নেই।</p> : (
            <div className="scroll"><table>
              <thead><tr><th>সময়</th><th>Receipt</th><th>Student</th><th className="num">অঙ্ক</th></tr></thead>
              <tbody>{data.payments.map(p => <tr key={p.id}><td>{dhakaTime(p.receivedAt)}</td><td className="mono">{p.receiptNo}</td><td><Link to={`/students/${p.studentId}`}>{p.studentName}</Link></td><td className="num">{taka(p.amount)}</td></tr>)}</tbody>
            </table></div>
          )}
          <h3>Reversal (এই দিনে reverse করা)</h3>
          {data.reversals.length === 0 ? <p className="muted">এই দিনে কোনো reversal নেই।</p> : (
            <div className="scroll"><table>
              <thead><tr><th>সময়</th><th>Receipt</th><th>Student</th><th className="num">অঙ্ক</th><th>কারণ</th></tr></thead>
              <tbody>{data.reversals.map(r => <tr key={r.id}><td>{dhakaTime(r.reversedAt)}</td><td className="mono">{r.receiptNo}</td><td><Link to={`/students/${r.studentId}`}>{r.studentName}</Link></td><td className="num">− {taka(r.amount)}</td><td>{r.reason}</td></tr>)}</tbody>
            </table></div>
          )}
        </>
      )}
    </section>
  )
}

function DueReport() {
  const { branch } = useBranch()
  const { data, error, reload } = useLoad(() => api.dueReport(branch!.id), [branch!.id])
  return (
    <section className="card">
      <h2>Branch-এর due report <span className="muted">· {branch!.name} branch-এ ভর্তি student</span></h2>
      <ErrorBox error={error} onRetry={reload} />
      {data && (data.programs.length === 0 ? <p className="muted">এই branch-এ এখনো কেউ ভর্তি হয়নি।</p> : (
        <div className="scroll"><table>
          <thead><tr><th>Program</th><th className="num">Student</th><th className="num">Payable</th><th className="num">জমা</th><th className="num">Due</th></tr></thead>
          <tbody>{data.programs.map(p => <tr key={p.programId}><td>{p.programName}</td><td className="num">{p.studentCount}</td><td className="num">{taka(p.totalPayable)}</td><td className="num">{taka(p.totalPaid)}</td><td className="num due">{taka(p.totalDue)}</td></tr>)}</tbody>
          <tfoot><tr><th>মোট</th><th className="num">{data.studentCount}</th><th className="num">{taka(data.totalPayable)}</th><th className="num">{taka(data.totalPaid)}</th><th className="num">{taka(data.totalDue)}</th></tr></tfoot>
        </table></div>
      ))}
    </section>
  )
}

export default function Collections() { return <NeedBranch><Report /><DueReport /></NeedBranch> }
