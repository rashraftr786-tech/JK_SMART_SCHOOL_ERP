import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  LogIn, LogOut, ShieldCheck, School as SchoolIcon, Users, MapPin, Plus,
  RefreshCw, AlertTriangle, LayoutDashboard, Building2, UserCog, ClipboardList,
  Settings, Activity, ChevronRight, Search, GraduationCap, CheckCircle2,
  UserPlus, Mail, Phone, KeyRound, Filter, LockKeyhole, Menu, X,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from './lib/supabase'
import type { Session } from '@supabase/supabase-js'
import StudentManagement from './components/StudentManagement'
import ClassAllocation from './components/ClassAllocation'
import StudentAttendance from './components/StudentAttendance'
import StaffManagement from './components/StaffManagement'
import type {
  UserRole,
  Zone,
  School,
  District,
  Profile,
  AppRole,
  AuditLog,
} from './types'

const ROLE_LABELS: Record<AppRole, string> = {
  super_admin: 'Super Administrator',
  district_admin: 'District Administrator',
  zone_admin: 'Zone Administrator',
  school_admin: 'School Administrator',
  teacher: 'Teacher',
  parent: 'Parent / Guardian',
  student: 'Student',
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [roles, setRoles] = useState<UserRole[]>([])
  const [rolesLoading, setRolesLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [verificationAttempt, setVerificationAttempt] = useState(0)

  // Restore the Supabase session without allowing a stalled storage/network
  // operation to hold the entire application on its loading screen.
  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }

    let mounted = true
    let initialEventReceived = false
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return

      if (event === 'INITIAL_SESSION') {
        initialEventReceived = true
        setSession(nextSession)
        setLoading(false)
        setError('')
        setRolesLoading(Boolean(nextSession))
        return
      }

      // A refresh is not a new login. Keep the current role state and
      // dashboard mounted while Android/Chrome resumes from the document picker.
      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        if (nextSession) setSession(nextSession)
        return
      }

      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'PASSWORD_RECOVERY') {
        setSession(nextSession)
        setRoles([])
        setError('')
        setRolesLoading(Boolean(nextSession))
        setLoading(false)
        setVerificationAttempt(value => value + 1)
      }
    })

    // Fallback for browsers where INITIAL_SESSION is delayed or not delivered.
    const fallback = window.setTimeout(() => {
      if (!mounted || initialEventReceived) return

      let timeoutId: number | undefined
      const timeout = new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(
          () => reject(new Error('Session restoration timed out. Please retry.')),
          8000
        )
      })

      void Promise.race([supabase!.auth.getSession(), timeout])
        .then(({ data, error: sessionError }) => {
          if (!mounted || initialEventReceived) return
          if (sessionError) throw sessionError
          setSession(current => current ?? data.session)
          setRolesLoading(Boolean(data.session))
          setLoading(false)
          setError('')
        })
        .catch((err: unknown) => {
          if (!mounted || initialEventReceived) return
          setError(err instanceof Error ? err.message : 'Unable to restore your sign-in session.')
          setLoading(false)
          setRolesLoading(false)
        })
        .finally(() => {
          if (timeoutId !== undefined) window.clearTimeout(timeoutId)
        })
    }, 1500)

    return () => {
      mounted = false
      window.clearTimeout(fallback)
      listener.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    let active = true
    let timeoutId: number | undefined

    async function loadRoles() {
      if (!supabase || !session?.user?.id) {
        setRoles([])
        setRolesLoading(false)
        return
      }

      setRolesLoading(true)
      setError('')

      const timeout = new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(new Error('PERMISSION_QUERY_TIMEOUT'))
        }, 12000)
      })

      try {
        const request = supabase
          .from('user_roles')
          .select('id, roles!inner(role_name)')
          .eq('user_id', session.user.id)

        // Promise.race is intentional: even if a browser/network implementation
        // ignores AbortSignal, the UI still exits verification at the deadline.
        const result = await Promise.race([request, timeout])
        if (!active) return
        if (result.error) throw result.error

        const resolvedRoles = (result.data ?? [])
          .map((row: any) => ({
            id: row.id,
            role: (
              Array.isArray(row.roles)
                ? row.roles[0]?.role_name
                : row.roles?.role_name
            ) as AppRole,
          }))
          .filter((row: UserRole) => Boolean(row.role))

        setRoles(resolvedRoles)
        setError('')
      } catch (err) {
        if (!active) return
        setRoles([])
        const message = err instanceof Error ? err.message : 'Unknown network error.'
        setError(message === 'PERMISSION_QUERY_TIMEOUT'
          ? 'School-role verification did not respond within 12 seconds. Check your internet connection and Supabase access, then retry.'
          : `Unable to verify your account permissions: ${message}`)
      } finally {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId)
        if (active) setRolesLoading(false)
      }
    }

    void loadRoles()
    return () => {
      active = false
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
    }
  }, [session?.user.id, verificationAttempt])

  if (!isSupabaseConfigured) return <SetupScreen />

  if (loading) {
    return (
      <div className="center-screen">
        <div className="loader" />
        Loading JK SMART SCHOOLS ERP…
      </div>
    )
  }

  if (!session) return <AuthScreen onError={setError} error={error} />

  if (rolesLoading) return <div className="center-screen"><div className="loader"/> Verifying your account permissions…</div>

  if (error && roles.length === 0) return <div className="center-screen"><section className="setup-card access-state"><ShieldCheck size={34}/><p className="eyebrow">ACCOUNT VERIFICATION</p><h1>We couldn't verify your access</h1><p className="muted">{error}</p><button className="primary-btn" onClick={() => setVerificationAttempt(value => value + 1)}><RefreshCw size={16}/> Retry verification</button><button className="primary-btn" onClick={() => void supabase?.auth.signOut()}>Sign out</button></section></div>

  if (roles.length === 0) return <div className="center-screen"><section className="setup-card access-state"><ShieldCheck size={34}/><p className="eyebrow">ACCESS NOT ASSIGNED</p><h1>No active role found</h1><p className="muted">Your account is authenticated, but no application role is assigned. Contact the authorised system administrator.</p><button className="primary-btn" onClick={() => void supabase?.auth.signOut()}>Sign out</button></section></div>

  return (
    <Dashboard
      session={session}
      roles={roles}
      error={error}
      onSignOut={async () => {
        await supabase?.auth.signOut()
        setRoles([])
      }}
    />
  )
}

function SetupScreen() {
  return (
    <div className="center-screen">
      <div className="setup-card">
        <div className="brand-mark">JK</div>
        <p className="eyebrow">PROJECT FOUNDATION</p>
        <h1>Connect your Supabase project</h1>
        <p className="muted">
          Create a <code>.env</code> file and add your Supabase Project URL and
          anon/publishable key.
        </p>
        <p className="security-note">
          <ShieldCheck size={17} />
          Never place the Supabase service-role key in this application.
        </p>
      </div>
    </div>
  )
}

function AuthScreen({
  onError,
  error,
}: {
  onError: (v: string) => void
  error: string
}) {
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [resetMode, setResetMode] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    onError('')
    setBusy(true)

    try {
      if (!supabase) throw new Error('Supabase is not configured.')

      if (resetMode) {
        if (!loginId.includes('@')) {
          throw new Error(
            'Enter the email address registered to your account to request a password reset.'
          )
        }

        const { error } = await supabase.auth.resetPasswordForEmail(
          loginId.trim(),
          {
            redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}`,
          }
        )

        if (error) throw error

        onError(
          'If this email belongs to an account and password recovery is enabled, a reset link has been sent.'
        )
      } else {
        const identifier = loginId.trim()

        const credentials = identifier.includes('@')
          ? { email: identifier, password }
          : { phone: identifier, password }

        if (
          !identifier.includes('@') &&
          !/^\+[1-9]\d{7,14}$/.test(identifier)
        ) {
          throw new Error(
            'Enter your email address or mobile number in international format, for example +91XXXXXXXXXX.'
          )
        }

        const { error } = await supabase.auth.signInWithPassword(credentials)

        if (error) throw error
      }
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Authentication failed.'
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-layout">
      <section className="auth-hero">
        <div className="brand-row">
          <div className="brand-mark">JK</div>
          <span>SMART SCHOOLS ERP</span>
        </div>

        <div className="hero-copy">
          <p className="eyebrow">ONE PLATFORM · EVERY SCHOOL</p>
          <h1>
            Complete management.
            <br />
            <em>Connected education.</em>
          </h1>
          <p>
            A secure digital foundation for schools across Jammu and Kashmir.
          </p>
        </div>

        <div className="hero-foot">
          ZONE WAGOORA · DISTRICT BARAMULLA
        </div>
      </section>

      <section className="auth-panel">
        <form className="auth-card" onSubmit={submit}>
          <p className="eyebrow">
            {resetMode ? 'ACCOUNT RECOVERY' : 'WELCOME BACK'}
          </p>

          <h2>
            {resetMode
              ? 'Reset your password'
              : 'Sign in to your account'}
          </h2>

          <p className="muted">
            Use the email address or registered mobile number issued by your
            school ERP administrator.
          </p>

          <label>
            {resetMode
              ? 'Email address'
              : 'Email address or mobile number'}

            <input
              type={resetMode ? 'email' : 'text'}
              required
              value={loginId}
              onChange={e => setLoginId(e.target.value)}
              placeholder={
                resetMode
                  ? 'name@example.com'
                  : 'name@example.com or +91XXXXXXXXXX'
              }
              autoComplete="username"
            />
          </label>

          {!resetMode && (
            <label>
              Password
              <input
                type="password"
                required
                minLength={10}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Your password"
                autoComplete="current-password"
              />
            </label>
          )}

          {error && (
            <div className="notice">
              <AlertTriangle size={17} />
              <span>{error}</span>
            </div>
          )}

          <button className="primary-btn" disabled={busy}>
            {busy
              ? 'Please wait…'
              : resetMode
                ? 'Send password reset link'
                : (
                  <>
                    <LogIn size={17} /> Sign in
                  </>
                )}
          </button>

          <p className="switch-auth">
            <button
              type="button"
              onClick={() => {
                setResetMode(!resetMode)
                onError('')
              }}
            >
              {resetMode
                ? 'Return to sign in'
                : 'Forgot your password?'}
            </button>
          </p>

          <p className="fine-print">
            Accounts are created and managed by the Super Administrator.
            Public self-registration is disabled.
          </p>
        </form>
      </section>
    </div>
  )
}

function Dashboard({
  session,
  roles,
  error,
  onSignOut,
}: {
  session: Session
  roles: UserRole[]
  error: string
  onSignOut: () => void
}) {
  const [zones, setZones] = useState<Zone[]>([])
  const [districts, setDistricts] = useState<District[]>([])
  const [schools, setSchools] = useState<School[]>([])

  const [zoneName, setZoneName] = useState('')
  const [zoneDistrict, setZoneDistrict] = useState('')
  const [schoolName, setSchoolName] = useState('')
  const [udise, setUdise] = useState('')
  const [schoolZone, setSchoolZone] = useState('')
  const [schoolEmail, setSchoolEmail] = useState('')

  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [searchTerm, setSearchTerm] = useState('')

  const [activeSection, setActiveSection] = useState<
    'overview' | 'users' | 'activity'
  >('overview')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  function navigateTo(section: 'overview' | 'users' | 'activity') {
    setActiveSection(section)
    setMobileNavOpen(false)
  }

  const isSuper = roles.some(r => r.role === 'super_admin')
  const isAdmin = roles.some(r => ['super_admin','district_admin','zone_admin','school_admin','teacher'].includes(r.role))

  // School administrators receive a dedicated school-scoped workspace.
  // Super Admin takes precedence if an account has multiple roles.
  const isSchoolAdminOnly = !isSuper && roles.some(r => r.role === 'school_admin')

  async function refresh() {
    if (!supabase) return

    const [d, z, s] = await Promise.all([
      supabase.from('districts').select('id,name,state').order('name'),
      supabase.from('zones').select('id,name,district_id').order('name'),
      supabase
        .from('schools')
        .select(
          'id,zone_id,school_name,udise_code,address,email,phone,is_active'
        )
        .order('school_name'),
    ])

    if (d.error) {
      setMessage(`Districts: ${d.error.message}`)
    } else {
      setDistricts(d.data ?? [])
    }

    if (z.error) {
      setMessage(`Zones: ${z.error.message}`)
    } else {
      setZones(
        (z.data ?? []).map((row: any) => ({
          id: row.id,
          name: row.name,
          district_id: row.district_id,
          district:
            d.data?.find(
              (district: any) => district.id === row.district_id
            )?.name ?? '—',
        })) as Zone[]
      )
    }

    if (s.error) {
      setMessage(`Schools: ${s.error.message}`)
    } else {
      setSchools(
        (s.data ?? []).map((row: any) => ({
          id: row.id,
          zone_id: row.zone_id,
          name: row.school_name,
          udise_code: row.udise_code,
          address: row.address,
          email: row.email,
          phone: row.phone,
          is_active: row.is_active,
        })) as School[]
      )
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  // Keep the hook above this role-specific return. React requires the same
  // hooks to run in the same order on every render, including while roles load.
  if (isSchoolAdminOnly) {
    return <SchoolAdminDashboard session={session} onSignOut={onSignOut} />
  }

  async function addZone(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage('')

    const { error } = await supabase!.from('zones').insert({
      name: zoneName.trim(),
      district_id: zoneDistrict,
    })

    setBusy(false)

    if (error) {
      setMessage(error.message)
    } else {
      setMessage('Zone registered successfully.')
      setZoneName('')
      void refresh()
    }
  }

  async function addSchool(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage('')

    const { error } = await supabase!.from('schools').insert({
      zone_id: schoolZone,
      school_name: schoolName.trim(),
      udise_code: udise.trim(),
      email: schoolEmail.trim() || null,
    })

    setBusy(false)

    if (error) {
      setMessage(error.message)
    } else {
      setMessage('School registered successfully.')
      setSchoolName('')
      setUdise('')
      setSchoolEmail('')
      void refresh()
    }
  }

  const filteredSchools = schools.filter(s =>
    `${s.name} ${s.udise_code}`
      .toLowerCase()
      .includes(searchTerm.toLowerCase())
  )

  const activeSchools = schools.filter(
    s => s.is_active !== false
  ).length

  const zoneBars = zones
    .map(z => ({
      ...z,
      count: schools.filter(s => s.zone_id === z.id).length,
    }))
    .sort((a, b) => b.count - a.count)

  const maxZoneCount = Math.max(
    1,
    ...zoneBars.map(z => z.count)
  )

  return (
    <div className={`app-shell super-admin-shell ${mobileNavOpen ? 'mobile-nav-open' : ''}`}>
      {mobileNavOpen && (
        <button className="super-mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />
      )}
      <aside className="sidebar">
        <button className="super-mobile-close" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)}><X size={20} /></button>
        <div className="brand-row">
          <div className="brand-mark small">JK</div>
          <div>
            <b>SMART SCHOOLS</b>
            <small>ERP PLATFORM</small>
          </div>
        </div>

        <div className="side-label">MAIN MENU</div>

        <button
          className={`side-item ${
            activeSection === 'overview' ? 'active' : ''
          }`}
          onClick={() => navigateTo('overview')}
        >
          <LayoutDashboard size={18} /> Dashboard
        </button>

        {isAdmin && (
          <>
            <a
              className="side-item"
              href="#zone-management"
              onClick={() => navigateTo('overview')}
            >
              <MapPin size={18} /> Zone Management
            </a>

            <a
              className="side-item"
              href="#school-registration"
              onClick={() => navigateTo('overview')}
            >
              <Building2 size={18} /> School Registration
            </a>

            <a
              className="side-item"
              href="#schools"
              onClick={() => navigateTo('overview')}
            >
              <SchoolIcon size={18} /> School Directory
            </a>

            <button
              className={`side-item ${
                activeSection === 'users' ? 'active' : ''
              }`}
              onClick={() => navigateTo('users')}
            >
              <UserCog size={18} /> User Management
            </button>

            <button
              className={`side-item ${
                activeSection === 'activity' ? 'active' : ''
              }`}
              onClick={() => navigateTo('activity')}
            >
              <ClipboardList size={18} /> Audit & Activity
            </button>
          </>
        )}

        <div className="side-label side-label-lower">
          SYSTEM
        </div>

        <a
          className="side-item"
          href="#system-status"
          onClick={() => navigateTo('overview')}
        >
          <Settings size={18} /> Settings
        </a>

        <div className="sidebar-bottom">
          <div className="avatar">
            {(
              session.user.email?.[0] ??
              session.user.phone?.[0] ??
              'U'
            ).toUpperCase()}
          </div>

          <div className="user-meta">
            <b>{session.user.email ?? session.user.phone}</b>
            <small>
              {roles.map(r => r.role.replace(/_/g, ' ')).join(', ') ||
                'No role assigned'}
            </small>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="super-topbar-title">
            <button className="super-menu-toggle" aria-label="Open navigation" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button>
            <div>
            <span className="muted">
              ZONE WAGOORA · DISTRICT BARAMULLA
            </span>

            <h2>
              {activeSection === 'users'
                ? 'User & Role Management'
                : activeSection === 'activity'
                  ? 'Audit & Activity'
                  : 'Administration Centre'}
            </h2>
            </div>
          </div>

          <div className="topbar-actions">
            <span className="secure-pill">
              <span /> Secure workspace
            </span>

            <button className="ghost-btn" onClick={onSignOut}>
              <LogOut size={17} /> Sign out
            </button>
          </div>
        </header>

        {activeSection === 'users' && isAdmin ? (
          <UserManagement
            districts={districts}
            zones={zones}
            schools={schools}
            roles={roles}
          />
        ) : activeSection === 'activity' && isSuper ? (
          <AuditActivity />
        ) : (
          <div className="content" id="overview">
            {!roles.length && (
              <div className="notice warning">
                <AlertTriangle size={18} />
                <span>
                  Your account is authenticated but has no assigned role yet.
                  Ask the Super Administrator to assign the appropriate role.
                  No school records are available until then.
                </span>
              </div>
            )}

            {error && (
              <div className="notice warning">
                <AlertTriangle size={17} />
                {error}
              </div>
            )}

            {message && (
              <div className="notice">
                <span>{message}</span>
              </div>
            )}

            <section className="hero-banner">
              <div>
                <p className="eyebrow">
                  {isSuper
                    ? 'SUPER ADMINISTRATOR · CONTROL CENTRE'
                    : 'YOUR AUTHORISED WORKSPACE'}
                </p>

                <h1>
                  {isSuper
                    ? 'One platform. Every school.'
                    : 'Welcome to your workspace.'}
                </h1>

                <p>
                  Monitor the education network, manage registered
                  institutions and oversee secure school administration.
                </p>

                <div className="hero-tags">
                  <span>
                    <CheckCircle2 size={14} /> Database connected
                  </span>
                  <span>
                    <ShieldCheck size={14} /> Role-based access
                  </span>
                </div>
              </div>

              <div className="hero-emblem">
                <GraduationCap size={54} />
                <span>JK</span>
              </div>
            </section>

            <div className="section-title">
              <div>
                <p className="eyebrow">LIVE OVERVIEW</p>
                <h3>Network at a glance</h3>
              </div>

              <button
                className="icon-btn"
                onClick={() => void refresh()}
              >
                <RefreshCw size={16} /> Refresh data
              </button>
            </div>

            <div className="stats-grid stats-grid-four">
              <Stat
                icon={<MapPin />}
                label="Registered Zones"
                value={zones.length}
              />

              <Stat
                icon={<SchoolIcon />}
                label="Registered Schools"
                value={schools.length}
              />

              <Stat
                icon={<CheckCircle2 />}
                label="Active Schools"
                value={activeSchools}
              />

              <Stat
                icon={<Users />}
                label="Your Assigned Roles"
                value={roles.length}
              />
            </div>

            <div className="overview-grid">
              <section className="panel chart-panel">
                <div className="panel-heading">
                  <div>
                    <h3>Schools by zone</h3>
                    <p className="muted">
                      Distribution calculated from registered school records.
                    </p>
                  </div>
                  <Activity />
                </div>

                {zoneBars.length ? (
                  <div className="bar-chart">
                    {zoneBars.map(z => (
                      <div className="bar-row" key={z.id}>
                        <div className="bar-label">
                          <span>{z.name}</span>
                          <b>{z.count}</b>
                        </div>

                        <div className="bar-track">
                          <div
                            className="bar-fill"
                            style={{
                              width: `${
                                Math.max(
                                  z.count ? 7 : 0,
                                  (z.count / maxZoneCount) * 100
                                )
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="chart-empty">
                    Zone statistics will appear when authorised zone
                    records are available.
                  </div>
                )}
              </section>

              <section className="panel system-panel" id="system-status">
                <div className="panel-heading">
                  <div>
                    <h3>Platform status</h3>
                    <p className="muted">
                      Core service connection indicators.
                    </p>
                  </div>
                  <ShieldCheck />
                </div>

                <div className="system-status-row">
                  <span className="status-dot" />
                  <div>
                    <b>Supabase connection</b>
                    <small>Connected to the project database</small>
                  </div>
                  <strong>Online</strong>
                </div>

                <div className="system-status-row">
                  <span className="status-dot" />
                  <div>
                    <b>Authentication</b>
                    <small>
                      Signed in as {session.user.email ?? session.user.phone}
                    </small>
                  </div>
                  <strong>Active</strong>
                </div>

                <div className="system-status-row">
                  <span className="status-dot" />
                  <div>
                    <b>Access control</b>
                    <small>
                      Database policies apply to data access
                    </small>
                  </div>
                  <strong>Enabled</strong>
                </div>
              </section>
            </div>

            {isSuper && (
              <>
                <div
                  className="section-title admin-section-title"
                  id="administration"
                >
                  <div>
                    <p className="eyebrow">ADMINISTRATION TOOLS</p>
                    <h3>Manage your education network</h3>
                  </div>
                </div>

                <div className="admin-grid">
                  <section className="panel" id="zone-management">
                    <div className="panel-heading">
                      <div>
                        <h3>Zone management</h3>
                        <p className="muted">
                          Create administrative zones using verified
                          information.
                        </p>
                      </div>
                      <MapPin />
                    </div>

                    <form onSubmit={addZone} className="stack-form">
                      <label>
                        Zone name
                        <input
                          required
                          value={zoneName}
                          onChange={e => setZoneName(e.target.value)}
                          placeholder="e.g. Wagoora"
                        />
                      </label>

                      <label>
                        District
                        <select
                          required
                          value={zoneDistrict}
                          onChange={e => setZoneDistrict(e.target.value)}
                        >
                          <option value="">Select district</option>
                          {districts.map(d => (
                            <option key={d.id} value={d.id}>
                              {d.name} — {d.state}
                            </option>
                          ))}
                        </select>
                      </label>

                      <button
                        className="primary-btn"
                        disabled={
                          busy || !zoneName.trim() || !zoneDistrict
                        }
                      >
                        <Plus size={16} /> Register zone
                      </button>
                    </form>

                    <div className="mini-list">
                      <span>Existing zones</span>
                      <b>{zones.length}</b>
                    </div>
                  </section>

                  <section className="panel" id="school-registration">
                    <div className="panel-heading">
                      <div>
                        <h3>School registration</h3>
                        <p className="muted">
                          Add an institution to its verified administrative
                          zone.
                        </p>
                      </div>
                      <SchoolIcon />
                    </div>

                    <form onSubmit={addSchool} className="stack-form">
                      <label>
                        Official school name
                        <input
                          required
                          value={schoolName}
                          onChange={e => setSchoolName(e.target.value)}
                          placeholder="Enter registered school name"
                        />
                      </label>

                      <label>
                        UDISE code
                        <input
                          required
                          value={udise}
                          onChange={e => setUdise(e.target.value)}
                          placeholder="11-digit UDISE code"
                          maxLength={11}
                        />
                      </label>

                      <label>
                        Administrative zone
                        <select
                          required
                          value={schoolZone}
                          onChange={e => setSchoolZone(e.target.value)}
                        >
                          <option value="">Select zone</option>
                          {zones.map(z => (
                            <option key={z.id} value={z.id}>
                              {z.name} — {z.district}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        School email (optional)
                        <input
                          type="email"
                          value={schoolEmail}
                          onChange={e => setSchoolEmail(e.target.value)}
                          placeholder="school@example.com"
                        />
                      </label>

                      <button
                        className="primary-btn"
                        disabled={
                          busy ||
                          !zones.length ||
                          !schoolName.trim() ||
                          !udise.trim()
                        }
                      >
                        <Plus size={16} /> Register school
                      </button>
                    </form>
                  </section>
                </div>
              </>
            )}

            <section className="panel list-panel" id="schools">
              <div className="panel-heading directory-heading">
                <div>
                  <p className="eyebrow">INSTITUTION DIRECTORY</p>
                  <h3>Registered schools</h3>
                  <p className="muted">
                    Only records visible under your database permissions are
                    displayed.
                  </p>
                </div>

                <div className="directory-tools">
                  <label className="search-box">
                    <Search size={16} />
                    <input
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      placeholder="Search school or UDISE"
                    />
                  </label>

                  <button
                    className="icon-btn"
                    onClick={() => void refresh()}
                    title="Refresh"
                  >
                    <RefreshCw size={17} />
                  </button>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>School / Institution</th>
                      <th>UDISE Code</th>
                      <th>District</th>
                      <th>Zone</th>
                      <th>Status</th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredSchools.map(s => (
                      <tr key={s.id}>
                        <td>
                          <b>{s.name}</b>
                          <small>{s.email ?? 'No email configured'}</small>
                        </td>

                        <td>{s.udise_code}</td>

                        <td>
                          {zones.find(z => z.id === s.zone_id)?.district ?? '—'}
                        </td>

                        <td>
                          {zones.find(z => z.id === s.zone_id)?.name ?? '—'}
                        </td>

                        <td>
                          <span
                            className={
                              s.is_active ? 'status active' : 'status'
                            }
                          >
                            {s.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                      </tr>
                    ))}

                    {!filteredSchools.length && (
                      <tr>
                        <td colSpan={5} className="empty">
                          {searchTerm
                            ? 'No matching school records.'
                            : 'No schools are visible in your authorised scope.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="table-foot">
                <span>
                  Showing {filteredSchools.length} of {schools.length}{' '}
                  registered school records
                </span>
                <span>
                  Data from central database <ChevronRight size={14} />
                </span>
              </div>
            </section>

            <p className="footer-note">
              JK SMART SCHOOLS ERP · ONE PLATFORM – EVERY SCHOOL – COMPLETE
              MANAGEMENT.
            </p>
          </div>
        )}
      </main>
    </div>
  )
}

/* =========================================================
   AUDIT & ACTIVITY
   Read-only administrative audit log viewer.
   ========================================================= */


type SchoolWorkspace = {
  id: string
  school_name: string
  udise_code: string
  address: string | null
  email: string | null
  phone: string | null
  is_active: boolean | null
}

function SchoolAdminDashboard({
  session,
  onSignOut,
}: {
  session: Session
  onSignOut: () => void
}) {
  const schoolCacheKey = `jk-erp-school-cache:${session.user.id}`
  const [school, setSchool] = useState<SchoolWorkspace | null>(() => {
    try {
      const raw = sessionStorage.getItem(schoolCacheKey)
      if (!raw) return null
      const cached = JSON.parse(raw) as { savedAt:number; school:SchoolWorkspace }
      // Short-lived, same-tab cache avoids flashing the school-loading screen
      // when Android returns from Documents and Chrome restores this page.
      return Date.now() - cached.savedAt < 10 * 60 * 1000 ? cached.school : null
    } catch { return null }
  })
  const [memberCount, setMemberCount] = useState<number | null>(null)
  const [loadingSchool, setLoadingSchool] = useState(() => {
    try { const raw=sessionStorage.getItem(schoolCacheKey); if(!raw) return true; const cached=JSON.parse(raw) as {savedAt:number}; return Date.now()-cached.savedAt >= 10*60*1000 } catch { return true }
  })
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const schoolWorkspaceKey = `jk-erp-school-section:${session.user.id}`
  const [active, setActive] = useState(() => {
    try {
      const saved = sessionStorage.getItem(schoolWorkspaceKey)
      return saved && ['overview', 'students', 'classes', 'attendance', 'staff', 'modules', 'profile'].includes(saved) ? saved : 'overview'
    } catch { return 'overview' }
  })
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const schoolLoadInFlight = useRef(false)

  useEffect(() => {
    try { sessionStorage.setItem(schoolWorkspaceKey, active) } catch { /* storage may be unavailable */ }
  }, [schoolWorkspaceKey, active])

  async function loadSchool(showSpinner = false) {
    if (!supabase || schoolLoadInFlight.current) return
    schoolLoadInFlight.current = true
    if (showSpinner) setRefreshing(true)
    setError('')
    let timeoutId: number | undefined
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = window.setTimeout(() => {
          reject(new Error('School assignment lookup timed out after 15 seconds. Check your connection and Supabase access, then use Refresh.'))
      }, 15000)
    })
    try {
      const loadRequest = (async () => {
      // Resolve the school exclusively through the signed-in administrator's
      // active membership. Never accept a school ID from the browser UI.
      const { data: memberships, error: membershipError } = await supabase
        .from('school_memberships')
        .select('school_id')
        .eq('user_id', session.user.id)
        .eq('is_active', true)
        .limit(2)
      if (membershipError) throw membershipError
      const schoolIds = [...new Set((memberships ?? []).map(row => row.school_id))]
      if (schoolIds.length !== 1) {
        setSchool(null)
        try { sessionStorage.removeItem(schoolCacheKey) } catch { /* storage may be unavailable */ }
        setMemberCount(null)
        if (schoolIds.length > 1) {
          setError('This account has more than one active school membership. Ask the system administrator to confirm the correct school assignment before proceeding.')
        } else {
          setError('No active school membership was found for this account. Ask the authorised administrator to assign your school.')
        }
        return
      }
      const schoolId = schoolIds[0]
      const [{ data: schoolRow, error: schoolError }, { count, error: countError }] = await Promise.all([
        supabase.from('schools')
          .select('id,school_name,udise_code,address,email,phone,is_active')
          .eq('id', schoolId).maybeSingle(),
        supabase.from('school_memberships')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId).eq('is_active', true),
      ])
      if (schoolError) throw schoolError
      if (countError) throw countError
      if (!schoolRow) throw new Error('Your assigned school could not be found or is not visible under current database permissions.')
      setSchool(schoolRow as SchoolWorkspace)
      try { sessionStorage.setItem(schoolCacheKey, JSON.stringify({ savedAt:Date.now(), school:schoolRow })) } catch { /* storage may be unavailable */ }
      setMemberCount(count ?? 0)
      })()
      await Promise.race([loadRequest, timeout])
    } catch (err) {
      setSchool(null)
      try { sessionStorage.removeItem(schoolCacheKey) } catch { /* storage may be unavailable */ }
      setError(err instanceof Error ? err.message : 'Unable to load school information.')
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
      schoolLoadInFlight.current = false
      setLoadingSchool(false)
      setRefreshing(false)
    }
  }

  useEffect(() => { void loadSchool() }, [session.user.id])

  const modules = [
    { name: 'Student management', description: 'Admissions, student profiles and enrolment records', icon: GraduationCap, status: 'Admission module available' },
    { name: 'Staff management', description: 'Teaching and non-teaching staff directory, employee records and service details', icon: UserCog, status: 'Staff directory available' },
    { name: 'Classes & sections', description: 'Academic classes, sections, class allocation and student promotion', icon: SchoolIcon, status: 'Class allocation module available' },
    { name: 'Attendance', description: 'Daily student attendance register, class-wise summaries and attendance corrections', icon: CheckCircle2, status: 'Student attendance available' },
    { name: 'Examinations & results', description: 'Exam schedules, marks, grades and report cards', icon: ClipboardList, status: 'Next phase' },
    { name: 'Timetable & homework', description: 'Class schedules, assignments and learning tasks', icon: Activity, status: 'Next phase' },
    { name: 'Parents & guardians', description: 'Verified parent accounts and student relationships', icon: Users, status: 'Next phase' },
    { name: 'Notices & circulars', description: 'School announcements and important updates', icon: Mail, status: 'Next phase' },
  ]

  return (
    <div className="school-admin-shell">
      {mobileMenuOpen && <button className="school-mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileMenuOpen(false)} />}
      <aside className={`school-admin-sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`}>
        <button className="school-mobile-close" aria-label="Close navigation" onClick={() => setMobileMenuOpen(false)}><X size={20}/></button>
        <div className="brand-row">
          <div className="brand-mark small">JK</div>
          <div><b>SMART SCHOOLS</b><small>SCHOOL ADMINISTRATION</small></div>
        </div>
        <p className="side-label">SCHOOL WORKSPACE</p>
        <button className={`side-item ${active === 'overview' ? 'active' : ''}`} onClick={() => { setActive('overview'); setMobileMenuOpen(false) }}><LayoutDashboard size={18}/> Overview</button>
        <button className={`side-item ${active === 'students' ? 'active' : ''}`} onClick={() => { setActive('students'); setMobileMenuOpen(false) }}><GraduationCap size={18}/> Student management</button>
        <button className={`side-item ${active === 'classes' ? 'active' : ''}`} onClick={() => { setActive('classes'); setMobileMenuOpen(false) }}><Users size={18}/> Class allocation</button>
        <button className={`side-item ${active === 'attendance' ? 'active' : ''}`} onClick={() => { setActive('attendance'); setMobileMenuOpen(false) }}><CheckCircle2 size={18}/> Student attendance</button>
        <button className={`side-item ${active === 'staff' ? 'active' : ''}`} onClick={() => { setActive('staff'); setMobileMenuOpen(false) }}><UserCog size={18}/> Staff management</button>
        <button className={`side-item ${active === 'modules' ? 'active' : ''}`} onClick={() => { setActive('modules'); setMobileMenuOpen(false) }}><SchoolIcon size={18}/> School modules</button>
        <button className={`side-item ${active === 'profile' ? 'active' : ''}`} onClick={() => { setActive('profile'); setMobileMenuOpen(false) }}><Building2 size={18}/> School profile</button>
        <div className="school-admin-sidebar-bottom">
          <div className="avatar">{(session.user.email?.[0] ?? session.user.phone?.[0] ?? 'A').toUpperCase()}</div>
          <div className="user-meta"><b>{session.user.email ?? session.user.phone}</b><small>School Administrator</small></div>
          <button className="school-signout" onClick={onSignOut} aria-label="Sign out"><LogOut size={17}/></button>
        </div>
      </aside>
      <main className="school-admin-main">
        <header className="school-admin-topbar">
          <div className="school-top-title"><button className="school-menu-toggle" aria-label="Open navigation" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(true)}><Menu size={21}/></button><div><span className="muted">SCHOOL ADMINISTRATION</span><h2>{active === 'profile' ? 'School profile' : active === 'modules' ? 'School management modules' : active === 'students' ? 'Student management' : active === 'classes' ? 'Class allocation & promotion' : active === 'attendance' ? 'Student attendance' : active === 'staff' ? 'Staff management' : 'School overview'}</h2></div></div>
          <div className="school-top-actions"><span className="secure-pill"><span/> School-scoped access</span><button className="icon-btn" onClick={() => void loadSchool(true)} disabled={refreshing}><RefreshCw size={16}/> Refresh</button><button className="school-top-signout" onClick={onSignOut}><LogOut size={16}/> Sign out</button></div>
        </header>
        <div className="school-admin-content">
          {error && <div className="notice warning"><AlertTriangle size={18}/><span>{error}</span></div>}
          {loadingSchool ? <div className="school-loading"><div className="loader"/> Loading your assigned school…</div> : !school ? (
            <section className="panel school-empty-state"><div className="welcome-icon"><SchoolIcon/></div><h2>School assignment required</h2><p>Your account is signed in, but a unique active school membership could not be established. School data and administrative actions remain unavailable until the assignment is corrected.</p></section>
          ) : active === 'students' ? (
            <StudentManagement schoolId={school.id} session={session} />
          ) : active === 'classes' ? (
            <ClassAllocation schoolId={school.id} />
          ) : active === 'attendance' ? (
            <StudentAttendance schoolId={school.id} />
          ) : active === 'staff' ? (
            <StaffManagement schoolId={school.id} />
          ) : active === 'profile' ? (
            <section className="panel school-profile-panel"><p className="eyebrow">OFFICIAL INSTITUTION RECORD</p><h1>{school.school_name}</h1><p className="muted">Review the school details currently stored in the central registry.</p><div className="school-profile-grid"><div><span>UDISE code</span><b>{school.udise_code}</b></div><div><span>School status</span><b>{school.is_active === false ? 'Inactive' : 'Active'}</b></div><div><span>Address</span><b>{school.address || 'Not recorded'}</b></div><div><span>Email</span><b>{school.email || 'Not recorded'}</b></div><div><span>Phone</span><b>{school.phone || 'Not recorded'}</b></div></div><div className="notice"><ShieldCheck size={17}/> School profile is currently read-only. Editing will be enabled after a dedicated, audited school-profile permission is implemented.</div></section>
          ) : active === 'modules' ? (
            <><div className="school-page-heading"><p className="eyebrow">SCHOOL OPERATIONS</p><h1>Manage your school</h1><p>These modules define the School Administrator's operational workspace. Each will be connected to its own protected academic records.</p></div><div className="school-module-grid">{modules.map(({name,description,icon:Icon,status}) => <article className="school-module-card" key={name}><div className="school-module-icon"><Icon size={21}/></div><div><h3>{name}</h3><p>{description}</p><span className="module-status">{status}</span></div></article>)}</div></>
          ) : (
            <>
              <section className="school-welcome-banner"><div><p className="eyebrow">SCHOOL ADMINISTRATOR WORKSPACE</p><h1>Welcome to your school.</h1><p>Manage your institution from one secure, school-specific workspace.</p><div className="school-banner-tags"><span><ShieldCheck size={15}/> Access restricted by school membership</span><span><CheckCircle2 size={15}/> Supabase authentication active</span></div></div><div className="school-banner-emblem"><GraduationCap size={48}/></div></section>
              <section className="school-identity-card"><div className="school-identity-mark"><SchoolIcon size={25}/></div><div className="school-identity-info"><span>YOUR ASSIGNED INSTITUTION</span><h2>{school.school_name}</h2><p>UDISE: {school.udise_code} {school.address ? ` · ${school.address}` : ''}</p></div><span className={`status ${school.is_active === false ? '' : 'active'}`}>{school.is_active === false ? 'Inactive' : 'Active'}</span></section>
              <div className="school-stat-grid"><article className="school-stat-card"><span className="school-stat-icon"><Users size={20}/></span><div><small>Active school memberships</small><strong>{memberCount ?? '—'}</strong><p>All active membership records; not a student-only count.</p></div></article><article className="school-stat-card"><span className="school-stat-icon blue"><ShieldCheck size={20}/></span><div><small>School access</small><strong>Verified</strong><p>School resolved through your own active membership.</p></div></article><article className="school-stat-card"><span className="school-stat-icon amber"><ClipboardList size={20}/></span><div><small>Academic modules</small><strong>In preparation</strong><p>Academic tables and policies are not yet installed.</p></div></article></div>
              <div className="school-section-heading"><div><p className="eyebrow">OPERATIONAL WORKSPACE</p><h2>School management modules</h2><p>Choose a module to review its purpose and implementation status.</p></div><button className="icon-btn" onClick={() => setActive('modules')}>View all modules <ChevronRight size={15}/></button></div>
              <div className="school-module-grid">{modules.slice(0,4).map(({name,description,icon:Icon,status}) => <article className="school-module-card" key={name}><div className="school-module-icon"><Icon size={21}/></div><div><h3>{name}</h3><p>{description}</p><span className="module-status">{status}</span></div></article>)}</div>
              <div className="notice school-honesty-note"><AlertTriangle size={17}/><span>Academic features are not yet active. No student, teacher, attendance or examination figures are displayed until the corresponding database tables and security policies are implemented.</span></div>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function AuditActivity() {
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [actors, setActors] = useState<Record<string, Profile>>({})
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [actionFilter, setActionFilter] = useState('all')
  const [tableFilter, setTableFilter] = useState('all')
  const [expanded, setExpanded] = useState<number[]>([])

  async function loadActivity() {
    if (!supabase) {
      setError('Supabase is not configured.')
      setLoading(false)
      setRefreshing(false)
      return
    }

    setRefreshing(true)
    setError('')

    try {
      const { data, error } = await supabase
        .from('audit_logs')
        .select(
          'id,user_id,action,table_name,record_id,details,created_at'
        )
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(100)

      if (error) throw error

      const records = (data ?? []) as AuditLog[]
      setLogs(records)

      const ids = [
        ...new Set(
          records
            .map(log => log.user_id)
            .filter((id): id is string => Boolean(id))
        ),
      ]

      const actorMap: Record<string, Profile> = {}

      if (ids.length) {
        const { data: profileData, error: profileError } =
          await supabase
            .from('profiles')
            .select(
              'id,full_name,email,phone,is_active,created_at'
            )
            .in('id', ids)

        if (profileError) {
          console.warn(
            'Audit actor lookup failed:',
            profileError.message
          )
        } else {
          ;(profileData ?? []).forEach(profile => {
            actorMap[profile.id] = profile as Profile
          })
        }
      }

      setActors(actorMap)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load audit records.'
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    void loadActivity()
  }, [])

  const tables = useMemo(
    () =>
      [
        ...new Set(
          logs
            .map(log => log.table_name)
            .filter((name): name is string => Boolean(name))
        ),
      ].sort(),
    [logs]
  )

  const actions = useMemo(
    () =>
      [
        ...new Set(
          logs
            .map(log => log.action.toLowerCase())
            .filter(Boolean)
        ),
      ].sort(),
    [logs]
  )

  const filteredLogs = useMemo(() => {
    const term = search.trim().toLowerCase()

    return logs.filter(log => {
      const actor = log.user_id
        ? actors[log.user_id]?.full_name ?? log.user_id
        : 'Unknown Database Context'

      const details = JSON.stringify(log.details ?? {})

      const searchableText = [
        log.action,
        log.table_name ?? '',
        log.record_id ?? '',
        actor,
        log.user_id ?? '',
        details,
      ]
        .join(' ')
        .toLowerCase()

      return (
        searchableText.includes(term) &&
        (
          actionFilter === 'all' ||
          log.action.toLowerCase() === actionFilter
        ) &&
        (
          tableFilter === 'all' ||
          log.table_name === tableFilter
        )
      )
    })
  }, [logs, actors, search, actionFilter, tableFilter])

  const insertCount = logs.filter(
    log => log.action.toLowerCase() === 'insert'
  ).length

  const updateCount = logs.filter(
    log => log.action.toLowerCase() === 'update'
  ).length

  const deleteCount = logs.filter(
    log => log.action.toLowerCase() === 'delete'
  ).length

  function toggleDetails(id: number) {
    setExpanded(current =>
      current.includes(id)
        ? current.filter(item => item !== id)
        : [...current, id]
    )
  }

  function actorName(log: AuditLog) {
    if (!log.user_id) {
      return 'Unknown / Database Context'
    }

    const actor = actors[log.user_id]

    return (
      actor?.full_name ||
      actor?.email ||
      `User ${log.user_id.slice(0, 8)}`
    )
  }

  function formatDate(value: string | null) {
    if (!value) return 'Unavailable'

    const date = new Date(value)

    if (Number.isNaN(date.getTime())) return value

    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'medium',
    }).format(date)
  }

  function actionClass(action: string) {
    const normalized = action.toLowerCase()

    if (normalized === 'insert') return 'audit-action audit-insert'
    if (normalized === 'update') return 'audit-action audit-update'
    if (normalized === 'delete') return 'audit-action audit-delete'

    return 'audit-action'
  }

  return (
    <div className="content audit-content">
      <section className="audit-intro">
        <div>
          <p className="eyebrow">
            SUPER ADMINISTRATOR · SYSTEM TRANSPARENCY
          </p>

          <h1>Audit & Activity</h1>

          <p>
            Review administrative database events, identify the associated
            user where available, and inspect the recorded event details.
          </p>
        </div>

        <div className="audit-intro-icon">
          <ClipboardList size={34} />
        </div>
      </section>

      <div className="audit-security-banner">
        <ShieldCheck size={20} />

        <div>
          <b>Protected audit records</b>
          <span>
            This is a read-only audit viewer. Database access remains
            governed by the existing Super Administrator Row Level
            Security policy.
          </span>
        </div>
      </div>

      {error && (
        <div className="notice warning audit-error">
          <AlertTriangle size={18} />
          <span>{error}</span>
        </div>
      )}

      <div className="stats-grid stats-grid-four audit-stats">
        <Stat
          icon={<ClipboardList />}
          label="Loaded records"
          value={logs.length}
        />

        <Stat
          icon={<Plus />}
          label="Insert events"
          value={insertCount}
        />

        <Stat
          icon={<RefreshCw />}
          label="Update events"
          value={updateCount}
        />

        <Stat
          icon={<AlertTriangle />}
          label="Delete events"
          value={deleteCount}
        />
      </div>

      <section className="panel audit-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">ADMINISTRATIVE RECORDS</p>
            <h3>Activity history</h3>
            <p className="muted">
              Latest 100 available audit records, newest first.
            </p>
          </div>

          <button
            className="icon-btn"
            onClick={() => void loadActivity()}
            disabled={refreshing}
          >
            <RefreshCw
              size={16}
              className={refreshing ? 'audit-spinning' : ''}
            />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        <div className="audit-tools">
          <label className="search-box audit-search">
            <Search size={16} />

            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search action, user, table, record or details"
            />
          </label>

          <label className="filter-select">
            <Filter size={14} />

            <select
              value={actionFilter}
              onChange={e => setActionFilter(e.target.value)}
            >
              <option value="all">All actions</option>

              {actions.map(action => (
                <option key={action} value={action}>
                  {action.toUpperCase()}
                </option>
              ))}
            </select>
          </label>

          <label className="filter-select">
            <Filter size={14} />

            <select
              value={tableFilter}
              onChange={e => setTableFilter(e.target.value)}
            >
              <option value="all">All database tables</option>

              {tables.map(table => (
                <option key={table} value={table}>
                  {table}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="table-wrap audit-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Action</th>
                <th>Database table</th>
                <th>Performed by</th>
                <th>Record ID</th>
                <th>Date & time</th>
                <th>Details</th>
              </tr>
            </thead>

            <tbody>
              {filteredLogs.map(log => (
                <>
                  <tr key={log.id}>
                    <td>
                      <span className={actionClass(log.action)}>
                        {log.action.toUpperCase()}
                      </span>
                    </td>

                    <td>
                      <b>{log.table_name ?? '—'}</b>
                    </td>

                    <td>
                      <div className="audit-actor">
                        <b>{actorName(log)}</b>

                        {log.user_id && (
                          <small>
                            {actors[log.user_id]?.email ??
                              `ID: ${log.user_id.slice(0, 8)}…`}
                          </small>
                        )}

                        {!log.user_id && (
                          <small>
                            No authenticated user ID recorded
                          </small>
                        )}
                      </div>
                    </td>

                    <td>
                      <code className="audit-record-id">
                        {log.record_id ?? '—'}
                      </code>
                    </td>

                    <td>
                      <span className="audit-date">
                        {formatDate(log.created_at)}
                      </span>
                    </td>

                    <td>
                      <button
                        className="audit-details-btn"
                        onClick={() => toggleDetails(log.id)}
                      >
                        {expanded.includes(log.id)
                          ? 'Hide details'
                          : 'View details'}
                        <ChevronRight
                          size={15}
                          className={
                            expanded.includes(log.id)
                              ? 'audit-chevron-open'
                              : ''
                          }
                        />
                      </button>
                    </td>
                  </tr>

                  {expanded.includes(log.id) && (
                    <tr key={`${log.id}-details`}>
                      <td colSpan={6}>
                        <div className="audit-expanded">
                          <div className="audit-expanded-heading">
                            <div>
                              <b>Recorded event details</b>
                              <p className="muted">
                                Audit information stored by the database
                                trigger.
                              </p>
                            </div>
                            <ShieldCheck size={18} />
                          </div>

                          <pre className="audit-json">
                            {JSON.stringify(
                              log.details ?? {},
                              null,
                              2
                            )}
                          </pre>

                          <div className="audit-metadata">
                            <span>
                              <b>Audit ID:</b> {log.id}
                            </span>

                            <span>
                              <b>User ID:</b> {log.user_id ?? 'NULL'}
                            </span>

                            <span>
                              <b>Record ID:</b> {log.record_id ?? 'NULL'}
                            </span>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              ))}

              {!loading && filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty">
                    {logs.length
                      ? 'No audit records match your search or filters.'
                      : 'No audit records are currently available to this account.'}
                  </td>
                </tr>
              )}

              {loading && (
                <tr>
                  <td colSpan={6} className="empty">
                    Loading administrative activity…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="table-foot">
          <span>
            Showing {filteredLogs.length} of {logs.length} loaded records
          </span>

          <span>
            Read-only audit history <ShieldCheck size={14} />
          </span>
        </div>
      </section>

      <div className="audit-information">
        <ShieldCheck size={18} />

        <div>
          <b>Audit coverage information</b>

          <p>
            The current database audit trigger records INSERT, UPDATE and
            DELETE events on selected administrative tables. It records
            event labels and identifiers, not complete before-and-after
            database snapshots. A missing user ID means the database did
            not record an authenticated user for that event.
          </p>
        </div>
      </div>

      <p className="footer-note">
        JK SMART SCHOOLS ERP · AUDIT & ACTIVITY · ADMINISTRATIVE
        TRANSPARENCY
      </p>
    </div>
  )
}

/* =========================================================
   USER & ROLE MANAGEMENT
   ========================================================= */

function UserManagement({
  districts,
  zones,
  schools,
  roles,
}: {
  districts: District[]
  zones: Zone[]
  schools: School[]
  roles: UserRole[]
}) {
  const [profiles, setProfiles] = useState<Profile[]>([])

  const [userRoles, setUserRoles] = useState<
    { user_id: string; role: AppRole }[]
  >([])

  const actorRoles = roles.map(item => item.role)
  const isSuperActor = actorRoles.includes('super_admin')
  const allowedCreateRoles: AppRole[] = isSuperActor ? ['district_admin','zone_admin','school_admin','teacher','student','parent'] : actorRoles.includes('district_admin') ? ['zone_admin'] : actorRoles.includes('zone_admin') ? ['school_admin'] : actorRoles.includes('school_admin') ? ['teacher','student'] : actorRoles.includes('teacher') ? ['student'] : []
  const [role, setRole] = useState<AppRole>(allowedCreateRoles[0] ?? 'student')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [districtId, setDistrictId] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [schoolId, setSchoolId] = useState('')
  const [designation, setDesignation] = useState('')
  const [search, setSearch] = useState('')

  const [roleFilter, setRoleFilter] = useState<AppRole | 'all'>('all')
  const [busy, setBusy] = useState(false)
  const [loadingUsers, setLoadingUsers] = useState(true)

  const [notice, setNotice] = useState<{
    kind: 'success' | 'error' | 'info'
    text: string
  } | null>(null)

  const selectedZones = useMemo(
    () => zones.filter(z => !districtId || z.district_id === districtId),
    [zones, districtId]
  )

  const roleCounts = useMemo(
    () => APP_ROLE_COUNTS(profiles, userRoles),
    [profiles, userRoles]
  )

  const filteredProfiles = useMemo(
    () =>
      profiles.filter(profile => {
        const assigned = userRoles.filter(
          item => item.user_id === profile.id
        )

        const matchesRole =
          roleFilter === 'all' ||
          assigned.some(item => item.role === roleFilter)

        const haystack =
          `${profile.full_name} ${profile.email ?? ''} ${
            profile.phone ?? ''
          }`.toLowerCase()

        return matchesRole && haystack.includes(search.toLowerCase())
      }),
    [profiles, userRoles, roleFilter, search]
  )

  async function loadUsers() {
    if (!supabase) return

    setLoadingUsers(true)

    const [profileResult, roleResult, roleCatalog] =
      await Promise.all([
        supabase
          .from('profiles')
          .select(
            'id,full_name,email,phone,is_active,created_at'
          )
          .order('created_at', { ascending: false }),

        supabase
          .from('user_roles')
          .select('user_id,roles!inner(role_name)'),

        supabase.from('roles').select('role_name'),
      ])

    if (
      profileResult.error ||
      roleResult.error ||
      roleCatalog.error
    ) {
      setNotice({
        kind: 'error',
        text:
          profileResult.error?.message ??
          roleResult.error?.message ??
          roleCatalog.error?.message ??
          'Could not load user records.',
      })
    } else {
      setProfiles((profileResult.data ?? []) as Profile[])

      setUserRoles(
        (roleResult.data ?? [])
          .map((row: any) => ({
            user_id: row.user_id,
            role: (
              Array.isArray(row.roles)
                ? row.roles[0]?.role_name
                : row.roles?.role_name
            ) as AppRole,
          }))
          .filter((row: { role: AppRole }) => Boolean(row.role))
      )
    }

    setLoadingUsers(false)
  }

  useEffect(() => {
    void loadUsers()
  }, [])

  function resetForm() {
    setFullName('')
    setEmail('')
    setPhone('')
    setPassword('')
    setDistrictId('')
    setZoneId('')
    setSchoolId('')
    setDesignation('')
  }

  async function createUser(e: FormEvent) {
    e.preventDefault()

    if (!supabase) return

    if (role === 'student') {
      setNotice({
        kind: 'info',
        text:
          'Student username creation is intentionally held for the next approved database step. It needs a protected username mapping table; no student account has been created.',
      })
      return
    }

    setBusy(true)
    setNotice(null)

    try {
      const { data, error } =
        await supabase.functions.invoke('admin-create-user', {
          body: {
            role,
            fullName: fullName.trim(),
            email: email.trim() || undefined,
            phone: phone.trim() || undefined,
            password,
            districtId: districtId || undefined,
            zoneId: zoneId || undefined,
            schoolId: schoolId || undefined,
            designation: designation.trim() || undefined,
          },
        })

      if (error) {
        const context = (error as any).context
        let detail = error.message

        try {
          if (context?.json) {
            const body = await context.json()
            detail = body.error ?? body.message ?? detail
          }
        } catch {
          // Retain SDK message.
        }

        throw new Error(detail)
      }

      if (data?.error) throw new Error(data.error)

      setNotice({
        kind: 'success',
        text: `${ROLE_LABELS[role]} account created successfully. The existing database trigger created its profile. Provide the initial password to the user through a secure channel.`,
      })

      resetForm()
      await loadUsers()
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Account creation failed.',
      })
    } finally {
      setBusy(false)
    }
  }

  const activeCount = profiles.filter(
    profile => profile.is_active !== false
  ).length

  return (
    <div className="content user-management-content">
      <section className="user-page-intro">
        <div>
          <p className="eyebrow">
            SUPER ADMINISTRATOR · ACCESS CONTROL
          </p>

          <h1>User & Role Management</h1>

          <p>
            Provision authorised accounts and review the user directory.
            Privileged operations run through a protected Supabase Edge
            Function.
          </p>
        </div>

        <div className="user-intro-icon">
          <UserCog size={34} />
        </div>
      </section>

      <div className="stats-grid stats-grid-four user-stats">
        <Stat
          icon={<Users />}
          label="Total profiles"
          value={profiles.length}
        />

        <Stat
          icon={<CheckCircle2 />}
          label="Active profiles"
          value={activeCount}
        />

        <Stat
          icon={<ShieldCheck />}
          label="Assigned roles"
          value={userRoles.length}
        />

        <Stat
          icon={<GraduationCap />}
          label="Student profiles"
          value={roleCounts.student}
        />
      </div>

      <div className="user-layout-grid">
        <section className="panel create-user-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">NEW ACCOUNT</p>
              <h3>Create a user</h3>
              <p className="muted">
                The selected role determines the login identifier and
                assignment fields.
              </p>
            </div>
            <UserPlus />
          </div>

          <form className="stack-form" onSubmit={createUser}>
            <label>
              User category
              <select
                value={role}
                onChange={e => {
                  setRole(e.target.value as AppRole)
                  setNotice(null)
                }}
              >
                {allowedCreateRoles.map(value => (
                  <option key={value} value={value}>{ROLE_LABELS[value]}</option>
                ))}
              </select>
            </label>

            <label>
              Full name
              <input
                required
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                placeholder="Enter full legal name"
                autoComplete="name"
              />
            </label>

            {role === 'parent' ? (
              <label>
                <span className="field-label-icon">
                  <Phone size={14} /> Mobile number (international format)
                </span>

                <input
                  required
                  type="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="+91XXXXXXXXXX"
                  autoComplete="tel"
                />
              </label>
            ) : ( 
              <label>
                <span className="field-label-icon">
                  <Mail size={14} /> Email address
                </span>

                <input
                  required
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  autoComplete="email"
                />
              </label>
            )}

            <label>
              <span className="field-label-icon">
                <KeyRound size={14} /> Initial password
              </span>

              <input
                required
                type="password"
                minLength={10}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 10 characters"
                autoComplete="new-password"
              />
            </label>

            {role === 'district_admin' && (
              <label>
                Assigned district
                <select
                  required
                  value={districtId}
                  onChange={e => setDistrictId(e.target.value)}
                >
                  <option value="">Select district</option>

                  {districts.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name} — {d.state}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {(role === 'zone_admin' || role === 'school_admin') && (
              <>
                <label>
                  District filter
                  <select
                    value={districtId}
                    onChange={e => {
                      setDistrictId(e.target.value)
                      setZoneId('')
                    }}
                  >
                    <option value="">All districts</option>

                    {districts.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Assigned zone
                  <select
                    required
                    value={zoneId}
                    onChange={e => setZoneId(e.target.value)}
                  >
                    <option value="">Select zone</option>

                    {selectedZones.map(z => (
                      <option key={z.id} value={z.id}>
                        {z.name} — {z.district}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            {(role === 'school_admin' || role === 'teacher' || role === 'student') && (
              <>
                <label>
                  District filter
                  <select
                    value={districtId}
                    onChange={e => {
                      setDistrictId(e.target.value)
                      setZoneId('')
                      setSchoolId('')
                    }}
                  >
                    <option value="">All districts</option>

                    {districts.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Zone filter
                  <select
                    value={zoneId}
                    onChange={e => {
                      setZoneId(e.target.value)
                      setSchoolId('')
                    }}
                  >
                    <option value="">All zones</option>

                    {selectedZones.map(z => (
                      <option key={z.id} value={z.id}>
                        {z.name} — {z.district}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Assigned school
                  <select
                    required
                    value={schoolId}
                    onChange={e => setSchoolId(e.target.value)}
                  >
                    <option value="">Select school</option>

                    {schools
                      .filter(s => !zoneId || s.zone_id === zoneId)
                      .map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.udise_code})
                        </option>
                      ))}
                  </select>
                </label>

                {role === 'teacher' && (
                  <label>
                    Designation (optional)
                    <input
                      value={designation}
                      onChange={e => setDesignation(e.target.value)}
                      placeholder="e.g. General Teacher"
                    />
                  </label>
                )}
              </>
            )}

            {role === 'student' && (
              <div className="notice warning">
                <LockKeyhole size={17} />
                <span>
                  Student usernames will be generated globally. This
                  option remains read-only until the protected username
                  mapping schema is approved and installed.
                </span>
              </div>
            )}

            {role === 'parent' && (
              <div className="notice warning">
                <Phone size={17} />
                <span>
                  Phone/password account provisioning requires Supabase
                  Phone provider support. Child linking will be enabled
                  after student accounts are provisioned.
                </span>
              </div>
            )}

            {notice && (
              <div
                className={`notice ${
                  notice.kind === 'error' ? 'warning' : ''
                }`}
              >
                <AlertTriangle size={17} />
                <span>{notice.text}</span>
              </div>
            )}

            <button
              className="primary-btn"
              disabled={
                busy ||
                !fullName.trim() ||
                !password ||
                (role === 'parent'
                  ? !phone.trim()
                  : role !== 'student' && !email.trim()) ||
                (role === 'district_admin' && !districtId) ||
                (role === 'zone_admin' && !zoneId) ||
                (role === 'school_admin' && !zoneId) ||
                (
                  (role === 'school_admin' || role === 'teacher' || role === 'student') &&
                  !schoolId
                )
              }
            >
              <Plus size={16} />
              {busy ? 'Creating account…' : 'Create authorised account'}
            </button>

            <p className="form-footnote">
              <ShieldCheck size={14} />
              Account creation follows your assigned district, zone or school scope.
              The server validates every request; the service-role key never reaches the browser.
            </p>
          </form>
        </section>

        <section className="panel user-directory-panel">
          <div className="panel-heading directory-heading">
            <div>
              <p className="eyebrow">ACCOUNT DIRECTORY</p>
              <h3>Registered users</h3>
              <p className="muted">
                Profile and role data are read under your existing
                Super Admin RLS policies.
              </p>
            </div>

            <button
              className="icon-btn"
              onClick={() => void loadUsers()}
              title="Refresh users"
            >
              <RefreshCw size={16} />
            </button>
          </div>

          <div className="directory-tools user-directory-tools">
            <label className="search-box">
              <Search size={16} />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search name, email or phone"
              />
            </label>

            <label className="filter-select">
              <Filter size={14} />

              <select
                value={roleFilter}
                onChange={e =>
                  setRoleFilter(e.target.value as AppRole | 'all')
                }
              >
                <option value="all">All roles</option>

                {Object.entries(ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="user-mobile-cards">
            {filteredProfiles.map(profile => {
              const assigned = userRoles.filter(item => item.user_id === profile.id)
              return (
                <article className="user-mobile-card" key={`mobile-${profile.id}`}>
                  <div className="user-mobile-card-head"><div><b>{profile.full_name || 'Unnamed user'}</b><small>{profile.id.slice(0, 8)}…</small></div><span className={profile.is_active === false ? 'status' : 'status active'}>{profile.is_active === false ? 'Inactive' : 'Active'}</span></div>
                  <div className="user-mobile-detail"><span>Login ID</span><b>{profile.email ?? profile.phone ?? 'Not set'}</b></div>
                  <div className="user-mobile-detail"><span>Role</span><div className="role-chip-list">{assigned.length ? assigned.map(item => <span className="role-chip" key={item.role}>{ROLE_LABELS[item.role] ?? item.role}</span>) : <span className="status">No role</span>}</div></div>
                </article>
              )
            })}
            {!loadingUsers && !filteredProfiles.length && <div className="empty">{profiles.length ? 'No users match these filters.' : 'No profiles are visible to this account.'}</div>}
            {loadingUsers && <div className="empty">Loading user directory…</div>}
          </div>

          <div className="table-wrap user-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Login ID</th>
                  <th>Role</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {filteredProfiles.map(profile => {
                  const assigned = userRoles.filter(
                    item => item.user_id === profile.id
                  )

                  return (
                    <tr key={profile.id}>
                      <td>
                        <b>{profile.full_name}</b>
                        <small>{profile.id.slice(0, 8)}…</small>
                      </td>

                      <td>
                        {profile.email ?? profile.phone ?? 'Not set'}
                      </td>

                      <td>
                        <div className="role-chip-list">
                          {assigned.map(item => (
                            <span
                              className="role-chip"
                              key={item.role}
                            >
                              {ROLE_LABELS[item.role] ?? item.role}
                            </span>
                          ))}

                          {!assigned.length && (
                            <span className="status">No role</span>
                          )}
                        </div>
                      </td>

                      <td>
                        <span
                          className={
                            profile.is_active === false
                              ? 'status'
                              : 'status active'
                          }
                        >
                          {profile.is_active === false
                            ? 'Inactive'
                            : 'Active'}
                        </span>
                      </td>
                    </tr>
                  )
                })}

                {!loadingUsers && !filteredProfiles.length && (
                  <tr>
                    <td colSpan={4} className="empty">
                      {profiles.length
                        ? 'No users match these filters.'
                        : 'No profiles are visible to this account.'}
                    </td>
                  </tr>
                )}

                {loadingUsers && (
                  <tr>
                    <td colSpan={4} className="empty">
                      Loading user directory…
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="table-foot">
            <span>
              Showing {filteredProfiles.length} of {profiles.length} profiles
            </span>
            <span>Existing profile records · read only</span>
          </div>

          <div className="role-count-grid">
            {Object.entries(ROLE_LABELS).map(([key, label]) => (
              <div key={key}>
                <span>{label}</span>
                <b>{roleCounts[key as AppRole]}</b>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="user-security-note">
        <ShieldCheck size={18} />

        <div>
          <b>Security boundary</b>

          <span>
            Profile listing is protected by your current RLS policies.
            Account creation is performed by the admin-create-user Edge
            Function after it verifies the caller's Super Administrator
            role. Student username provisioning and account lifecycle
            controls are intentionally not enabled in this first
            implementation stage.
          </span>
        </div>
      </div>

      <p className="footer-note">
        JK SMART SCHOOLS ERP · USER & ROLE MANAGEMENT · PHASE 1
      </p>
    </div>
  )
}

function APP_ROLE_COUNTS(
  profiles: Profile[],
  userRoles: { user_id: string; role: AppRole }[]
) {
  const counts = Object.fromEntries(
    Object.keys(ROLE_LABELS).map(key => [key, 0])
  ) as Record<AppRole, number>

  const profileIds = new Set(profiles.map(profile => profile.id))

  userRoles.forEach(item => {
    if (profileIds.has(item.user_id)) {
      counts[item.role] += 1
    }
  })

  return counts
}

function Stat({
  icon,
  label,
  value,
}: {
  icon: ReactNode
  label: string
  value: number
}) {
  return (
    <div className="stat-card">
      <div className="stat-icon">{icon}</div>

      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  )
}
