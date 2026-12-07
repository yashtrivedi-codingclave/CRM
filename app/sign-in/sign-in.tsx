"use client";
import { useState } from "react";
import { createAuthClient } from "better-auth/react";
const auth=createAuthClient();
export default function SignIn() {
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  return <form className="stack" onSubmit={async e=>{
    e.preventDefault();setPending(true);setError("");
    const data=new FormData(e.currentTarget);
    try {
      const response=await auth.signIn.email({email:String(data.get("email")).trim().toLowerCase(),password:String(data.get("password"))});
      if(response.error) setError(response.error.message||"Sign in failed.");
      else window.location.assign("/");
    } catch {setError("Sign in is temporarily unavailable.");}
    finally {setPending(false);}
  }}>
    <label>Work email<input type="email" name="email" placeholder="you@company.com" autoComplete="username" required /></label>
    <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
    {error&&<p role="alert" className="notice">{error}</p>}
    <button className="primary" disabled={pending}>{pending?"Signing in…":"Sign in"}</button>
  </form>;
}
export function SignOut(){return <button className="secondary" onClick={async()=>{await auth.signOut();window.location.assign("/sign-in");}}>Sign out</button>;}
export function Copy({value,label="Copy number"}:{value:string,label?:string}){
  const [done,setDone]=useState(false);
  return <button type="button" className="secondary" onClick={async()=>{try {await navigator.clipboard.writeText(value);setDone(true);}catch{setDone(false);}}}>{done?"Copied":label}</button>;
}
