import { Component, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError } from './api'
import type { Branch } from './types'

export function errText(e: unknown): string {
  if (e instanceof ApiError) return e.message
  return 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।'
}

export function ErrorBox({ error, onRetry }: { error: string | null; onRetry?: () => void }) {
  if (!error) return null
  return (
    <div className="alert error" role="alert">
      <span className="alert-ico" aria-hidden>!</span>
      <span className="grow">{error}</span>
      {onRetry && <button className="btn ghost sm" onClick={onRetry}>আবার চেষ্টা করুন</button>}
    </div>
  )
}

/** Last line of defence: a render crash shows a message and a reload button, never a blank page. */
export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="wrap"><div className="alert error" role="alert">
        <span className="alert-ico" aria-hidden>!</span>
        <span className="grow">পাতাটি দেখাতে সমস্যা হয়েছে। পাতা রিলোড করে আবার চেষ্টা করুন।</span>
        <button className="btn sm" onClick={() => location.reload()}>রিলোড</button>
      </div></div>
    )
  }
}

/** A second click is ignored even before React re-renders, because the lock is a ref. */
export function useAction() {
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (lock.current) return undefined
    lock.current = true; setBusy(true)
    try { return await fn() } finally { lock.current = false; setBusy(false) }
  }, [])
  return { busy, run }
}

export function useLoad<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    setLoading(true)
    loader().then(d => { if (alive) { setData(d); setError(null) } })
      .catch(e => { if (alive) setError(errText(e)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  return { data, error, loading, reload: () => setTick(t => t + 1), setData }
}

export function Spinner({ label = 'লোড হচ্ছে…' }: { label?: string }) {
  return <div className="loading" role="status"><span className="spin" />{label}</div>
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return <div className="empty"><div className="empty-t">{title}</div>{hint && <div className="muted">{hint}</div>}</div>
}

// ---- toasts ----
type Toast = { id: number; kind: 'ok' | 'err'; text: string }
const ToastCtx = createContext<(text: string, kind?: 'ok' | 'err') => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const push = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random()
    setItems(x => [...x, { id, kind, text }])
    setTimeout(() => setItems(x => x.filter(t => t.id !== id)), 5000)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map(t => <div key={t.id} className={'toast ' + t.kind}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  )
}

// ---- branch selection ----
interface BranchCtx { branches: Branch[]; branch: Branch | null; select: (id: string) => void; reload: () => void; error: string | null; loading: boolean }
const Ctx = createContext<BranchCtx>(null as never)
export const useBranch = () => useContext(Ctx)

export function BranchProvider({ children }: { children: ReactNode }) {
  const { data, error, loading, reload } = useLoad(() => api.branches(), [])
  const [id, setId] = useState(() => localStorage.getItem('branchId') ?? '')
  const branches = data ?? []
  const branch = branches.find(b => b.id === id) ?? null
  const select = (v: string) => { setId(v); localStorage.setItem('branchId', v) }
  return <Ctx.Provider value={{ branches, branch, select, reload, error, loading }}>{children}</Ctx.Provider>
}

export function NeedBranch({ children }: { children: ReactNode }) {
  const { branch, branches, loading } = useBranch()
  if (loading && branches.length === 0) return <Spinner />
  if (!branch)
    return (
      <div className="card center">
        <div className="big-ico" aria-hidden>🏢</div>
        <h2>{branches.length === 0 ? 'এখনো কোনো branch নেই' : 'আপনার branch বেছে নিন'}</h2>
        <p className="muted">{branches.length === 0 ? '"Setup (admin)" থেকে প্রথমে একটা branch তৈরি করুন।' : 'পাতার উপরের dropdown থেকে আপনার branch বাছুন। Payment সেই branch-এর নামে হবে।'}</p>
      </div>
    )
  return <>{children}</>
}
