import { useState } from 'react'
import { api } from '../api'
import { taka, isIntegerText } from '../format'
import { ErrorBox, errText, useAction, useBranch, useLoad } from '../ui'
import type { Program } from '../types'

function BranchForm() {
  const { branches, reload } = useBranch()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const { busy, run } = useAction()
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      setError(null); setOk(null)
      try { const b = await api.createBranch(name); setOk(`"${b.name}" branch তৈরি হয়েছে (receipt কোড ${b.code})।`); setName(''); reload() }
      catch (err) { setError(errText(err)) }
    })
  }
  return (
    <section className="card">
      <h2>Branch তৈরি</h2>
      <form onSubmit={submit} className="row">
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Branch-এর নাম" aria-label="Branch-এর নাম" />
        <button disabled={busy}>{busy ? 'সেভ হচ্ছে…' : 'তৈরি করুন'}</button>
      </form>
      <ErrorBox error={error} />
      {ok && <div className="alert ok">{ok}</div>}
      <ul className="plain">{branches.map(b => <li key={b.id}>{b.name} <span className="muted">· receipt কোড {b.code}</span></li>)}</ul>
    </section>
  )
}

function ProgramForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('')
  const [courses, setCourses] = useState([{ name: '', fee: '' }])
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const { busy, run } = useAction()
  const set = (i: number, k: 'name' | 'fee', v: string) => setCourses(cs => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)))
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      setError(null); setOk(null)
      if (courses.some(c => !isIntegerText(c.fee))) { setError('প্রতিটা course-এর fee পূর্ণ সংখ্যায় দিন (যেমন 12000)।'); return }
      try {
        const p = await api.createProgram(name, courses.map(c => ({ name: c.name, fee: Number(c.fee) })))
        setOk(`"${p.name}" program তৈরি হয়েছে।`); setName(''); setCourses([{ name: '', fee: '' }]); onCreated()
      } catch (err) { setError(errText(err)) }
    })
  }
  return (
    <section className="card">
      <h2>Program তৈরি (course সহ)</h2>
      <form onSubmit={submit}>
        <input value={name} onChange={e => setName(e.target.value)} placeholder='Program-এর নাম, যেমন "Web Development - Spring 2027 Batch"' aria-label="Program-এর নাম" className="wide" />
        {courses.map((c, i) => (
          <div className="row" key={i}>
            <input value={c.name} onChange={e => set(i, 'name', e.target.value)} placeholder="Course-এর নাম" aria-label={`Course ${i + 1} নাম`} />
            <input value={c.fee} onChange={e => set(i, 'fee', e.target.value)} placeholder="Fee (৳)" inputMode="numeric" aria-label={`Course ${i + 1} fee`} className="short" />
            {courses.length > 1 && <button type="button" className="secondary" onClick={() => setCourses(cs => cs.filter((_, j) => j !== i))}>মুছুন</button>}
          </div>
        ))}
        <div className="row">
          <button type="button" className="secondary" onClick={() => setCourses(cs => [...cs, { name: '', fee: '' }])}>+ আরেকটা course</button>
          <button disabled={busy}>{busy ? 'সেভ হচ্ছে…' : 'Program সেভ করুন'}</button>
        </div>
      </form>
      <ErrorBox error={error} />
      {ok && <div className="alert ok">{ok}</div>}
    </section>
  )
}

function CourseFeeRow({ course, onSaved }: { course: Program['courses'][number]; onSaved: () => void }) {
  const [fee, setFee] = useState(String(course.fee))
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  const { busy, run } = useAction()
  const save = () => run(async () => {
    setError(null); setOk(false)
    if (!isIntegerText(fee)) { setError('Fee পূর্ণ সংখ্যায় দিন।'); return }
    try { await api.setFee(course.id, Number(fee)); setOk(true); onSaved() } catch (e) { setError(errText(e)) }
  })
  return (
    <tr>
      <td>{course.name}</td>
      <td className="num">{taka(course.fee)}</td>
      <td>
        <div className="row tight">
          <input value={fee} onChange={e => { setFee(e.target.value); setOk(false) }} inputMode="numeric" className="short" aria-label={`${course.name} নতুন fee`} />
          <button disabled={busy || fee === String(course.fee)} onClick={save}>{busy ? '…' : 'Fee বদলান'}</button>
          {ok && <span className="muted">✓ সেভ হয়েছে</span>}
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
      <p className="note">নতুন fee শুধু ভবিষ্যতের ভর্তির জন্য প্রযোজ্য। আগে ভর্তি হওয়া student-দের fee, discount, payable ও due বদলায় না।</p>
      <BranchForm />
      <ProgramForm onCreated={programs.reload} />
      <section className="card">
        <h2>Program ও course fee</h2>
        <ErrorBox error={programs.error} onRetry={programs.reload} />
        {programs.loading && !programs.data && <p className="muted">লোড হচ্ছে…</p>}
        {programs.data?.length === 0 && <p className="muted">এখনো কোনো program নেই।</p>}
        {programs.data?.map(p => (
          <div key={p.id} className="program">
            <h3>{p.name}</h3>
            <table>
              <thead><tr><th>Course</th><th className="num">বর্তমান fee</th><th>নতুন fee</th></tr></thead>
              <tbody>{p.courses.map(c => <CourseFeeRow key={c.id + c.fee} course={c} onSaved={programs.reload} />)}</tbody>
            </table>
          </div>
        ))}
      </section>
    </>
  )
}
