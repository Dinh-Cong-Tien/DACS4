import React, { createContext, useContext, useEffect, useState } from 'react'
const Ctx = createContext(null)
const ParamCtx = createContext({})
const OutletCtx = createContext({ next: null })
const OutletDataCtx = createContext(undefined)

const cur = () => ({ pathname: location.pathname, search: location.search, state: history.state })
export function BrowserRouter({ children }) {
  const [loc, setLoc] = useState(cur)
  useEffect(() => { const f = () => setLoc(cur()); addEventListener('popstate', f); return () => removeEventListener('popstate', f) }, [])
  const navigate = (to, opts = {}) => {
    if (typeof to === 'number') { history.go(to); return }
    opts.replace ? history.replaceState(opts.state ?? null, '', to) : history.pushState(opts.state ?? null, '', to)
    setLoc(cur())
  }
  return <Ctx.Provider value={{ loc, navigate }}>{children}</Ctx.Provider>
}
export const Route = () => null
const flatten = (children) => React.Children.toArray(children).filter((c) => c.type === Route).map((c) => ({ path: c.props.path, index: c.props.index, element: c.props.element, children: c.props.children ? flatten(c.props.children) : [] }))
function matchRoutes(routes, segs, params) {
  for (const r of routes) {
    if (r.index) { if (segs.length === 0) return [{ route: r, params }]; continue }
    if (r.path === undefined) { const sub = matchRoutes(r.children, segs, params); if (sub) return [{ route: r, params }, ...sub]; continue }
    const ps = r.path.split('/').filter(Boolean)
    if (ps.length === 1 && ps[0] === '*') return [{ route: r, params: { ...params, '*': segs.join('/') } }]
    if (ps.length > segs.length) continue
    const p2 = { ...params }; let ok = true
    for (let i = 0; i < ps.length; i++) { if (ps[i].startsWith(':')) p2[ps[i].slice(1)] = decodeURIComponent(segs[i]); else if (ps[i] !== segs[i]) { ok = false; break } }
    if (!ok) continue
    const rest = segs.slice(ps.length)
    if (r.children.length) { const sub = matchRoutes(r.children, rest, p2); if (sub) return [{ route: r, params: p2 }, ...sub]; if (rest.length === 0 && !r.children.some((x) => x.index)) return [{ route: r, params: p2 }]; continue }
    if (rest.length === 0) return [{ route: r, params: p2 }]
  }
  return null
}
function build(chain, i) {
  if (i >= chain.length) return null
  const { route, params } = chain[i]
  const next = build(chain, i + 1)
  return <ParamCtx.Provider value={params}><OutletCtx.Provider value={{ next }}>{route.element ?? <Outlet />}</OutletCtx.Provider></ParamCtx.Provider>
}
export function Routes({ children }) {
  const { loc } = useContext(Ctx)
  const chain = matchRoutes(flatten(children), loc.pathname.split('/').filter(Boolean), {})
  if (!chain) return <div>NO ROUTE {loc.pathname}</div>
  return build(chain, 0)
}
export function Outlet({ context }) { const { next } = useContext(OutletCtx); return <OutletDataCtx.Provider value={context}>{next}</OutletDataCtx.Provider> }
export const useOutletContext = () => useContext(OutletDataCtx)
export const useParams = () => useContext(ParamCtx)
export const useLocation = () => useContext(Ctx).loc
export const useNavigate = () => useContext(Ctx).navigate
export function useSearchParams() {
  const { loc, navigate } = useContext(Ctx)
  return [new URLSearchParams(loc.search), (p, o) => navigate(loc.pathname + '?' + p.toString(), o)]
}
export function Navigate({ to, replace, state }) { const { navigate } = useContext(Ctx); useEffect(() => navigate(to, { replace, state }), [to]); return null }
export function Link({ to, children, ...rest }) { const { navigate } = useContext(Ctx); return <a href={to} {...rest} onClick={(e) => { e.preventDefault(); navigate(to) }}>{children}</a> }
export function NavLink({ to, end, className, children, ...rest }) {
  const { loc, navigate } = useContext(Ctx)
  const isActive = end ? loc.pathname === to : loc.pathname.startsWith(to)
  return <a href={to} {...rest} className={typeof className === 'function' ? className({ isActive }) : className} onClick={(e) => { e.preventDefault(); navigate(to) }}>{typeof children === 'function' ? children({ isActive }) : children}</a>
}
