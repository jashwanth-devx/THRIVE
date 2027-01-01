import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { api, errorMessage } from '../lib/api';
import { Button, Input, Modal } from '../components/ui';

export type Row = Record<string, any>;
export interface LifeData {
  today: string; timezone?:string; stats?: {xp:number}; habits: Row[]; measurements: Row[]; journal: Row[]; focus: Row[];
  goals: Row[]; money: Row[]; savings: Row[]; savingsEvents: Row[]; budgets: Row[]; legacyMoney: Row[]; preferences: Row | null;
  profileDetails: Row|null; badges: Row[]; restores: Row[]; annualGoals: Row[]; meals: Row[];
}
type Action = () => Promise<void>;
interface LifeContextValue {
  data: LifeData | null; loading: boolean; error: string; reload: () => Promise<void>;
  save: (action: Action) => Promise<void>; signIn: () => void;
}
const Context = createContext<LifeContextValue | null>(null);
export function LifeProvider({children}: {children: ReactNode}) {
  const auth=useAuth(), toast=useToast();
  const [data,setData]=useState<LifeData|null>(null), [loading,setLoading]=useState(false), [error,setError]=useState('');
  const [open,setOpen]=useState(false);
  const pending=useRef<{action:Action;resolve:()=>void;reject:(e:Error)=>void}|null>(null);
  const reload=useCallback(async()=>{
    setLoading(true);
    try { setData(await api<LifeData>('/api/life/snapshot')); setError(''); }
    catch(e){setError(errorMessage(e));}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{
    if(auth.user) void reload();
    else {setData(null);setError('');}
  },[auth.user?.id,reload]);
  const save=useCallback(async(action:Action)=>{
    if(auth.user){await action();await reload();toast.success('Saved');return;}
    return new Promise<void>((resolve,reject)=>{
      if(pending.current) pending.current.reject(new Error('Cancelled'));
      pending.current={action,resolve,reject};setOpen(true);
    });
  },[auth.user,reload,toast]);
  const close=()=>{
    pending.current?.reject(new Error('Sign-in cancelled.'));
    pending.current=null;setOpen(false);
  };
  const complete=async()=>{
    setOpen(false);
    const item=pending.current;pending.current=null;
    if(item){
      try{await item.action();await reload();toast.success('Saved');item.resolve();}
      catch(e){item.reject(e instanceof Error?e:new Error('Save failed'));toast.error('Could not save',errorMessage(e));}
    } else toast.success('Signed in');
  };
  return <Context.Provider value={{data,loading,error,reload,save,signIn:()=>setOpen(true)}}>
    {children}
    <SignInModal open={open} close={close} complete={complete} login={auth.login} refresh={auth.refresh}/>
  </Context.Provider>;
}
function SignInModal({open,close,complete,login,refresh}:{
  open:boolean;close:()=>void;complete:()=>Promise<void>;
  login:(email:string,password:string)=>Promise<unknown>;refresh:()=>Promise<void>;
}){
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[mode,setMode]=useState<'login'|'join'>('login');
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const popup=useRef<Window|null>(null);
  useEffect(()=>{
    const listener=async(e:MessageEvent)=>{
      if(e.origin!==location.origin || e.source!==popup.current || e.data?.type!=='thrive-auth') return;
      if(e.data.error){setMessage('Google sign-in could not be completed. Check provider configuration.');return;}
      setBusy(true);
      try{await refresh();await complete();}finally{setBusy(false);}
    };
    window.addEventListener('message',listener);
    return ()=>window.removeEventListener('message',listener);
  },[refresh,complete]);
  async function submit(e:React.FormEvent){
    e.preventDefault();setBusy(true);setMessage('');
    try{
      if(mode==='join'){
        const r=await api<{message?:string;authenticated:boolean}>('/api/auth/join',{body:{email,password}});
        if(r.authenticated){setPassword('');await refresh();await complete();}
        else{setMessage(r.message||'Check your email, then sign in.');setMode('login');}
      }else{await login(email,password);setPassword('');await complete();}
    }catch(err){setMessage(errorMessage(err));}finally{setBusy(false);}
  }
  return <Modal open={open} onClose={close} title="Your private workspace" subtitle="Sign in to Thrive to save your personal information.">
    <div className="space-y-4">
      <Button variant="secondary" className="w-full" onClick={()=>{
        const returnTo=window.location.pathname+window.location.search;
        window.location.assign('/api/auth/google?origin='+encodeURIComponent(window.location.origin)+'&returnTo='+encodeURIComponent(returnTo));
      }}>Continue with Google</Button>
      <div className="life-divider"><span>or continue with email</span></div>
      <form onSubmit={submit} className="space-y-3">
        <label className="life-label">Email<Input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
        <label className="life-label">Password<Input type="password" autoComplete={mode==='join'?'new-password':'current-password'} minLength={mode==='join'?10:1} required value={password} onChange={e=>setPassword(e.target.value)}/></label>
        {message&&<p role="status" className="life-muted">{message}</p>}
        <Button type="submit" loading={busy} className="w-full">{mode==='login'?'Sign in':'Create account'}</Button>
      </form>
      <button className="life-link" onClick={()=>{setMode(mode==='login'?'join':'login');setMessage('');}}>{mode==='login'?'Create an account':'Already have an account? Sign in'}</button>
    </div>
  </Modal>;
}
export function useLife(){const c=useContext(Context);if(!c)throw new Error('LifeProvider missing');return c;}
