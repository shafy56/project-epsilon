import { createClient } from "../../../lib/supabase/server";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const type = requestUrl.searchParams.get("type");

  if (!code) {
    return new Response(
      "Email confirmation failed: the confirmation code is missing or has expired.",
      {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      },
    );
  }

  const redirectResponse = NextResponse.redirect(
    new URL(type === "recovery" ? "/reset-password" : "/", request.url),
  );
  const supabase = await createClient(redirectResponse);
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return new Response(
      "Email confirmation failed. Please request a new confirmation email and try again.",
      {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      },
    );
  }

  return redirectResponse;
}
