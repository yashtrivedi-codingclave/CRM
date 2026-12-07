import { acceptInvite } from "@/app/actions";
import SignIn from "./sign-in";
import { Brand } from "@/app/ui";
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string>>}) {
  const q=await searchParams;
  return <main className="signin"><section><Brand/><h1>{q.token?"Accept invitation":"Sign in to your workspace"}</h1><p className="muted">Codivra Solutions sales team</p>
  {q.error&&<p className="notice" role="alert">{q.error}</p>}
  {q.accepted&&<p className="notice">Account created. Sign in to continue.</p>}
  {q.token?<form action={acceptInvite} className="stack"><input type="hidden" name="token" value={q.token}/><label>Full name<input name="name" required maxLength={250}/></label><label>Password<input name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label><button className="primary">Create account</button></form>:<SignIn/>}</section></main>;
}
