import { ActionButton } from '../../../components/ActionButton';
import { InlineNotice, LoadingState } from '../../../components/Feedback';
import { useEffect,useState,type FormEvent } from 'react';
import api from '../../../api/axiosConfig';
interface Status {available:boolean;enabled:boolean;recoveryCodesRemaining:number;enabledAt?:string}
interface Enrollment {secret:string;otpauthUri:string;expiresInSeconds:number}
interface Props {
  busy:boolean;
  perform:(action:()=>Promise<void>)=>Promise<void>;
  onRecoveryPending:(value:boolean)=>void;
  onSecurityChanged:()=>void;
}
export function MfaSettings({busy,perform,onRecoveryPending,onSecurityChanged}:Props){
  const [status,setStatus]=useState<Status|null>(null);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState('');
  const [password,setPassword]=useState('');
  const [code,setCode]=useState('');
  const [enrollment,setEnrollment]=useState<Enrollment|null>(null);
  const [recovery,setRecovery]=useState<string[]>([]);
  const [acknowledged,setAcknowledged]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    void api.get<{data:Status}>('/auth/mfa/status',{signal:controller.signal})
      .then(({data})=>{if(!controller.signal.aborted)setStatus(data.data)})
      .catch(()=>{if(!controller.signal.aborted)setLoadError('Unable to load authenticator settings. Reopen Security to retry.')})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false)});
    return ()=>controller.abort();
  },[]);
  function begin(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    void perform(async()=>{
      const {data}=await api.post<{data:Enrollment}>('/auth/mfa/enroll',{password});
      setEnrollment(data.data);setPassword('');setCode('');
    });
  }
  function confirm(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    void perform(async()=>{
      const {data}=await api.post<{data:{enabled:boolean;recoveryCodes:string[]}}>('/auth/mfa/confirm',{code:code.trim()});
      if(!data.data.enabled||data.data.recoveryCodes.length!==8)throw new Error('Unexpected authenticator response');
      onRecoveryPending(true);
      setEnrollment(null);setCode('');setPassword('');setRecovery(data.data.recoveryCodes);
      setStatus(current=>current?{...current,enabled:true,recoveryCodesRemaining:data.data.recoveryCodes.length}:current);
    });
  }
  function disable(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    void perform(async()=>{
      await api.post('/auth/mfa/disable',{password,code:code.trim()});
      setPassword('');setCode('');onSecurityChanged();
    });
  }
  return <section className="profile-section" aria-labelledby="mfa-settings-heading">
    <div className="section-heading">
      <h3 id="mfa-settings-heading">Authenticator protection</h3>
      <p>Require a time-based authenticator code or a single-use recovery code after your password.</p>
    </div>
    {loading&&<LoadingState label="Loading authenticator settings…" />}
    {loadError&&<InlineNotice tone="danger">{loadError}</InlineNotice>}
    {recovery.length>0?<div className="profile-section">
      <InlineNotice tone="success">Authenticator protection enabled. Previous sessions have been revoked.</InlineNotice>
      <p className="profile-hint">Save these one-use recovery codes in a secure place. They are shown only now. Do not share them.</p>
      <label htmlFor="mfa-recovery-codes">Recovery codes</label>
      <textarea id="mfa-recovery-codes" readOnly rows={8} value={recovery.join('\n')} />
      <label className="pmo-native-option"><input type="checkbox" checked={acknowledged} onChange={event=>setAcknowledged(event.target.checked)}/> I have saved my recovery codes.</label>
      <ActionButton variant="primary" disabled={!acknowledged||busy} onClick={onSecurityChanged}>Done — sign out</ActionButton>
    </div>:status&&!loading&&<>
      <p className="profile-hint">{status.enabled?'Enabled · '+status.recoveryCodesRemaining+' unused recovery codes':'Not enabled'}</p>
      {!status.available?<InlineNotice tone="danger">Authenticator protection is not configured on this server. Contact your administrator.</InlineNotice>:status.enabled?
        <form className="profile-section" onSubmit={disable}>
          <p className="profile-hint">Disabling protection requires your password and an authenticator or unused recovery code. All existing sessions will be revoked.</p>
          <label htmlFor="mfa-settings-password">Authenticator settings password</label>
          <input id="mfa-settings-password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required disabled={busy}/>
          <label htmlFor="mfa-settings-code">Authenticator or recovery code</label>
          <input id="mfa-settings-code" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)} required maxLength={32} disabled={busy}/>
          <ActionButton type="submit" variant="danger" disabled={busy||!password||code.trim().length<6}>Disable authenticator protection</ActionButton>
        </form>:enrollment?
        <form className="profile-section" onSubmit={confirm}>
          <p className="profile-hint">In your authenticator app, add a time-based account named PMO Portal with the setup key below. Complete setup within 10 minutes.</p>
          <label htmlFor="mfa-setup-key">Authenticator setup key</label>
          <input id="mfa-setup-key" readOnly value={enrollment.secret} autoComplete="off"/>
          <label htmlFor="mfa-enrollment-code">Six-digit authenticator code</label>
          <input id="mfa-enrollment-code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)} required maxLength={6} disabled={busy}/>
          <div className="profile-actions"><ActionButton disabled={busy} onClick={()=>{setEnrollment(null);setCode('')}}>Cancel setup</ActionButton>
          <ActionButton type="submit" variant="primary" disabled={busy||!/^\d{6}$/.test(code)}>Confirm authenticator setup</ActionButton></div>
        </form>:
        <form className="profile-section" onSubmit={begin}>
          <label htmlFor="mfa-settings-password">Authenticator settings password</label>
          <input id="mfa-settings-password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required disabled={busy}/>
          <ActionButton type="submit" variant="primary" disabled={busy||!password}>Set up authenticator protection</ActionButton>
        </form>}
    </>}
  </section>;
}
