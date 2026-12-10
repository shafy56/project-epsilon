"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "../../lib/supabase/client";

type LogoutButtonProps = {
  compact?: boolean;
  className?: string;
};

export function LogoutButton({ compact = false, className = "" }: LogoutButtonProps) {
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function handleLogout() {
    if (isLoggingOut) return;

    setIsLoggingOut(true);
    setErrorMessage("");

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();

      if (error) {
        setErrorMessage("Could not log out. Please try again.");
        return;
      }

      router.replace("/login");
    } catch {
      setErrorMessage("Could not log out. Please try again.");
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <span className={`relative inline-flex ${className}`}>
      <button
        type="button"
        onClick={handleLogout}
        disabled={isLoggingOut}
        aria-busy={isLoggingOut}
        aria-label={compact ? "Log out" : undefined}
        title={compact ? "Log out" : undefined}
        className={`flex min-h-11 items-center justify-center gap-3 rounded-xl text-sm text-slate-400 transition hover:bg-white/[0.05] hover:text-white disabled:cursor-not-allowed disabled:opacity-60 ${
          compact ? "w-11" : "w-full px-3"
        }`}
      >
        <LogOut className="h-[18px] w-[18px]" />
        {!compact && (isLoggingOut ? "Logging out..." : "Log out")}
      </button>
      {errorMessage && (
        <span role="alert" className="absolute right-0 top-full z-30 mt-2 w-52 rounded-lg border border-rose-400/20 bg-[#21151d] px-3 py-2 text-xs leading-5 text-rose-200">
          {errorMessage}
        </span>
      )}
    </span>
  );
}
