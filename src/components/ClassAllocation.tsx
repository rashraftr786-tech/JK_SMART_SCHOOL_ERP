import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, RefreshCw, Search, Users, ArrowRightLeft } from 'lucide-react'
import { supabase } from '../lib/supabase'

type Props = { schoolId: string }
type SessionRow = { id: string; session_name: string; is_current: boolean }
type ClassRow = { id: string; class_name: string; display_order: number }
type StudentRow = { id: string; admission_number: string; first_name: string; middle_name: string | null; last_name: string | null; father_name: string | null; admissions: { id: string; academic_session_id: string; class_id: string; section_id: string | null; admission_status: string; session: { session_name: string } | null; class: { class_name: string } | null }[] }

export default function ClassAllocation({ schoolId }: Props) {
  const [students, setStudents] = useState<StudentRow[]>([])
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [classes, setClasses] = useState<ClassRow[]>([])
  const [query, setQuery] = useState('')
  const [sessionId, setSessionId] = useState('')
  const [classId, setClassId] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [mode, setMode] = useState<'allocate' | 'promote'>('allocate')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<{kind:'success'|'error';text:string}|null>(null)

  const load = async () => {
    if (!supabase) { setNotice({kind:'error',text:'Supabase is not configured.'}); setLoading(false); return }
    setLoading(true); setNotice(null)
    const [s, c, p] = await Promise.all([
      supabase.from('erp_students').select('id,admission_number,first_name,middle_name,last_name,father_name,admissions:erp_student_admissions(id,academic_session_id,class_id,section_id,admission_status,session:erp_academic_sessions(session_name),class:erp_school_classes(class_name))').eq('school_id',schoolId).eq('is_active',true).order('first_name'),
      supabase.from('erp_school_classes').select('id,class_name,display_order').eq('school_id',schoolId).eq('is_active',true).order('display_order'),
      supabase.from('erp_academic_sessions').select('id,session_name,is_current').eq('school_id',schoolId).eq('is_active',true).order('start_date',{ascending:false}),
    ])
    const err=s.error||c.error||p.error
    if(err) setNotice({kind:'error',text:err.message})
    else {
      setStudents((s.data||[]) as unknown as StudentRow[]); setClasses(c.data||[]); setSessions(p.data||[])
      const current=(p.data||[]).find(x=>x.is_current)
      if(current) setSessionId(current.id)
      else if(p.data?.[0]) setSessionId(p.data[0].id)
    }
    setLoading(false)
  }
  useEffect(()=>{void load()},[schoolId])

  const currentAdmission = (student:StudentRow) => [...(student.admissions||[])].sort((a,b)=>Number(b.session?.session_name?.replace(/\D/g,'' )||0)-Number(a.session?.session_name?.replace(/\D/g,'')||0))[0]
  const visible = useMemo(()=>students.filter(s=>`${s.first_name} ${s.middle_name||''} ${s.last_name||''} ${s.father_name||''} ${s.admission_number}`.toLowerCase().includes(query.toLowerCase().trim())),[students,query])
  const targetSession=sessions.find(s=>s.id===sessionId)

  const apply = async () => {
    if(!supabase||!selected.length||!sessionId||!classId) return
    setBusy(true); setNotice(null)
    const client=supabase
    try {
      const selectedRows=selected.map(id=>students.find(s=>s.id===id)!).filter(Boolean)
      // Preflight the whole selection before making the first write.
      if(mode==='allocate') {
        const missing=selectedRows.filter(student=>!(student.admissions||[]).some(a=>a.academic_session_id===sessionId))
        if(missing.length) throw new Error(`No admission exists in ${targetSession?.session_name} for: ${missing.map(s=>s.first_name+' '+(s.last_name||'')).join(', ')}. Use Promotion / Enrolment for these students.`)
        for(const student of selectedRows) {
          const admission=student.admissions.find(a=>a.academic_session_id===sessionId)!
          const {error}=await client.from('erp_student_admissions').update({class_id:classId}).eq('id',admission.id).eq('school_id',schoolId)
          if(error) throw error
        }
        setNotice({kind:'success',text:`Class allocation updated for ${selected.length} student(s).`})
      } else {
        const already=selectedRows.filter(student=>(student.admissions||[]).some(a=>a.academic_session_id===sessionId))
        if(already.length) throw new Error(`These students already have an admission in ${targetSession?.session_name}: ${already.map(s=>s.first_name+' '+(s.last_name||'')).join(', ')}. Choose Allocate instead.`)
        for(const student of selectedRows) {
          const {error}=await client.from('erp_student_admissions').insert({school_id:schoolId,student_id:student.id,academic_session_id:sessionId,class_id:classId,admission_date:new Date().toISOString().slice(0,10),admission_status:'confirmed',is_transfer_student:false})
          if(error) throw error
        }
        setNotice({kind:'success',text:`Created ${selected.length} new session enrolment(s). Earlier academic history was preserved.`})
      }
      setSelected([]); await load()
    } catch(e:any) { setNotice({kind:'error',text:e?.message||'The operation could not be completed. Review the selected students and permissions.'}); await load() }
    finally { setBusy(false) }
  }

  return <section className="panel class-allocation-panel">
    <div className="school-page-heading"><p className="eyebrow">ACADEMIC OPERATIONS · UPDATE 3</p><h1>Class allocation & student promotion</h1><p>Allocate students to a class for an existing session, or enrol them in a new academic session while preserving earlier admission history.</p></div>
    <div className="school-stat-grid"><article className="school-stat-card"><span className="school-stat-icon"><Users size={20}/></span><div><small>Active students</small><strong>{students.length}</strong><p>School-scoped student records</p></div></article><article className="school-stat-card"><span className="school-stat-icon blue"><ArrowRightLeft size={20}/></span><div><small>Academic sessions</small><strong>{sessions.length}</strong><p>Active sessions available</p></div></article><article className="school-stat-card"><span className="school-stat-icon amber"><CheckCircle2 size={20}/></span><div><small>Classes</small><strong>{classes.length}</strong><p>Active classes available</p></div></article></div>
    <div className="class-allocation-controls">
      <label>Operation<select value={mode} onChange={e=>setMode(e.target.value as 'allocate'|'promote')}><option value="allocate">Allocate / change class in selected session</option><option value="promote">Promote / enrol into another session</option></select></label>
      <label>Academic session<select value={sessionId} onChange={e=>setSessionId(e.target.value)}><option value="">Select session</option>{sessions.map(s=><option key={s.id} value={s.id}>{s.session_name}{s.is_current?' · Current':''}</option>)}</select></label>
      <label>Target class<select value={classId} onChange={e=>setClassId(e.target.value)}><option value="">Select class</option>{classes.map(c=><option key={c.id} value={c.id}>{c.class_name}</option>)}</select></label>
      <label className="class-search"><span>Find students</span><div><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, admission no. or father name"/></div></label>
    </div>
    {mode==='promote'&&<div className="notice"><AlertCircle size={17}/><span>Promotion creates a new admission-history record in the selected session. It does not delete or overwrite previous sessions. Confirm that the target session is correct before proceeding.</span></div>}
    {notice&&<div className={`notice ${notice.kind==='error'?'warning':'success'}`}><AlertCircle size={17}/><span>{notice.text}</span></div>}
    <div className="class-allocation-toolbar"><b>{selected.length} selected</b><div><button className="icon-btn" onClick={()=>setSelected(visible.map(s=>s.id))}>Select visible</button><button className="icon-btn" onClick={()=>setSelected([])}>Clear</button><button className="icon-btn" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Refresh</button></div></div>
    {loading?<div className="school-loading">Loading school students…</div>:<div className="class-allocation-list">{visible.map(student=>{const admission=currentAdmission(student);const checked=selected.includes(student.id);return <label className={`class-allocation-row ${checked?'selected':''}`} key={student.id}><input type="checkbox" checked={checked} onChange={e=>setSelected(old=>e.target.checked?[...old,student.id]:old.filter(id=>id!==student.id))}/><span className="class-student-main"><b>{[student.first_name,student.middle_name,student.last_name].filter(Boolean).join(' ')}</b><small>Adm. No. {student.admission_number} · Father: {student.father_name||'—'}</small></span><span className="class-student-current">{admission?.class?.class_name||'No class'}<small>{admission?.session?.session_name||'No admission history'}</small></span></label>})}{!visible.length&&<p className="muted">No students match this search.</p>}</div>}
    <div className="class-allocation-footer"><span>{mode==='allocate'?'Updates the selected session admission only.':'Creates new enrolment rows and preserves earlier records.'}</span><button className="primary-btn" onClick={()=>void apply()} disabled={busy||!selected.length||!sessionId||!classId}>{busy?'Processing…':mode==='allocate'?'Save class allocation':'Confirm promotion / enrolment'}</button></div>
  </section>
}
