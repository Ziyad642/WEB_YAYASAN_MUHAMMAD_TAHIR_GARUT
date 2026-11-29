import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const isAdminProtectedPath = request.nextUrl.pathname.startsWith('/admin/dashboard');

  // Helper to redirect with unauthorized error
  const unauthorizedRedirect = () => {
    const loginUrl = new URL('/admin', request.url);
    loginUrl.searchParams.set('error', 'unauthorized');
    return NextResponse.redirect(loginUrl);
  };


  // Check for authenticated admin session
  const adminSession = request.cookies.get('admin_session')?.value;
  const demoSession = request.cookies.get('demo_admin_session')?.value;
  if (adminSession || demoSession) {
    return response;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey || url.includes('your-project-ref') || anonKey.includes('your-supabase-anon-key')) {
    if (isAdminProtectedPath) {
      const loginUrl = new URL('/admin', request.url);
      loginUrl.searchParams.set('error', 'supabase_not_configured');
      return NextResponse.redirect(loginUrl);
    }
    return response;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      get(name: string) {
        return request.cookies.get(name)?.value;
      },
      set(name: string, value: string, options: CookieOptions) {
        request.cookies.set({ name, value, ...options });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({ name, value, ...options });
      },
      remove(name: string, options: CookieOptions) {
        request.cookies.set({ name, value: '', ...options });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({ name, value: '', ...options });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isAdminProtectedPath && !user) {
    // No authenticated Supabase user; redirect with unauthorized error
    return unauthorizedRedirect();
  }

  return response;
}

export const config = {
  matcher: ['/admin/:path*'],
};
