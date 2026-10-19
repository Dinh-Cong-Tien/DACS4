import { useEffect, useState } from 'react'
import { userApi } from '../services/api/userApi'
import type { Preferences } from '../types'

const DEFAULTS: Preferences = { theme: 'system', language: 'vi', refreshSeconds: 5, compactTables: false, notificationSound: false }

export function usePreferences(): Preferences {
  const [p, setP] = useState<Preferences>(DEFAULTS)
  useEffect(() => {
    let alive = true
    userApi.preferences().then((r) => alive && setP(r)).catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])
  return p
}
