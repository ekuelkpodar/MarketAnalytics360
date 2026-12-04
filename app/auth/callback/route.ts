import { NextResponse } from "next/server";
import { createServerSupabase } from "../../../lib/supabase/server";

export const dynamic = "force-dynamic";

/** Landing point for the email confirmation link: trades the one-time code for a session. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const supabase = await createServerSupabase();
  if (supabase && code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL("/#live-console", url.origin));
  }
  return NextResponse.redirect(new URL("/?auth=failed", url.origin));
}
