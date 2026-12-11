import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { taka } from '../format'
import { ErrorBox, errText, NeedBranch, useAction, useBranch, useLoad } from '../ui'
import type { StudentDetail } from '../types'

export function FeeTable({ d }: { d: StudentDetail }) {
  return (
    <table>
      <thead><tr><th>Course</th><th className="num">Fee</th><th className="num">Discount</th><th className="num">Payable</th></tr></thead>
      <tbody>
        {d.courses.map(c => <tr key={c.courseId}><td>{c.name}</td><td className="num">{taka(c.fee)}</td><td className="num">{taka(c.discount)}</td><td className="num">{taka(c.payable)}</td></tr>)}
      </tbody>
      <tfoot>
        <tr><th>মোট</th><th className="num">{taka(d.student.totalFee)}</th><th className="num">{taka(d.student.totalDiscount)} ({d.student.discountPercent}%)</th><th className="num">{taka(d.student.totalPayable)}</th></tr>
      </tfoot>
    </table>
  )
}

function Form() {
  const { branch } = useBranch()
  const programs = useLoad(() => api.programs(), [])
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [programId, setProgramId] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [discount, setDiscount] = useState('0')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<StudentDetail | null>(null)
  const { busy, run } = useAction()
  const program = programs.data?.find(p => p.id === programId)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      setError(null); setSaved(null)
      if (!name.trim()) return setError('Student-এর নাম দিন।')
      if (!mobile.trim()) return setError('মোবাইল নম্বর দিন।')
      if (!programId) return setError('একটা program বেছে নিন।')
      if (picked.length === 0) return setError('অন্তত একটা course বেছে নিন।')
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(discount.trim()) || Number(discount) > 100) return setError('Discount ০ থেকে ১০০-এর মধ্যে হতে হবে (দশমিকের পর সর্বোচ্চ ২ ঘর)।')
      try {
        const d = await api.enroll({ name, mobile, branchId: branch!.id, programId, courseIds: picked, discountPercent: Number(discount) })
        setSaved(d); setName(''); setMobile(''); setPicked([]); setDiscount('0')
      } catch (err) { setError(errText(err)) }
    })
  }

  return (
    <>
      <section className="card">
        <h2>নতুন ভর্তি <span className="muted">· {branch?.name} branch</span></h2>
        <ErrorBox error={programs.error} onRetry={programs.reload} />
        {programs.data?.length === 0 && <div className="alert warn">কোনো program নেই। আগে "Setup" থেকে program তৈরি করুন।</div>}
        <form onSubmit={submit} className="grid">
          <label>Student-এর নাম<input value={name} onChange={e => setName(e.target.value)} /></label>
          <label>মোবাইল<input value={mobile} onChange={e => setMobile(e.target.value)} inputMode="tel" placeholder="01XXXXXXXXX" /></label>
          <label>Program
            <select value={programId} onChange={e => { setProgramId(e.target.value); setPicked([]) }}>
              <option value="">— বাছুন —</option>
              {programs.data?.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>Discount %<input value={discount} onChange={e => setDiscount(e.target.value)} inputMode="decimal" /></label>
          {program && (
            <fieldset className="full">
              <legend>Course (এক বা একাধিক)</legend>
              {program.courses.map(c => (
                <label key={c.id} className="check">
                  <input type="checkbox" checked={picked.includes(c.id)} onChange={e => setPicked(p => (e.target.checked ? [...p, c.id] : p.filter(x => x !== c.id)))} />
                  {c.name} <span className="muted">— {taka(c.fee)}</span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="full"><button disabled={busy}>{busy ? 'সেভ হচ্ছে…' : 'ভর্তি করুন'}</button></div>
        </form>
        <ErrorBox error={error} />
      </section>
      {saved && (
        <section className="card">
          <div className="alert ok">ভর্তি সম্পন্ন হয়েছে: <b>{saved.student.name}</b> ({saved.student.mobile})</div>
          <FeeTable d={saved} />
          <p>Payable: <b>{taka(saved.student.totalPayable)}</b> · <Link to={`/students/${saved.student.id}`}>টাকা নিতে student-এর পাতায় যান →</Link></p>
        </section>
      )}
    </>
  )
}

export default function Admission() { return <NeedBranch><Form /></NeedBranch> }
