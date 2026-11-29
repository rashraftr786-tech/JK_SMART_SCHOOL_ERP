import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, CheckCheck, RefreshCw, Save, Search, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'

type SessionRow = { id: string; session_name: string; is_current: boolean }
type ClassRow = { id: string; class_name: string; display_order: number }
type StudentRow = { id: string; admission_number: string | null; first_name: string; middle_name: string | null; last_name: string | null; father_name: string | null }
type AdmissionRow = { id: string; student_id: string; admission_status: string; student: StudentRow | null }
type Status = 'present' | 'absent' | 'leave'
type AttendanceRow = { admission_id: string; attendance_status: Status; remarks: string | null }
type Notice = { kind: 'success' | 'error'; text: string }

const localDate = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}
const fullName = (s: StudentRow) => [s.first_name,s.middle_name,s.last_name].filter(Boolean).join(' ')

export default function StudentAttendance({ schoolId }: { schoolId: string }) {
  const [sessions,setSessions] = useState<SessionRow[]>([])
  const [classes,setClasses] = useState<ClassRow[]>([])
  const [sessionId,setSessionId] = useState('')
  const [classId,setClassId] = useState('')
  const [date,setDate] = useState(localDate())
  const [admissions,setAdmissions] = useState<AdmissionRow[]>([])
  const [marks,setMarks] = useState<Record<string,Status>>({})
  const [remarks,setRemarks] = useState<Record<string,string>>({})
  const [query,setQuery] = useState('')
  const [loading,setLoading] = useState(true)
  const [saving,setSaving] = useState(false)
  const [notice,setNotice] = useState<Notice|null>(null)

  async function loadOptions() {
    if (!supabase) { setNotice({kind:'error',text:'Supabase is not configured.'}); setLoading(false); return }
    setLoading(true)
    const [ss,cc] = await Promise.all([
      supabase.from('erp_academic_sessions').select('id,session_name,is_current').eq('school_id',schoolId).eq('is_active',true).order('start_date',{ascending:false}),
      supabase.from('erp_school_classes').select('id,class_name,display_order').eq('school_id',schoolId).eq('is_active',true).order('display_order')
    ])
    if (ss.error || cc.error) { setSessions([]); setClasses([]); setSessionId(''); setClassId(''); setAdmissions([]); setNotice({kind:'error',text:(ss.error||cc.error)!.message}); setLoading(false); return }
    setSessions(ss.data||[]); setClasses(cc.data||[])
    const current=(ss.data||[]).find(x=>x.is_current) || ss.data?.[0]
    if (current) setSessionId(current.id)
    setClassId(cc.data?.[0]?.id || '')
    setLoading(false)
  }

  async function loadRegister() {
    if (!supabase || !sessionId || !classId || !date) return
    setLoading(true); setNotice(null)
    const [ar, mr] = await Promise.all([
      supabase.from('erp_student_admissions')
        .select('id,student_id,admission_status,student:erp_students!inner(id,admission_number,first_name,middle_name,last_name,father_name)')
        .eq('school_id',schoolId).eq('academic_session_id',sessionId).eq('class_id',classId)
        .in('admission_status',['provisionally_admitted','confirmed']),
      supabase.from('erp_student_attendance').select('admission_id,attendance_status,remarks')
        .eq('school_id',schoolId).eq('academic_session_id',sessionId).eq('class_id',classId).eq('attendance_date',date)
    ])
    if (ar.error || mr.error) { setNotice({kind:'error',text:(ar.error||mr.error)!.message}); setLoading(false); return }
    const list=(ar.data||[]) as unknown as AdmissionRow[]
    const existing=(mr.data||[]) as AttendanceRow[]
    const next:Record<string,Status>={}
    const note:Record<string,string>={}
    existing.forEach(x=>{next[x.admission_id]=x.attendance_status;note[x.admission_id]=x.remarks||''})
    setAdmissions(list); setMarks(next); setRemarks(note); setLoading(false)
  }

  useEffect(()=>{void loadOptions()},[schoolId])
  useEffect(()=>{if(sessionId && classId) void loadRegister()},[schoolId,sessionId,classId,date])

  const visible=useMemo(()=>admissions.filter(a=>{
    const s=a.student; if(!s) return false
    const hay=[fullName(s),s.admission_number||'',s.father_name||''].join(' ').toLowerCase()
    return hay.includes(query.toLowerCase())
  }),[admissions,query])
  const counts=useMemo(()=>({
    present:admissions.filter(a=>marks[a.id]==='present').length,
    absent:admissions.filter(a=>marks[a.id]==='absent').length,
    leave:admissions.filter(a=>marks[a.id]==='leave').length,
    pending:admissions.filter(a=>!marks[a.id]).length
  }),[marks,admissions])

  const setAllPresent=()=>setMarks(Object.fromEntries(admissions.map(a=>[a.id,'present' as Status])))
  async function save() {
    if(!supabase || !sessionId || !classId) return
    if(date>localDate()) {setNotice({kind:'error',text:'Future-date attendance is not allowed.'});return}
    const incomplete=admissions.filter(a=>!marks[a.id])
    if(incomplete.length){setNotice({kind:'error',text:`Mark attendance for all ${incomplete.length} remaining student(s) before saving.`});return}
    setSaving(true);setNotice(null)
    const {data:{user}}=await supabase.auth.getUser()
    const rows=admissions.map(a=>({
      school_id:schoolId,student_id:a.student_id,admission_id:a.id,academic_session_id:sessionId,class_id:classId,
      attendance_date:date,attendance_status:marks[a.id],remarks:(remarks[a.id]||'').trim()||null,
      marked_by:user?.id||null,updated_at:new Date().toISOString()
    }))
    const {error}=await supabase.from('erp_student_attendance').upsert(rows,{onConflict:'admission_id,attendance_date'})
    if(error) setNotice({kind:'error',text:error.message})
    else setNotice({kind:'success',text:`Attendance saved for ${rows.length} student(s).`})
    setSaving(false)
    if(!error) void loadRegister()
  }

  return <section className="panel attendance-panel">
    <div className="attendance-heading"><div><p className="eyebrow">SCHOOL ATTENDANCE REGISTER</p><h1>Student attendance</h1><p className="muted">Record and review daily attendance for an academic class.</p></div><button className="secondary-btn" onClick={()=>void loadRegister()} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
    <div className="attendance-filters">
      <label><span><CalendarDays size={15}/> Attendance date</span><input type="date" value={date} max={localDate()} onChange={e=>setDate(e.target.value)}/></label>
      <label><span>Academic session</span><select value={sessionId} onChange={e=>setSessionId(e.target.value)}>{sessions.map(s=><option key={s.id} value={s.id}>{s.session_name}{s.is_current?' (Current)':''}</option>)}</select></label>
      <label><span>Class</span><select value={classId} onChange={e=>setClassId(e.target.value)}>{classes.map(c=><option key={c.id} value={c.id}>{c.class_name}</option>)}</select></label>
    </div>
    <div className="attendance-stats">
      <div><b>{admissions.length}</b><span>Total students</span></div><div><b>{counts.present}</b><span>Present</span></div><div><b>{counts.absent}</b><span>Absent</span></div><div><b>{counts.leave}</b><span>On leave</span></div><div><b>{counts.pending}</b><span>Unmarked</span></div>
    </div>
    <div className="attendance-toolbar"><label className="attendance-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search student or admission number"/></label><button className="secondary-btn" onClick={setAllPresent} disabled={!admissions.length}><CheckCheck size={16}/> Mark all present</button></div>
    {notice&&<div className={`notice ${notice.kind==='error'?'error':'success'}`}>{notice.text}</div>}
    {loading?<div className="empty-state">Loading attendance register…</div>:!sessionId||!classId?<div className="empty-state">Create an active academic session and class before recording attendance.</div>:!admissions.length?<div className="empty-state"><Users size={24}/> No provisionally admitted or confirmed students are allocated to this class for the selected session.</div>:
    <div className="attendance-list">{visible.map((a,index)=>{const s=a.student!;return <article className="attendance-student" key={a.id}><div className="attendance-student-main"><span className="attendance-number">{index+1}</span><div><b>{fullName(s)}</b><small>Admission: {s.admission_number||'Not recorded'}{s.father_name?` · Parent: ${s.father_name}`:''}</small></div></div><div className="attendance-controls"><div className="attendance-statuses">{(['present','absent','leave'] as Status[]).map(st=><button key={st} type="button" className={`attendance-status ${marks[a.id]===st?'selected '+st:''}`} onClick={()=>setMarks(v=>({...v,[a.id]:st}))}>{st==='present'?'Present':st==='absent'?'Absent':'Leave'}</button>)}</div><input aria-label={`Remarks for ${fullName(s)}`} className="attendance-remarks" value={remarks[a.id]||''} onChange={e=>setRemarks(v=>({...v,[a.id]:e.target.value}))} placeholder="Optional remark"/></div></article>})}</div>}
    <div className="attendance-footer"><span>{Object.keys(marks).length} of {admissions.length} marked</span><button className="primary-btn" onClick={()=>void save()} disabled={saving||loading||!admissions.length}><Save size={17}/>{saving?'Saving…':'Save attendance'}</button></div>
  </section>
}
