"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowLeft, Eye, EyeOff, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { createClient } from "../../lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    if (!password || !confirmPassword) {
      setErrorMessage("Please complete both password fields.");
      return;
    }
    if (password.length < 8) {
      setErrorMessage("Your password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        setErrorMessage(error.message);
        return;
      }

      setSuccessMessage("Your password has been updated. Redirecting to login...");
      window.setTimeout(() => router.replace("/login"), 1200);
    } catch {
      setErrorMessage("We could not update your password. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="dashboard-grid flex min-h-screen items-center justify-center px-4 py-10 text-slate-200 sm:px-6">
      <section className="w-full max-w-md">
        <Link href="/login" className="mb-8 inline-flex min-h-11 items-center gap-2 text-sm text-slate-400 transition hover:text-white">
          <ArrowLeft className="h-4 w-4" />
          Back to login
        </Link>

        <div className="rounded-3xl border border-white/[0.08] bg-[#12121b] p-6 shadow-2xl sm:p-9">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-500 text-xl font-bold text-white shadow-[0_0_24px_rgba(168,85,247,0.3)]">ε</div>
          <p className="mt-7 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Account recovery</p>
          <h1 className="mt-2 text-[28px] font-bold leading-tight text-white">Set a new password</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">Choose a new password for your Project Epsilon account.</p>

          <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-slate-300">New password</span>
              <span className="relative block">
                <input
                  required
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setErrorMessage("");
                  }}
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
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    setErrorMessage("");
                  }}
                  placeholder="Repeat your password"
                  className="h-11 w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 pr-12 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-2 focus:ring-purple-400/10"
                />
                <button type="button" aria-label={showConfirmPassword ? "Hide password" : "Show password"} onClick={() => setShowConfirmPassword((current) => !current)} className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:text-white">
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </label>

            {errorMessage && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2.5 text-sm leading-5 text-rose-200">{errorMessage}</p>}
            {successMessage && <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2.5 text-sm leading-5 text-emerald-200">{successMessage}</p>}

            <button type="submit" disabled={isSubmitting} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-purple-500 px-5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(168,85,247,0.2)] transition hover:bg-purple-400 disabled:cursor-not-allowed disabled:opacity-60">
              <Sparkles className="h-4 w-4" />
              {isSubmitting ? "Updating password..." : "Update password"}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
