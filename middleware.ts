import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabaseConfig } from "./lib/supabase/config";

// Keeps the Supabase session cookie fresh. Does nothing when Supabase is not configured.
export async function middleware(request: NextRequest) {
  const config = readSupabaseConfig();
  if (!config) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet, headers) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        // Responses that set auth cookies must not be cached and served to another user.
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      }
    }
  });
  // getUser() validates the token with Supabase and refreshes it when it has expired.
  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"]
};
