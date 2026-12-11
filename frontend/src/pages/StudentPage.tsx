import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, ApiError } from '../api'
import { dhakaDateTime, dhakaLocalToIso, isIntegerText, nowDhakaLocal, taka } from '../format'
import { Empty, ErrorBox, errText, Spinner, useAction, useBranch, useLoad, useToast } from '../ui'
import { FeeTable } from './Admission'
import type { Payment, StudentDetail } from '../types'

const uuid = () => (typeof globalThis.crypto?.randomUUID === 'function' ? crypto.randomUUID() : 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2))

function PayForm({ studentId, due, onDone }: { studentId: string; due: number; onDone: () => void }) {
  const { branch } = useBranch()
  const toast = useToast()
  const [amount, setAmount] = useState('')
  const [at, setAt] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useAction()
  // One idempotency key per distinct (amount, time, branch): a retry after a lost response is recognised by the
  // server and cannot create a second payment; changing the input makes a new key.
  const keyRef = useRef({ sig: '', key: '' })
  const keyFor = (sig: string) => { if (keyRef.current.sig !== sig) keyRef.current = { sig, key: uuid() }; return keyRef.current.key }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      setError(null)
      if (!branch) return setError('আগে উপরের dropdown থেকে আপনার branch বাছুন।')
      if (!isIntegerText(amount) || Number(amount) <= 0) return setError('টাকার অঙ্ক ০-এর বেশি পূর্ণ সংখ্যা হতে হবে (যেমন 5000)।')
      if (Number(amount) > due) return setError(`বাকির (due) চেয়ে বেশি টাকা নেওয়া যাবে না। বর্তমান due ${taka(due)}।`)
      if (at && at > nowDhakaLocal()) return setError('টাকা নেওয়ার সময় ভবিষ্যতের হতে পারবে না।')
      const receivedAt = at ? dhakaLocalToIso(at) : undefined
      try {
        const p = await api.pay(studentId, { branchId: branch.id, amount: Number(amount), receivedAt }, keyFor(`${amount}|${receivedAt ?? ''}|${branch.id}`))
        keyRef.current = { sig: '', key: '' }   // finished: the next payment (even the same amount) is a NEW payment
        toast(`${taka(p.amount)} নেওয়া হয়েছে · Receipt ${p.receiptNo}`)
        setAmount(''); setAt(''); onDone()
      } catch (err) {
        // keep the key only when the outcome is unknown (network / 5xx) so a retry cannot double-charge;
        // a definite refusal (4xx) means nothing was saved, so the next try gets a fresh key.
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) keyRef.current = { sig: '', key: '' }
        setError(errText(err)); onDone()
      }
    })
  }
  if (due === 0) return <div className="alert ok"><span className="alert-ico" aria-hidden>✓</span>সব টাকা পরিশোধ হয়েছে। আর টাকা নেওয়ার প্রয়োজন নেই।</div>
  return (
    <form onSubmit={submit} className="grid">
      <label className="field">অঙ্ক
        <div className="money-in big"><span>৳</span><input value={amount} onChange={e => setAmount(e.target.value)} inputMode="numeric" placeholder={`সর্বোচ্চ ${due.toLocaleString('en-US')}`} autoComplete="off" autoFocus /></div>
        <div className="quick">
          <button type="button" className="btn ghost sm" onClick={() => setAmount(String(due))}>পুরো due ({taka(due)})</button>
          {due >= 2 && <button type="button" className="btn ghost sm" onClick={() => setAmount(String(Math.ceil(due / 2)))}>অর্ধেক</button>}
        </div>
      </label>
      <label className="field"><span>টাকা নেওয়ার সময় <small className="muted">(ঐচ্ছিক · বাংলাদেশ সময়)</small></span>
        <input type="datetime-local" value={at} max={nowDhakaLocal()} onChange={e => setAt(e.target.value)} />
      </label>
      <div className="full actions">
        <button className="btn lg" disabled={busy}>{busy ? 'প্রক্রিয়া হচ্ছে…' : 'টাকা নাও'}</button>
        <span className="muted">Payment হবে <b>{branch?.name ?? '—'}</b> branch-এর নামে</span>
      </div>
      <div className="full"><ErrorBox error={error} /></div>
    </form>
  )
}

function ReceiptModal({ p, d, onClose }: { p: Payment; d: StudentDetail; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    box.current?.querySelector<HTMLElement>('button')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'Tab') { // keep focus inside the dialog
        const els = box.current?.querySelectorAll<HTMLElement>('button'); if (!els?.length) return
        const first = els[0], last = els[els.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); prev?.focus() }
  }, [onClose])
  return (
    <div className="modal-bg" onClick={onClose} role="dialog" aria-modal="true" aria-label="Receipt">
      <div className="receipt" ref={box} onClick={e => e.stopPropagation()}>
        <div className="r-inst">Student Fee ও Due Ledger</div>
        <h3>Payment Receipt</h3>
        {p.reversed && <div className="r-void">REVERSED — এই payment বাতিল{p.reversal ? ` (${dhakaDateTime(p.reversal.reversedAt)}: ${p.reversal.reason})` : ''}</div>}
        <div className="r-no">{p.receiptNo}</div>
        <dl>
          <dt>Student</dt><dd>{d.student.name} ({d.student.mobile})</dd>
          <dt>Program</dt><dd>{d.student.programName}</dd>
          <dt>Branch</dt><dd>{p.branchName}</dd>
          <dt>সময়</dt><dd>{dhakaDateTime(p.receivedAt)} (বাংলাদেশ)</dd>
          <dt>অঙ্ক</dt><dd className="r-amt">{taka(p.amount)}</dd>
        </dl>
        <div className="actions no-print"><button className="btn" onClick={() => window.print()}>প্রিন্ট</button><button className="btn secondary" onClick={onClose}>বন্ধ</button></div>
      </div>
    </div>
  )
}

function PaymentRow({ p, onDone, onReceipt }: { p: Payment; onDone: () => void; onReceipt: () => void }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useAction()
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      setError(null)
      if (!reason.trim()) return setError('Reverse করার কারণ লিখতে হবে।')
      try { await api.reverse(p.id, reason.trim()); toast(`Receipt ${p.receiptNo} reverse হয়েছে`); setOpen(false); setReason(''); onDone() } catch (err) { setError(errText(err)); onDone() }
    })
  }
  return (
    <tr className={p.reversed ? 'reversed' : ''}>
      <td className="mono" data-label="Receipt">{p.receiptNo}</td>
      <td className="num" data-label="অঙ্ক">{taka(p.amount)}</td>
      <td data-label="সময়">{dhakaDateTime(p.receivedAt)}</td>
      <td data-label="Branch">{p.branchName}</td>
      <td data-label="অবস্থা">
        {p.reversed && p.reversal ? (
          <div><span className="badge bad">Reversed</span> <span className="muted sm">{dhakaDateTime(p.reversal.reversedAt)}</span><div className="muted sm">কারণ: {p.reversal.reason}</div><button className="btn ghost sm" onClick={onReceipt}>রশিদ (audit)</button></div>
        ) : open ? (
          <form onSubmit={submit} className="reverse-form">
            <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reverse-এর কারণ (আবশ্যক)" aria-label="Reverse-এর কারণ" autoFocus />
            <button className="btn danger sm" disabled={busy}>{busy ? '…' : 'নিশ্চিত Reverse'}</button>
            <button type="button" className="btn secondary sm" disabled={busy} onClick={() => { setOpen(false); setError(null) }}>বাতিল</button>
            <ErrorBox error={error} />
          </form>
        ) : (
          <div className="row-actions">
            <button className="btn ghost sm" onClick={onReceipt}>রশিদ</button>
            <button className="btn danger-o sm" onClick={() => setOpen(true)}>Reverse</button>
          </div>
        )}
      </td>
    </tr>
  )
}

export default function StudentPage() {
  const { id } = useParams()
  const { data, error, loading, reload } = useLoad(() => api.student(id!), [id])
  const [receipt, setReceipt] = useState<Payment | null>(null)
  if (loading && !data) return <Spinner />
  if (!data) return <><ErrorBox error={error} onRetry={reload} /><Link to="/students">← তালিকায় ফিরুন</Link></>
  const s = data.student
  const pct = s.totalPayable === 0 ? 100 : Math.min(100, Math.floor((s.totalPaid / s.totalPayable) * 100))
  return (
    <>
      <p className="crumb"><Link to="/students">← Student তালিকা</Link></p>
      <ErrorBox error={error} onRetry={reload} />
      <section className="card hero">
        <div className="card-h">
          <div><h2>{s.name}</h2><div className="muted">{s.mobile} · {s.programName}</div><div className="muted sm">ভর্তি: {s.branchName} branch · {dhakaDateTime(s.enrolledAt)}</div></div>
          {s.due === 0 ? <span className="badge ok lg">পরিশোধিত</span> : <span className="badge bad lg">বাকি আছে</span>}
        </div>
        <div className="stats">
          <div><span>মোট payable</span><b>{taka(s.totalPayable)}</b></div>
          <div><span>মোট জমা</span><b className="ok-t">{taka(s.totalPaid)}</b></div>
          <div className="hl"><span>Due</span><b className={s.due === 0 ? 'ok-t' : 'bad-t'}>{taka(s.due)}</b></div>
        </div>
        <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="পরিশোধের অগ্রগতি"><i style={{ width: pct + '%' }} /></div>
        <div className="muted sm">{pct}% পরিশোধিত</div>
        <h3>Course-wise হিসাব</h3>
        <FeeTable d={data} />
      </section>
      <section className="card"><h2>টাকা নাও</h2><PayForm studentId={s.id} due={s.due} onDone={reload} /></section>
      <section className="card">
        <h2>Payment ও reversal</h2>
        {data.payments.length === 0 ? <Empty title="এখনো কোনো payment নেই" /> : (
          <div className="scroll"><table className="stack-sm">
            <thead><tr><th>Receipt</th><th className="num">অঙ্ক</th><th>সময় (বাংলাদেশ)</th><th>Branch</th><th>অবস্থা / Reverse</th></tr></thead>
            <tbody>{data.payments.map(p => <PaymentRow key={p.id} p={p} onDone={reload} onReceipt={() => setReceipt(p)} />)}</tbody>
          </table></div>
        )}
      </section>
      {receipt && <ReceiptModal p={receipt} d={data} onClose={() => setReceipt(null)} />}
    </>
  )
}
