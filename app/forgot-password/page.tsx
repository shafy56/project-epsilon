"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowLeft, Mail, Sparkles } from "lucide-react";
import { createClient } from "../../lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      setErrorMessage("Please enter your email address.");
      return;
    }

    setIsSubmitting(true);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: `${window.location.origin}/auth/callback?type=recovery`,
      });

      if (error) {
        setErrorMessage(error.message);
        return;
      }

      setSuccessMessage("Check your inbox for a password reset link.");
    } catch {
      setErrorMessage("We could not send a reset link. Please try again.");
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
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-500/15 text-purple-300">
            <Mail className="h-6 w-6" />
          </div>
          <p className="mt-7 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Account recovery</p>
          <h1 className="mt-2 text-[28px] font-bold leading-tight text-white">Forgot your password?</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">Enter your email and we&apos;ll send you a secure reset link.</p>

          <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-slate-300">Email</span>
              <input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setErrorMessage("");
                  setSuccessMessage("");
                }}
                placeholder="you@example.com"
                className="h-11 w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-2 focus:ring-purple-400/10"
              />
            </label>

            {errorMessage && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2.5 text-sm leading-5 text-rose-200">{errorMessage}</p>}
            {successMessage && <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2.5 text-sm leading-5 text-emerald-200">{successMessage}</p>}

            <button type="submit" disabled={isSubmitting} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-purple-500 px-5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(168,85,247,0.2)] transition hover:bg-purple-400 disabled:cursor-not-allowed disabled:opacity-60">
              <Sparkles className="h-4 w-4" />
              {isSubmitting ? "Sending link..." : "Send reset link"}
            </button>
          </form>

          <p className="mt-7 text-center text-sm text-slate-500">
            Remember your password?{" "}
            <Link href="/login" className="font-semibold text-purple-300 hover:text-purple-200">Log in</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
