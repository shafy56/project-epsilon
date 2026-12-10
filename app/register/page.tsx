"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Sparkles } from "lucide-react";
import { createClient } from "../../lib/supabase/client";

type FormState = {
  username: string;
  displayName: string;
  email: string;
  password: string;
  confirmPassword: string;
};

const initialForm: FormState = {
  username: "",
  displayName: "",
  email: "",
  password: "",
  confirmPassword: "",
};

export default function RegisterPage() {
  const [form, setForm] = useState<FormState>(initialForm);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRegistered, setIsRegistered] = useState(false);

  function updateField(field: keyof FormState, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrorMessage("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");

    const username = form.username.trim();
    const displayName = form.displayName.trim();
    const email = form.email.trim();

    if (!username || !displayName || !email || !form.password || !form.confirmPassword) {
      setErrorMessage("Please complete every field.");
      return;
    }

    if (form.password.length < 8) {
      setErrorMessage("Your password must be at least 8 characters.");
      return;
    }

    if (form.password !== form.confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signUp({
        email,
        password: form.password,
        options: {
          data: {
            username,
            display_name: displayName,
          },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) {
        setErrorMessage(error.message);
        return;
      }

      setIsRegistered(true);
    } catch {
      setErrorMessage("We could not create your account. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isRegistered) {
    return (
      <main className="dashboard-grid flex min-h-screen items-center justify-center px-4 py-10 text-slate-200 sm:px-6">
        <section className="w-full max-w-md rounded-3xl border border-white/[0.08] bg-[#12121b] p-6 text-center shadow-2xl sm:p-9">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-400/10 text-emerald-300">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <p className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Almost there</p>
          <h1 className="mt-2 text-2xl font-bold text-white">Check your inbox</h1>
          <p className="mt-4 text-sm leading-6 text-slate-400">
            Your Project Epsilon account has been created. Confirm your email address to finish setting up your profile.
          </p>
          <Link href="/login" className="mt-7 flex min-h-11 items-center justify-center rounded-xl bg-purple-500 px-5 text-sm font-semibold text-white transition hover:bg-purple-400">
            Continue to login
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="dashboard-grid flex min-h-screen items-center justify-center px-4 py-10 text-slate-200 sm:px-6">
      <section className="w-full max-w-md">
        <Link href="/" className="mb-8 inline-flex min-h-11 items-center gap-2 text-sm text-slate-400 transition hover:text-white">
          <ArrowLeft className="h-4 w-4" />
          Back to dashboard
        </Link>

        <div className="rounded-3xl border border-white/[0.08] bg-[#12121b] p-6 shadow-2xl sm:p-9">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500 text-xl font-bold text-white shadow-[0_0_24px_rgba(168,85,247,0.35)]">ε</div>
            <div>
              <p className="text-sm font-bold tracking-[0.08em] text-white">PROJECT EPSILON</p>
              <p className="text-xs tracking-[0.16em] text-purple-300">ANIME / MANGA</p>
            </div>
          </div>

          <div className="mt-8">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Join your universe</p>
            <h1 className="mt-2 text-[28px] font-bold leading-tight text-white">Create your account</h1>
            <p className="mt-2 text-sm leading-6 text-slate-400">Track every story, episode, and chapter in one place.</p>
          </div>

          <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-300">Username</span>
                <input
                  required
                  autoComplete="username"
                  value={form.username}
                  onChange={(event) => updateField("username", event.target.value)}
                  placeholder="alex_eps"
                  className="h-11 w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-2 focus:ring-purple-400/10"
                />
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-300">Display name</span>
                <input
                  required
                  autoComplete="name"
                  value={form.displayName}
                  onChange={(event) => updateField("displayName", event.target.value)}
                  placeholder="Alex"
                  className="h-11 w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-2 focus:ring-purple-400/10"
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-2 block text-sm font-medium text-slate-300">Email</span>
              <input
                required
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(event) => updateField("email", event.target.value)}
                placeholder="you@example.com"
                className="h-11 w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-2 focus:ring-purple-400/10"
              />
            </label>

            <label className="block">
              <span className="mb-2 block text-sm font-medium text-slate-300">Password</span>
              <span className="relative block">
                <input
                  required
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => updateField("password", event.target.value)}
                  placeholder="At least 8 characters"
                  className="h-11 w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 pr-12 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-2 focus:ring-purple-400/10"
                />
                <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((current) => !current)} className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:text-white">
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </label>

            <label className="block">
              <span className="mb-2 block text-sm font-medium text-slate-300">Confirm password</span>
              <span className="relative block">
                <input
                  required
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={form.confirmPassword}
                  onChange={(event) => updateField("confirmPassword", event.target.value)}
                  placeholder="Repeat your password"
                  className="h-11 w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 pr-12 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-2 focus:ring-purple-400/10"
                />
                <button type="button" aria-label={showConfirmPassword ? "Hide password" : "Show password"} onClick={() => setShowConfirmPassword((current) => !current)} className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:text-white">
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </label>

            {errorMessage && (
              <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2.5 text-sm leading-5 text-rose-200">
                {errorMessage}
              </p>
            )}

            <button type="submit" disabled={isSubmitting} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-purple-500 px-5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(168,85,247,0.2)] transition hover:bg-purple-400 disabled:cursor-not-allowed disabled:opacity-60">
              <Sparkles className="h-4 w-4" />
              {isSubmitting ? "Creating account..." : "Create account"}
            </button>
          </form>

          <p className="mt-7 text-center text-sm text-slate-500">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-purple-300 hover:text-purple-200">Log in</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
