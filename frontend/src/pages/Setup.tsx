import { useState } from 'react'
import { api } from '../api'
import { taka, isIntegerText } from '../format'
import { Empty, ErrorBox, errText, Spinner, useAction, useBranch, useLoad, useToast } from '../ui'
import type { Program } from '../types'

function BranchForm() {
  const { branches, reload } = useBranch()
  const toast = useToast()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useAction()
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      setError(null)
      try { const b = await api.createBranch(name); toast(`"${b.name}" branch তৈরি হয়েছে (receipt কোড ${b.code})`); setName(''); reload() }
      catch (err) { setError(errText(err)) }
    })
  }
  return (
    <section className="card">
      <h2>Branch</h2>
      <form onSubmit={submit} className="inline-form">
        <input value={name} onChange={e => setName(e.target.value)} placeholder="নতুন branch-এর নাম, যেমন Mirpur" aria-label="Branch-এর নাম" />
        <button className="btn" disabled={busy}>{busy ? 'সেভ হচ্ছে…' : '+ Branch তৈরি'}</button>
      </form>
      <ErrorBox error={error} />
      {branches.length === 0 ? <Empty title="এখনো কোনো branch নেই" hint="উপরের ঘরে নাম লিখে তৈরি করুন।" /> : (
        <ul className="chips">{branches.map(b => <li key={b.id}><b>{b.name}</b><span>receipt কোড {b.code}</span></li>)}</ul>
      )}
    </section>
  )
}

function ProgramForm({ onCreated }: { onCreated: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [courses, setCourses] = useState([{ name: '', fee: '' }])
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useAction()
  const set = (i: number, k: 'name' | 'fee', v: string) => setCourses(cs => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)))
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      setError(null)
      if (courses.some(c => !isIntegerText(c.fee))) { setError('প্রতিটা course-এর fee পূর্ণ সংখ্যায় দিন (যেমন 12000)।'); return }
      try {
        const p = await api.createProgram(name, courses.map(c => ({ name: c.name, fee: Number(c.fee) })))
        toast(`"${p.name}" program তৈরি হয়েছে`); setName(''); setCourses([{ name: '', fee: '' }]); onCreated()
      } catch (err) { setError(errText(err)) }
    })
  }
  return (
    <section className="card">
      <h2>নতুন program (course সহ)</h2>
      <form onSubmit={submit} className="stack">
        <label className="field">Program-এর নাম
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Web Development - Spring 2027 Batch" />
        </label>
        <div className="course-rows">
          {courses.map((c, i) => (
            <div className="course-row" key={i}>
              <input value={c.name} onChange={e => set(i, 'name', e.target.value)} placeholder="Course, যেমন Frontend" aria-label={`Course ${i + 1} নাম`} />
              <div className="money-in"><span>৳</span><input value={c.fee} onChange={e => set(i, 'fee', e.target.value)} placeholder="Fee" inputMode="numeric" aria-label={`Course ${i + 1} fee`} /></div>
              {courses.length > 1 && <button type="button" className="btn ghost sm" aria-label="Course সরান" onClick={() => setCourses(cs => cs.filter((_, j) => j !== i))}>✕</button>}
            </div>
          ))}
        </div>
        <div className="actions">
          <button type="button" className="btn secondary" onClick={() => setCourses(cs => [...cs, { name: '', fee: '' }])}>+ আরেকটা course</button>
          <button className="btn" disabled={busy}>{busy ? 'সেভ হচ্ছে…' : 'Program সেভ করুন'}</button>
        </div>
      </form>
      <ErrorBox error={error} />
    </section>
  )
}

function CourseFeeRow({ course, onSaved }: { course: Program['courses'][number]; onSaved: () => void }) {
  const toast = useToast()
  const [fee, setFee] = useState(String(course.fee))
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useAction()
  const save = () => run(async () => {
    setError(null)
    if (!isIntegerText(fee)) { setError('Fee পূর্ণ সংখ্যায় দিন।'); return }
    try { await api.setFee(course.id, Number(fee)); toast(`${course.name}: fee এখন ${taka(Number(fee))}`); onSaved() } catch (e) { setError(errText(e)) }
  })
  return (
    <tr>
      <td data-label="Course">{course.name}</td>
      <td className="num" data-label="বর্তমান fee">{taka(course.fee)}</td>
      <td data-label="নতুন fee">
        <div className="inline-form tight">
          <div className="money-in"><span>৳</span><input value={fee} onChange={e => setFee(e.target.value)} onKeyDown={e => e.key === 'Enter' && save()} inputMode="numeric" aria-label={`${course.name} নতুন fee`} /></div>
          <button className="btn sm" disabled={busy || fee === String(course.fee)} onClick={save}>{busy ? '…' : 'Fee বদলান'}</button>
        </div>
        {error && <div className="inline-error">{error}</div>}
      </td>
    </tr>
  )
}

export default function Setup() {
  const programs = useLoad(() => api.programs(), [])
  return (
    <>
      <div className="note">নতুন fee শুধু ভবিষ্যতের ভর্তির জন্য প্রযোজ্য। আগে ভর্তি হওয়া student-দের fee, discount, payable ও due বদলায় না।</div>
      <div className="two">
        <BranchForm />
        <ProgramForm onCreated={programs.reload} />
      </div>
      <section className="card">
        <h2>Program ও course fee</h2>
        <ErrorBox error={programs.error} onRetry={programs.reload} />
        {programs.loading && !programs.data && <Spinner />}
        {programs.data?.length === 0 && <Empty title="এখনো কোনো program নেই" hint="উপরের ফর্ম থেকে program তৈরি করুন।" />}
        {programs.data?.map(p => (
          <div key={p.id} className="program">
            <h3>{p.name}</h3>
            <div className="scroll"><table className="stack-sm">
              <thead><tr><th>Course</th><th className="num">বর্তমান fee</th><th>নতুন fee</th></tr></thead>
              <tbody>{p.courses.map(c => <CourseFeeRow key={c.id + c.fee} course={c} onSaved={programs.reload} />)}</tbody>
            </table></div>
          </div>
        ))}
      </section>
    </>
  )
}
