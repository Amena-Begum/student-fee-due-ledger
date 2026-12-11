import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { dhakaTime, taka, todayDhaka } from '../format'
import { Empty, ErrorBox, NeedBranch, Spinner, useBranch, useLoad } from '../ui'

function shift(date: string, days: number) {
  const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10)
}

function longDate(d: string) { return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d + 'T00:00:00Z')) }

function Report() {
  const { branch } = useBranch()
  const [date, setDate] = useState(todayDhaka())
  const today = todayDhaka()
  const { data, error, loading, reload } = useLoad(() => api.collections(branch!.id, date), [branch!.id, date])
  return (
    <section className="card">
      <div className="card-h"><h2>দৈনিক collection</h2><span className="pill">{branch!.name}</span></div>
      <div className="toolbar">
        <button className="btn secondary sm" onClick={() => setDate(d => shift(d, -1))} aria-label="আগের দিন">◀</button>
        <input type="date" value={date} max={today} onChange={e => e.target.value && setDate(e.target.value)} aria-label="তারিখ" />
        <button className="btn secondary sm" disabled={date >= today} onClick={() => setDate(d => shift(d, 1))} aria-label="পরের দিন">▶</button>
        <button className="btn ghost sm" onClick={() => setDate(today)} disabled={date === today}>আজ</button>
        <button className="btn ghost sm" onClick={reload}>↻ রিফ্রেশ</button>
        <button className="btn secondary sm" onClick={() => window.print()}>🖨 প্রিন্ট</button>
        <span className="muted sm"><b>{longDate(date)}</b> · বাংলাদেশ সময়ের দিন</span>
      </div>
      <div className="print-head"><b>{branch!.name} branch · দৈনিক collection · {longDate(date)}</b> (বাংলাদেশ সময়)</div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Spinner />}
      {data && (
        <>
          <div className="stats">
            <div><span>Payment ({data.paymentsCount}টি)</span><b>{taka(data.paymentsTotal)}</b></div>
            <div><span>Reversal ({data.reversalsCount}টি)</span><b className="bad-t">− {taka(data.reversalsTotal)}</b></div>
            <div className="hl"><span>ক্যাশ মেলাতে (net)</span><b className="ok-t">{taka(data.netTotal)}</b></div>
          </div>
          <h3>Payment</h3>
          {data.payments.length === 0 ? <Empty title="এই দিনে কোনো payment নেই" /> : (
            <div className="scroll"><table className="stack-sm">
              <thead><tr><th>সময়</th><th>Receipt</th><th>Student</th><th className="num">অঙ্ক</th></tr></thead>
              <tbody>{data.payments.map(p => <tr key={p.id}><td data-label="সময়">{dhakaTime(p.receivedAt)}</td><td className="mono" data-label="Receipt">{p.receiptNo}</td><td data-label="Student"><Link to={`/students/${p.studentId}`}>{p.studentName}</Link></td><td className="num" data-label="অঙ্ক">{taka(p.amount)}</td></tr>)}</tbody>
            </table></div>
          )}
          <h3>Reversal (এই দিনে reverse করা)</h3>
          {data.reversals.length === 0 ? <Empty title="এই দিনে কোনো reversal নেই" /> : (
            <div className="scroll"><table className="stack-sm">
              <thead><tr><th>সময়</th><th>Receipt</th><th>Student</th><th className="num">অঙ্ক</th><th>কারণ</th></tr></thead>
              <tbody>{data.reversals.map(r => <tr key={r.id}><td data-label="সময়">{dhakaTime(r.reversedAt)}</td><td className="mono" data-label="Receipt">{r.receiptNo}</td><td data-label="Student"><Link to={`/students/${r.studentId}`}>{r.studentName}</Link></td><td className="num" data-label="অঙ্ক">− {taka(r.amount)}</td><td data-label="কারণ">{r.reason}</td></tr>)}</tbody>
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
      <div className="card-h"><h2>Branch-এর due report</h2><span className="muted sm">{branch!.name} branch-এ ভর্তি student, program অনুযায়ী</span></div>
      <ErrorBox error={error} onRetry={reload} />
      {data && (data.programs.length === 0 ? <Empty title="এই branch-এ এখনো কেউ ভর্তি হয়নি" /> : (
        <div className="scroll"><table className="stack-sm">
          <thead><tr><th>Program</th><th className="num">Student</th><th className="num">Payable</th><th className="num">জমা</th><th className="num">Due</th></tr></thead>
          <tbody>{data.programs.map(p => <tr key={p.programId}><td data-label="Program">{p.programName}</td><td className="num" data-label="Student">{p.studentCount}</td><td className="num" data-label="Payable">{taka(p.totalPayable)}</td><td className="num" data-label="জমা">{taka(p.totalPaid)}</td><td className="num bad-t" data-label="Due">{taka(p.totalDue)}</td></tr>)}</tbody>
          <tfoot><tr><th>মোট</th><th className="num">{data.studentCount}</th><th className="num">{taka(data.totalPayable)}</th><th className="num">{taka(data.totalPaid)}</th><th className="num">{taka(data.totalDue)}</th></tr></tfoot>
        </table></div>
      ))}
    </section>
  )
}

export default function Collections() { return <NeedBranch><Report /><DueReport /></NeedBranch> }
