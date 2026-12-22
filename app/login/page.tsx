
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { Eye, EyeOff, LockKeyhole, Mail, User, ArrowRight, Loader2 } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let alive = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (alive && data.session) router.replace("/");
      })
      .catch(() => {
        // Stay on login page if session lookup fails.
      });
    return () => {
      alive = false;
    };
  }, [router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!email.trim() || !password) {
      setError("Email va parolni kiriting.");
      return;
    }
    if (password.length < 6) {
      setError("Parol kamida 6 ta belgidan iborat bo‘lishi kerak.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "register") {
        const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
        if (cleanUsername.length < 3) {
          setError("Username kamida 3 ta belgi bo‘lsin. Faqat lotin harflari, raqam va _ ishlating.");
          return;
        }
        if (!displayName.trim()) {
          setError("Ismingizni kiriting.");
          return;
        }

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              username: cleanUsername,
              display_name: displayName.trim(),
            },
          },
        });
        if (error) throw error;

        if (data.session) {
          router.replace("/");
        } else {
          setSuccess("Ro‘yxatdan o‘tish muvaffaqiyatli. Emailingizni tasdiqlang, so‘ng tizimga kiring.");
          setMode("login");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        router.replace("/");
      }
    } catch (e: any) {
      setError(
        e?.message?.includes("Invalid login credentials")
          ? "Email yoki parol noto‘g‘ri."
          : e?.message || "Xatolik yuz berdi."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-glow auth-glow-one"/>
      <div className="auth-glow auth-glow-two"/>
      <section className="auth-card">
        <div className="auth-brand">
          <div className="brand-mark auth-mark">N</div>
          <span>NEXORA</span>
        </div>
        <div className="auth-heading">
          <div className="auth-symbol"><LockKeyhole size={24}/></div>
          <h1>{mode === "login" ? "Xush kelibsiz!" : "Hisob yarating"}</h1>
          <p>{mode === "login" ? "NEXORA hisobingizga kiring." : "NEXORA hamjamiyatiga qo‘shiling."}</p>
        </div>

        <div className="auth-switch">
          <button type="button" className={mode==="login"?"active":""} onClick={()=>{setMode("login");setError("");setSuccess("");}}>Kirish</button>
          <button type="button" className={mode==="register"?"active":""} onClick={()=>{setMode("register");setError("");setSuccess("");}}>Ro‘yxatdan o‘tish</button>
        </div>

        <form onSubmit={submit} className="auth-form">
          {mode === "register" && <>
            <label>Ismingiz</label>
            <div className="auth-input"><User size={18}/><input value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="Ismingiz" maxLength={40} required/></div>
            <label>Username</label>
            <div className="auth-input"><span className="at-sign">@</span><input value={username} onChange={e=>setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} placeholder="username" maxLength={24} required/></div>
          </>}

          <label>Email</label>
          <div className="auth-input"><Mail size={18}/><input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="email@example.com" autoComplete="email" required/></div>

          <label>Parol</label>
          <div className="auth-input"><LockKeyhole size={18}/><input type={showPassword?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Kamida 6 ta belgi" autoComplete={mode==="login"?"current-password":"new-password"} required/><button type="button" className="password-toggle" aria-label={showPassword?"Parolni yashirish":"Parolni ko‘rsatish"} onClick={()=>setShowPassword(!showPassword)}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>

          {error&&<div className="auth-error">{error}</div>}
          {success&&<div className="auth-success">{success}</div>}

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading?<Loader2 className="spin"/>:<>{mode==="login"?"Hisobga kirish":"Hisob yaratish"}<ArrowRight size={18}/></>}
          </button>
        </form>
        <p className="auth-footer">Davom etish orqali NEXORA xizmatidan foydalanish shartlariga rozilik bildirasiz.</p>
      </section>
      <div className="auth-bottom">NEXORA · Connect without limits</div>
    </main>
  );
}
