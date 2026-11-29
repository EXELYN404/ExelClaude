import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { getSupabaseServerEnv, SUPABASE_AUTH_COOKIE_NAME } from '@/lib/supabase/env';

const PUBLIC_PATHS = ['/', '/login', '/register', '/auth', '/manifest.webmanifest', '/robots.txt'];
const AUTH_PATHS = ['/login', '/register'];
const PUBLIC_API_PATHS = ['/api/auth/register'];

function matchesPath(pathname: string, paths: string[]): boolean {
  return paths.some((path) => pathname === path || (path !== '/' && pathname.startsWith(`${path}/`)));
}

export async function middleware(request: NextRequest) {
  const { url, anonKey } = getSupabaseServerEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookieOptions: { name: SUPABASE_AUTH_COOKIE_NAME },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search } = request.nextUrl;
  const isPublicApi = matchesPath(pathname, PUBLIC_API_PATHS);

  if (!user && pathname.startsWith('/api') && !isPublicApi) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  if (user && (pathname === '/' || matchesPath(pathname, AUTH_PATHS))) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/app';
    redirectUrl.search = '';
    return NextResponse.redirect(redirectUrl);
  }

  if (!user && !matchesPath(pathname, PUBLIC_PATHS) && !isPublicApi) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/login';
    redirectUrl.search = '';
    redirectUrl.searchParams.set('next', `${pathname}${search}`);
    return NextResponse.redirect(redirectUrl);
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff|woff2|ttf)$).*)',
  ],
};
