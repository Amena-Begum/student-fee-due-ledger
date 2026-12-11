import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { dhakaDateTime, dhakaLocalToIso, isIntegerText, nowDhakaLocal, taka } from '../format'
import { ErrorBox, errText, useAction, useBranch, useLoad } from '../ui'
import { FeeTable } from './Admission'
import type { Payment } from '../types'

const uuid = () => (typeof globalThis.crypto?.randomUUID === 'function' ? crypto.randomUUID() : 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2))

function PayForm({ studentId, due, onDone }: { studentId: string; due: number; onDone: () => void }) {
  const { branch } = useBranch()
  const [amount, setAmount] = useState('')
  const [at, setAt] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<Payment | null>(null)
  const { busy, run } = useAction()
  // One idempotency key per distinct (amount, time, branch). A retry after a lost response is therefore
  // recognised by the server and cannot create a second payment; changing the input makes a new key.
  const keyRef = useRef({ sig: '', key: '' })
  const keyFor = (sig: string) => { if (keyRef.current.sig !== sig) keyRef.current = { sig, key: uuid() }; return keyRef.current.key }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      setError(null); setOk(null)
      if (!branch) return setError('আগে উপরের dropdown থেকে branch বাছুন।')
      if (!isIntegerText(amount) || Number(amount) <= 0) return setError('টাকার অঙ্ক ০-এর বেশি পূর্ণ সংখ্যা হতে হবে (যেমন 5000)।')
      if (Number(amount) > due) return setError(`বাকির (due) চেয়ে বেশি টাকা নেওয়া যাবে না। বর্তমান due ${taka(due)}।`)
      if (at && at > nowDhakaLocal()) return setError('টাকা নেওয়ার সময় ভবিষ্যতের হতে পারবে না।')
      const receivedAt = at ? dhakaLocalToIso(at) : undefined
      try {
        const p = await api.pay(studentId, { branchId: branch.id, amount: Number(amount), receivedAt }, keyFor(`${amount}|${receivedAt ?? ''}|${branch.id}`))
        setOk(p); setAmount(''); setAt(''); onDone()
      } catch (err) { setError(errText(err)); onDone() }
    })
  }
  if (due === 0) return <p className="alert ok">সব টাকা পরিশোধ হয়েছে। আর টাকা নেওয়ার প্রয়োজন নেই।</p>
  return (
    <form onSubmit={submit} className="grid">
      <label>অঙ্ক (৳)<input value={amount} onChange={e => setAmount(e.target.value)} inputMode="numeric" placeholder={`সর্বোচ্চ ${due}`} /></label>
      <label>টাকা নেওয়ার সময় (ঐচ্ছিক, বাংলাদেশ সময়)
        <input type="datetime-local" value={at} max={nowDhakaLocal()} onChange={e => setAt(e.target.value)} />
      </label>
      <div className="full">
        <button disabled={busy}>{busy ? 'প্রক্রিয়া হচ্ছে…' : 'টাকা নাও'}</button>
        <span className="muted"> Payment হবে <b>{branch?.name ?? '—'}</b> branch-এর নামে</span>
      </div>
      <div className="full"><ErrorBox error={error} />
        {ok && <div className="alert ok">টাকা নেওয়া হয়েছে: {taka(ok.amount)} · Receipt নম্বর <b>{ok.receiptNo}</b></div>}</div>
    </form>
  )
}

function PaymentRow({ p, onDone }: { p: Payment; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useAction()
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      setError(null)
      if (!reason.trim()) return setError('Reverse করার কারণ লিখতে হবে।')
      try { await api.reverse(p.id, reason.trim()); setOpen(false); setReason(''); onDone() } catch (err) { setError(errText(err)); onDone() }
    })
  }
  return (
    <tr className={p.reversed ? 'reversed' : ''}>
      <td className="mono">{p.receiptNo}</td>
      <td className="num">{taka(p.amount)}</td>
      <td>{dhakaDateTime(p.receivedAt)}</td>
      <td>{p.branchName}</td>
      <td>
        {p.reversed && p.reversal ? (
          <span><b>Reversed</b> · {dhakaDateTime(p.reversal.reversedAt)}<br /><span className="muted">কারণ: {p.reversal.reason}</span></span>
        ) : open ? (
          <form onSubmit={submit} className="reverse-form">
            <input value={reason} onChange={e => setReason(e.target.value)} placeholder="কারণ লিখুন (আবশ্যক)" aria-label="Reverse-এর কারণ" autoFocus />
            <button disabled={busy} className="danger">{busy ? '…' : 'নিশ্চিত করুন'}</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => { setOpen(false); setError(null) }}>বাতিল</button>
            <ErrorBox error={error} />
          </form>
        ) : (
          <button className="danger outline" onClick={() => setOpen(true)}>Reverse</button>
        )}
      </td>
    </tr>
  )
}

export default function StudentPage() {
  const { id } = useParams()
  const { data, error, loading, reload } = useLoad(() => api.student(id!), [id])
  if (loading && !data) return <p className="muted">লোড হচ্ছে…</p>
  if (!data) return <><ErrorBox error={error} onRetry={reload} /><Link to="/students">← তালিকায় ফিরুন</Link></>
  const s = data.student
  return (
    <>
      <p><Link to="/students">← Student তালিকা</Link></p>
      <ErrorBox error={error} onRetry={reload} />
      <section className="card">
        <h2>{s.name} <span className="muted">· {s.mobile}</span></h2>
        <p className="muted">{s.programName} · ভর্তি হয়েছে {s.branchName} branch-এ · {dhakaDateTime(s.enrolledAt)}</p>
        <FeeTable d={data} />
        <div className="totals">
          <div><span>মোট payable</span><b>{taka(s.totalPayable)}</b></div>
          <div><span>মোট জমা</span><b>{taka(s.totalPaid)}</b></div>
          <div className={s.due === 0 ? 'paid' : 'due'}><span>Due</span><b>{taka(s.due)}</b></div>
        </div>
      </section>
      <section className="card"><h2>টাকা নাও</h2><PayForm studentId={s.id} due={s.due} onDone={reload} /></section>
      <section className="card">
        <h2>Payment ও reversal</h2>
        {data.payments.length === 0 ? <p className="muted">এখনো কোনো payment নেই।</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Receipt</th><th className="num">অঙ্ক</th><th>সময় (বাংলাদেশ)</th><th>Branch</th><th>Reverse</th></tr></thead>
            <tbody>{data.payments.map(p => <PaymentRow key={p.id} p={p} onDone={reload} />)}</tbody>
          </table></div>
        )}
      </section>
    </>
  )
}
