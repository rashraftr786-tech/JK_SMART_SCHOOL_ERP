import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Download, FileSpreadsheet, Upload, AlertCircle, CheckCircle2 } from 'lucide-react'
import * as XLSX from 'xlsx'
import { supabase } from '../lib/supabase'
import type { Session } from '@supabase/supabase-js'

type SessionRow={id:string;session_name:string;is_current:boolean}
type ClassRow={id:string;class_name:string;display_order:number}
type Props={schoolId:string;session:Session;sessions:SessionRow[];classes:ClassRow[];onImported:()=>Promise<void>;open:boolean}
type Row=Record<string,string>
type Preview={row:Row;number:number;errors:string[]}
const FIELDS=['admission_number','first_name','middle_name','last_name','gender','date_of_birth','date_of_birth_in_words','father_name','mother_name','guardian_name','guardian_relationship','father_phone','mother_phone','contact_email','residential_address','tehsil','district','category','blood_group','ration_card_number','ration_card_type','pen_number','admission_date','academic_session','class_name','admission_status','is_transfer_student','transfer_certificate_number','remarks']
const SAMPLE={admission_number:'OLD-001',first_name:'Amina',middle_name:'',last_name:'Bashir',gender:'Female',date_of_birth:'2018-05-12',date_of_birth_in_words:'',father_name:'Bashir Ahmad',mother_name:'',guardian_name:'',guardian_relationship:'',father_phone:'',mother_phone:'',contact_email:'',residential_address:'Village',tehsil:'',district:'',category:'',blood_group:'',ration_card_number:'',ration_card_type:'',pen_number:'',admission_date:'2022-04-01',academic_session:'2022-23',class_name:'Class 1',admission_status:'confirmed',is_transfer_student:'false',transfer_certificate_number:'',remarks:'Historical admission'}
const norm=(v:unknown)=>String(v??'').trim().toLowerCase().replace(/[\s-]+/g,'_')
const val=(v:unknown)=>String(v??'').trim()
function dateValue(v:unknown){if(v instanceof Date&&!Number.isNaN(v.getTime()))return `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`;if(typeof v==='number'){const d=XLSX.SSF.parse_date_code(v);return d?`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`:''}const s=val(v);if(!s)return '';if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;const m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:s}
export default function BulkStudentImport({schoolId,session,sessions,classes,onImported,open}:Props){
 const [preview,setPreview]=useState<Preview[]>([]),[fileName,setFileName]=useState(''),[fileSize,setFileSize]=useState(''),[busy,setBusy]=useState(false),[report,setReport]=useState<{created:number;skipped:number;failed:number;messages:string[]}|null>(null),[pickerNotice,setPickerNotice]=useState('')
 const fileInputRef=useRef<HTMLInputElement|null>(null)
 const pickerPendingRef=useRef(false)
 const fileHandledRef=useRef(false)
 const lastDeliveredFileRef=useRef('')
 const focusTimerRef=useRef<number|undefined>(undefined)
 const valid=useMemo(()=>preview.filter((p: Preview)=>!p.errors.length),[preview])
 const template=()=>{const wb=XLSX.utils.book_new();const guide=XLSX.utils.aoa_to_sheet([['JK SMART SCHOOL ERP — Previous Student Import'],['Do not rename headers. Use YYYY-MM-DD dates.'],['Required: admission_number, first_name, academic_session, class_name.'],['Use one row per student admission. Session and class names must already exist in this school.'],['Aadhaar and bank account numbers are intentionally excluded.'],[],FIELDS]);XLSX.utils.book_append_sheet(wb,guide,'Instructions');const ws=XLSX.utils.json_to_sheet([SAMPLE],{header:FIELDS});ws['!cols']=FIELDS.map(x=>({wch:Math.max(16,x.length+2)}));XLSX.utils.book_append_sheet(wb,ws,'Students');XLSX.writeFile(wb,'JK_Smart_School_Previous_Students_Template.xlsx')}
 const parseFile=async(f:File)=>{
  if(!f)return
  fileHandledRef.current=true;pickerPendingRef.current=false;setPickerNotice('');setReport(null);setPreview([]);setFileName(f.name);setFileSize(`${(f.size/1024).toFixed(1)} KB`)
  try{
   if(!/\.(xlsx|xls|csv)$/i.test(f.name))throw Error('Please select an .xlsx, .xls or .csv workbook.')
   const wb=XLSX.read(await f.arrayBuffer(),{type:'array',cellDates:true})
   const sheetName=wb.SheetNames.find(n=>n.trim().toLowerCase()==='students')??wb.SheetNames.find(n=>n.trim().toLowerCase()!=='instructions')??wb.SheetNames[0]
   const sh=sheetName?wb.Sheets[sheetName]:undefined
   if(!sh)throw Error('No student worksheet found.')
   const raw=XLSX.utils.sheet_to_json<Record<string,unknown>>(sh,{defval:'',raw:true})
   if(!raw.length)throw Error('The Students worksheet contains no student rows.')
   const parsed:Preview[]=raw.map((source:Record<string,unknown>,i:number)=>{
    const mapped:Row={}
    Object.entries(source).forEach(([key,value])=>{mapped[norm(key)]=val(value)})
    FIELDS.forEach(key=>{mapped[key]=mapped[key]??''})
    mapped.date_of_birth=dateValue(source.date_of_birth??mapped.date_of_birth)
    mapped.admission_date=dateValue(source.admission_date??mapped.admission_date)
    const errors:string[]=[]
    if(!mapped.admission_number)errors.push('Admission number required')
    if(!mapped.first_name)errors.push('First name required')
    if(!mapped.academic_session)errors.push('Academic session required')
    if(!mapped.class_name)errors.push('Class required')
    for(const key of ['date_of_birth','admission_date'])if(mapped[key]&&!/^\d{4}-\d{2}-\d{2}$/.test(mapped[key]))errors.push(`${key} must be YYYY-MM-DD`)
    if(mapped.admission_status&&!['draft','submitted','under_review','provisionally_admitted','confirmed','rejected','withdrawn'].includes(mapped.admission_status.toLowerCase()))errors.push('Invalid admission_status')
    return {row:mapped,number:i+2,errors}
   })
   const seen=new Set<string>()
   parsed.forEach((item:Preview)=>{const key=item.row.admission_number.trim().toLowerCase();if(key&&seen.has(key))item.errors.push('Duplicate admission number in spreadsheet');if(key)seen.add(key)})
   // Render the preview immediately. Database permission/network failures must never discard a successfully parsed workbook.
   setPreview(parsed)
   if(!supabase){setReport({created:0,skipped:0,failed:0,messages:['Workbook parsed. Database client is not configured; duplicate checking and import are unavailable.']});return}
   const numbers=[...new Set(parsed.map((item:Preview)=>item.row.admission_number).filter(Boolean))]
   try{
    const existing=new Set<string>()
    for(let offset=0;offset<numbers.length;offset+=100){
     const {data,error}=await supabase.from('erp_students').select('admission_number').eq('school_id',schoolId).in('admission_number',numbers.slice(offset,offset+100))
     if(error)throw error
     ;(data??[]).forEach((item:{admission_number:string})=>existing.add(String(item.admission_number).trim().toLowerCase()))
    }
    setPreview(current=>current.map((item:Preview)=>existing.has(item.row.admission_number.trim().toLowerCase())&&!item.errors.includes('Admission number already exists; existing record will not be overwritten')?{...item,errors:[...item.errors,'Admission number already exists; existing record will not be overwritten']}:item))
   }catch(dbError:unknown){
    const message=dbError instanceof Error?dbError.message:String(dbError)
    setReport({created:0,skipped:0,failed:0,messages:[`Workbook was read successfully, but duplicate checking could not be completed: ${message}. Do not import until access is restored.`]})
   }
  }catch(error:unknown){
   const message=error instanceof Error?error.message:String(error)
   setReport({created:0,skipped:0,failed:1,messages:[message||'Could not read workbook.']})
  }finally{if(fileInputRef.current)fileInputRef.current.value=''}
 }
 const acceptPickedFile=(file:File|null,source:string)=>{
  if(file){const signature=`${file.name}:${file.size}:${file.lastModified}`;if(fileHandledRef.current&&lastDeliveredFileRef.current===signature)return;lastDeliveredFileRef.current=signature;fileHandledRef.current=true;pickerPendingRef.current=false}
  if(!file){setPickerDiagnostics(`${source}: browser returned no File object (files.length = 0).`);setPickerNotice('Android returned to the ERP, but no file was delivered to the browser. The workbook has not been uploaded.');return}
  setPickerDiagnostics(`${source}: received ${file.name} (${file.size} bytes; ${file.type||'MIME type not supplied'}).`)
  void parseFile(file)
 }
 const handleFileChange=(e:ChangeEvent<HTMLInputElement>)=>{
  // Read the File synchronously before clearing the native input.
  const input=e.currentTarget
  const file=input.files?.item(0)??null
  acceptPickedFile(file,'change event')
 }
 const openNativePicker=()=>{
  pickerPendingRef.current=true;fileHandledRef.current=false;setPickerNotice('Waiting for Android Documents…');setPickerDiagnostics('Picker opened; waiting for the browser change event.')
  const input=fileInputRef.current
  if(!input){setPickerNotice('The native file input is not mounted. Please close and reopen the import panel.');return}
  input.value=''
  lastDeliveredFileRef.current=''
  input.click()
 }
 const openPicker=async()=>{
  // Prefer the File System Access API when the browser supports it; retain the native input as fallback.
  type PickerWindow=Window & {showOpenFilePicker?: (options?:{multiple?:boolean;types?:{description:string;accept:Record<string,string[]>}[]})=>Promise<{getFile:()=>Promise<File>}[]>}
  const picker=(window as PickerWindow).showOpenFilePicker
  if(typeof picker==='function'){
   pickerPendingRef.current=true;fileHandledRef.current=false;lastDeliveredFileRef.current='';setPickerNotice('Waiting for Android file picker…');setPickerDiagnostics('Using browser file picker API.')
   try{const handles=await picker.call(window,{multiple:false,types:[{description:'Excel workbook',accept:{'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['.xlsx'],'application/vnd.ms-excel':['.xls'],'text/csv':['.csv']}}]});const file=await handles[0]?.getFile();acceptPickedFile(file??null,'File picker API')}catch(error){pickerPendingRef.current=false;if(error instanceof DOMException&&error.name==='AbortError'){setPickerDiagnostics('The file picker was cancelled. No file was received.');setPickerNotice('File selection was cancelled. You can try again.')}else{setPickerDiagnostics(`File picker API failed: ${error instanceof Error?error.message:String(error)}. Falling back to the Android file input.`);openNativePicker()}}
   return
  }
  openNativePicker()
 }

 useEffect(()=>{
  const returned=()=>{
   if(!pickerPendingRef.current)return
   if(focusTimerRef.current!==undefined)window.clearTimeout(focusTimerRef.current)
   focusTimerRef.current=window.setTimeout(()=>{
    if(pickerPendingRef.current&&!fileHandledRef.current){
     pickerPendingRef.current=false
     setPickerNotice('Android Documents returned, but the browser did not deliver a selected file to the import form. The workbook has not been uploaded. Please try Chrome again; if this repeats, share this diagnostic message.')
    }
   },5000)
  }
  window.addEventListener('focus',returned)
  document.addEventListener('visibilitychange',returned)
  return()=>{window.removeEventListener('focus',returned);document.removeEventListener('visibilitychange',returned);if(focusTimerRef.current!==undefined)window.clearTimeout(focusTimerRef.current)}
 },[])
 const run=async()=>{if(!supabase||!valid.length)return;setBusy(true);const out={created:0,skipped:preview.length-valid.length,failed:0,messages:[] as string[]};try{for(const p of valid){const r=p.row,s=sessions.find(x=>x.session_name.toLowerCase()===r.academic_session.toLowerCase()),c=classes.find(x=>x.class_name.toLowerCase()===r.class_name.toLowerCase());if(!s||!c){out.failed++;out.messages.push(`Row ${p.number}: session or class not configured in this school.`);continue}let id='';try{const payload={school_id:schoolId,admission_number:r.admission_number,first_name:r.first_name,middle_name:r.middle_name||null,last_name:r.last_name||null,gender:r.gender||null,date_of_birth:r.date_of_birth||null,date_of_birth_in_words:r.date_of_birth_in_words||null,father_name:r.father_name||null,mother_name:r.mother_name||null,guardian_name:r.guardian_name||null,guardian_relationship:r.guardian_relationship||null,father_phone:r.father_phone||null,mother_phone:r.mother_phone||null,contact_email:r.contact_email||null,residential_address:r.residential_address||null,tehsil:r.tehsil||null,district:r.district||null,category:r.category||null,blood_group:r.blood_group||null,ration_card_number:r.ration_card_number||null,ration_card_type:r.ration_card_type||null,pen_number:r.pen_number||null,joining_class_id:c.id,created_by:session.user.id};const {data,error}=await supabase.from('erp_students').insert(payload).select('id').single();if(error)throw error;id=data.id;const {error:ae}=await supabase.from('erp_student_admissions').insert({school_id:schoolId,student_id:id,academic_session_id:s.id,class_id:c.id,admission_date:r.admission_date||new Date().toISOString().slice(0,10),admission_status:r.admission_status||'confirmed',is_transfer_student:/^(true|yes|1)$/i.test(r.is_transfer_student),transfer_certificate_number:r.transfer_certificate_number||null,remarks:r.remarks||'Imported from historical student register',created_by:session.user.id});if(ae){await supabase.from('erp_students').delete().eq('id',id).eq('school_id',schoolId);throw ae}out.created++}catch(err:any){out.failed++;out.messages.push(`Row ${p.number} (${r.admission_number}): ${err.message??'Import failed'}`)}}setReport(out);if(out.created)await onImported()}finally{setBusy(false)}}
 return <section className="panel bulk-import-panel" hidden={!open} aria-hidden={!open}><div className="bulk-import-heading"><div><h2><FileSpreadsheet size={19}/> Import previous students from Excel</h2><p>Import historical student and admission records into this school's existing register.</p></div><button type="button" className="secondary-btn" onClick={template}><Download size={16}/> Download Excel template</button></div><div className="bulk-file-picker"><button type="button" className="primary-btn" onClick={()=>void openPicker()}><Upload size={17}/> Choose Excel file</button><input ref={fileInputRef} className="bulk-native-file-input bulk-native-file-input-hidden" type="file" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" onInput={(event)=>handleFileChange(event as unknown as ChangeEvent<HTMLInputElement>)} onChange={handleFileChange} aria-label="Choose Excel workbook" tabIndex={-1} />{fileName&&<p className="bulk-selected-file">Selected: <strong>{fileName}</strong> · {fileSize}</p>}<p className="bulk-picker-diagnostics" role="status">File-picker status: {pickerDiagnostics}</p>{pickerNotice&&<div className="adm-notice error" role="status"><span><AlertCircle size={18}/></span><div>{pickerNotice}</div></div>}</div>{fileName&&(!sessions.length||!classes.length)&&<div className="adm-notice error"><span><AlertCircle size={18}/></span><div><b>Academic setup is incomplete.</b><p>Workbook preview is available, but importing historical admissions requires at least one academic session and one active class configured for this school. Current setup: {sessions.length} session(s), {classes.length} active class(es).</p></div></div>}{preview.length>0&&<><div className="bulk-preview-summary"><b>{preview.length} rows</b><span>{valid.length} ready</span><span>{preview.length-valid.length} skipped</span></div><div className="bulk-preview-table-wrap"><table className="bulk-preview-table"><thead><tr><th>Row</th><th>Admission No.</th><th>Student</th><th>Father</th><th>Session</th><th>Class</th><th>Validation</th></tr></thead><tbody>{preview.map(p=><tr key={p.number}><td>{p.number}</td><td>{p.row.admission_number}</td><td>{[p.row.first_name,p.row.middle_name,p.row.last_name].filter(Boolean).join(' ')}</td><td>{p.row.father_name}</td><td>{p.row.academic_session}</td><td>{p.row.class_name}</td><td>{p.errors.length?<span className="bulk-error">{p.errors.join('; ')}</span>:<span className="bulk-valid">Valid</span>}</td></tr>)}</tbody></table></div><button type="button" className="primary-btn" disabled={!valid.length||busy||!sessions.length||!classes.length} onClick={()=>void run()}><Upload size={16}/>{busy?'Importing…':`Import ${valid.length} valid student(s)`}</button></>}{report&&<div className={`adm-notice ${report.failed?'error':'success'}`}><span>{report.failed?<AlertCircle size={18}/>:<CheckCircle2 size={18}/>}</span><div>Created: {report.created} · Skipped: {report.skipped} · Failed: {report.failed}{report.messages.length>0&&<ul>{report.messages.slice(0,30).map((m,i)=><li key={i}>{m}</li>)}</ul>}</div></div>}<p className="bulk-import-safety">Existing student records are never overwritten. Each valid row creates a new student and historical admission. Academic sessions and active classes must already exist and match the names in the workbook. Aadhaar and bank-account numbers are excluded.</p></section>
}
