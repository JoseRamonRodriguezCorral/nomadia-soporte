import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Se ejecuta antes de cada petición: refresca la sesión de Supabase (cookies)
 * y redirige a /login a quien no ha iniciado sesión.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([k, v]) => response.headers.set(k, v));
        },
      },
    },
  );

  // getClaims() comprueba la firma del JWT en local (con claves asimétricas no llama a Supabase) y,
  // si el token ha caducado, lo refresca y reescribe las cookies. Las páginas confirman además con
  // getUser() (requireUser); si esa comprobación falla, mandan a /login?sesion=caducada.
  const { data } = await supabase.auth.getClaims();
  const isLoggedIn = Boolean(data?.claims?.sub);
  const isLogin = request.nextUrl.pathname.startsWith("/login");
  const staleSession = isLogin && request.nextUrl.searchParams.has("sesion");

  if (!isLoggedIn && !isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (isLoggedIn && staleSession) {
    // Las páginas dicen que la sesión ya no vale (revocada o sin perfil) aunque el JWT siga siendo
    // válido: se borran las cookies aquí, así el siguiente acceso empieza limpio y no puede haber
    // bucle de redirecciones entre /login y /.
    await supabase.auth.signOut({ scope: "local" });
    return response;
  }
  if (isLoggedIn && isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4)$).*)"],
};
