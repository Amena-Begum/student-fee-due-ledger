import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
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
      <span>{error}</span>
      {onRetry && <button className="link" onClick={onRetry}>আবার চেষ্টা করুন</button>}
    </div>
  )
}

/**
 * Wraps an async action so it can only run once at a time. The lock is a ref (not state), so a
 * second click in the same tick, before React re-renders, is ignored too.
 */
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

/** Loads data and exposes loading / error / reload. */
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
  if (loading) return <p className="muted">লোড হচ্ছে…</p>
  if (!branch)
    return <div className="alert warn">{branches.length === 0 ? 'এখনো কোনো branch নেই। আগে "Setup" থেকে একটা branch তৈরি করুন।' : 'উপরের dropdown থেকে আপনার branch বেছে নিন।'}</div>
  return <>{children}</>
}
