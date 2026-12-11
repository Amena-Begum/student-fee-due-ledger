import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { discountSplit, taka } from '../format'
import { Empty, ErrorBox, errText, NeedBranch, Spinner, useAction, useBranch, useLoad, useToast } from '../ui'
import type { StudentDetail } from '../types'

export function FeeTable({ d }: { d: StudentDetail }) {
  return (
    <div className="scroll"><table className="stack-sm fee">
      <thead><tr><th>Course</th><th className="num">Fee</th><th className="num">Discount</th><th className="num">Payable</th></tr></thead>
      <tbody>
        {d.courses.map(c => <tr key={c.courseId}><td data-label="Course">{c.name}</td><td className="num" data-label="Fee">{taka(c.fee)}</td><td className="num" data-label="Discount">{taka(c.discount)}</td><td className="num" data-label="Payable">{taka(c.payable)}</td></tr>)}
      </tbody>
      <tfoot>
        <tr><th data-label="">মোট</th><th className="num" data-label="Fee">{taka(d.student.totalFee)}</th><th className="num" data-label="Discount">{taka(d.student.totalDiscount)} <small>({d.student.discountPercent}%)</small></th><th className="num" data-label="Payable">{taka(d.student.totalPayable)}</th></tr>
      </tfoot>
    </table></div>
  )
}

function Form() {
  const { branch } = useBranch()
  const toast = useToast()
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
  // a validation message belongs to the input it was about: once the cashier edits anything, clear it
  useEffect(() => { setError(null) }, [name, mobile, programId, picked, discount])

  const preview = useMemo(() => {
    if (!program || picked.length === 0) return null
    const chosen = program.courses.filter(c => picked.includes(c.id))
    const split = discountSplit(chosen.map(c => c.fee), discount)
    const fee = chosen.reduce((a, c) => a + c.fee, 0)
    return split ? { fee, discount: split.total, payable: fee - split.total } : null
  }, [program, picked, discount])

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
        setSaved(d); toast(`${d.student.name} ভর্তি হয়েছে। Payable ${taka(d.student.totalPayable)}`)
        setName(''); setMobile(''); setPicked([]); setDiscount('0')
      } catch (err) { setError(errText(err)) }
    })
  }

  return (
    <>
      <section className="card">
        <div className="card-h"><h2>নতুন ভর্তি</h2><span className="pill">{branch?.name}</span></div>
        <ErrorBox error={programs.error} onRetry={programs.reload} />
        {programs.loading && !programs.data && <Spinner />}
        {programs.data?.length === 0 && <Empty title="কোনো program নেই" hint='আগে "Setup (admin)" থেকে program তৈরি করুন।' />}
        {programs.data && programs.data.length > 0 && (
          <form onSubmit={submit} className="grid">
            <label className="field">Student-এর নাম<input value={name} onChange={e => setName(e.target.value)} autoComplete="off" /></label>
            <label className="field">মোবাইল<input value={mobile} onChange={e => setMobile(e.target.value)} inputMode="tel" placeholder="01XXXXXXXXX" autoComplete="off" /></label>
            <label className="field">Program
              <select value={programId} onChange={e => { setProgramId(e.target.value); setPicked([]) }}>
                <option value="">— বাছুন —</option>
                {programs.data.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="field">Discount %<div className="money-in suffix"><input value={discount} onChange={e => setDiscount(e.target.value)} inputMode="decimal" /><span>%</span></div></label>
            {program && (
              <fieldset className="full courses">
                <legend>Course (এক বা একাধিক)</legend>
                {program.courses.map(c => (
                  <label key={c.id} className={'course-pick' + (picked.includes(c.id) ? ' on' : '')}>
                    <input type="checkbox" checked={picked.includes(c.id)} onChange={e => setPicked(p => (e.target.checked ? [...p, c.id] : p.filter(x => x !== c.id)))} />
                    <span>{c.name}</span><b>{taka(c.fee)}</b>
                  </label>
                ))}
              </fieldset>
            )}
            {preview && (
              <div className="full preview" aria-live="polite">
                <div><span>মোট fee</span><b>{taka(preview.fee)}</b></div>
                <div><span>Discount</span><b>− {taka(preview.discount)}</b></div>
                <div className="hl"><span>Payable</span><b>{taka(preview.payable)}</b></div>
              </div>
            )}
            <div className="full"><button className="btn lg" disabled={busy}>{busy ? 'সেভ হচ্ছে…' : 'ভর্তি করুন'}</button></div>
          </form>
        )}
        <ErrorBox error={error} />
      </section>
      {saved && (
        <section className="card success">
          <div className="card-h"><h2>✓ ভর্তি সম্পন্ন: {saved.student.name}</h2><span className="muted">{saved.student.mobile}</span></div>
          <FeeTable d={saved} />
          <div className="actions"><Link className="btn" to={`/students/${saved.student.id}`}>টাকা নিতে student-এর পাতায় যান →</Link></div>
        </section>
      )}
    </>
  )
}

export default function Admission() { return <NeedBranch><Form /></NeedBranch> }
