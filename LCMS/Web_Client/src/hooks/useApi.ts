import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react'
import { errorMessage } from '../utils/errors'

export interface ApiState<T> {
  data: T | null
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  setData: (d: T | null) => void
}

/** Tải dữ liệu REST. `pollMs` > 0 để làm mới định kỳ (không nháy giao diện). */
export function useApi<T>(fn: () => Promise<T>, deps: DependencyList = [], pollMs = 0): ApiState<T> {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const alive = useRef(true)

  const run = useCallback(async (silent: boolean) => {
    if (!silent) setLoading(true)
    try {
      const r = await fnRef.current()
      if (!alive.current) return
      setData(r)
      setError(null)
    } catch (e) {
      if (alive.current) setError(errorMessage(e))
    } finally {
      if (alive.current && !silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    alive.current = true
    void run(false)
    return () => {
      alive.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => {
    if (!pollMs) return
    const t = window.setInterval(() => void run(true), pollMs)
    return () => window.clearInterval(t)
  }, [pollMs, run])

  const reload = useCallback(() => run(true), [run])
  return { data, loading, error, reload, setData }
}
