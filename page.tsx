'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

// Read your GraphQL endpoint from env
const USER_GQL = process.env.NEXT_PUBLIC_USER_GQL as string;

// ----- GQL strings -----
const MUTATION_DELETE_MY = `
  mutation DeleteMyAccountKeepEmail($notes: String) {
    DeleteMyAccountKeepEmail(notes: $notes) {
      ok
      message
      __typename
    }
  }
`;

const LOGIN_VARIANTS = [
  `mutation ($email:String!, $password:String!) { loginUser(email:$email, password:$password) { token } }`,
  `mutation ($email:String!, $password:String!) { loginUser(email:$email, password:$password) { accessToken } }`,
  `mutation ($email:String!, $password:String!) { loginUser(email:$email, password:$password) { access } }`,
  `mutation ($email:String!, $password:String!) { loginUser(email:$email, password:$password) { jwt } }`,
  `mutation ($email:String!, $password:String!) { loginUser(email:$email, password:$password) { key } }`,
];

// ----- storage helpers (web) -----
async function getStored(keys: string[]) {
  if (typeof window === 'undefined') return null;
  // Try localStorage first, then sessionStorage
  for (const k of keys) {
    try {
      const v = window.localStorage.getItem(k) || window.sessionStorage.getItem(k);
      if (v) return v;
    } catch {}
  }
  return null;
}

async function setAuthToken(token: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem('authToken', token);
  } catch {
    try { window.sessionStorage.setItem('authToken', token); } catch {}
  }
}

async function getAuthToken() {
  return getStored(['authToken', 'token', 'jwt', 'accessToken', 'AUTH_TOKEN', 'ACCESS_TOKEN']);
}

async function clearAuthTokens() {
  if (typeof window === 'undefined') return;
  const keys = [
    'authToken', 'token', 'jwt', 'accessToken', 'AUTH_TOKEN', 'ACCESS_TOKEN',
    'refreshToken', 'REFRESH_TOKEN',
  ];
  try {
    keys.forEach((k) => {
      try { window.localStorage.removeItem(k); } catch {}
      try { window.sessionStorage.removeItem(k); } catch {}
    });
    // Basic cookie cleanup if you ever stored tokens in cookies
    document.cookie.split(';').forEach(c => {
      const name = c.split('=')[0]?.trim();
      if (!name) return;
      document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`;
    });
  } catch {}
}

// ----- utils -----
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function fetchGraphQL(query: string, variables: any = {}, headers: Record<string,string> = {}) {
  const res = await fetch(USER_GQL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ query, variables }),
    credentials: 'include', // include cookies if your backend sets auth cookies
  });
  let json: any;
  try {
    json = await res.json();
  } catch {
    throw new Error(`Bad response (${res.status}).`);
  }
  return json;
}

async function loginAndGetToken(email: string, password: string) {
  let lastErr: any = null;
  for (const q of LOGIN_VARIANTS) {
    try {
      const json = await fetchGraphQL(q, { email, password });
      if (json?.errors?.length) {
        const msg = json.errors[0]?.message || '';
        if (/Cannot query field/i.test(msg)) { lastErr = new Error(msg); continue; }
        throw new Error(msg);
      }
      const data = json?.data?.loginUser || {};
      const token = data.token || data.accessToken || data.access || data.jwt || data.key || null;
      if (token) return token;
      lastErr = new Error('Login succeeded but no token returned.');
    } catch (e: any) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Login failed.');
}

// ----- UI component -----
export default function DeleteAccountPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const emailValid = emailRegex.test(email.trim());
  const passValid = password.length >= 1;
  const canSubmit = emailValid && passValid && !loading;

  async function postDelete(scheme: 'JWT' | 'Bearer', token: string, variables: any) {
    return fetchGraphQL(MUTATION_DELETE_MY, variables, {
      Authorization: `${scheme} ${token}`,
    });
  }

  async function handleDelete(ev: React.FormEvent) {
    ev.preventDefault();
    if (!canSubmit) return;

    setLoading(true);
    setErrorMsg(null);
    setOkMsg(null);

    try {
      // Ensure we have a token; if not, log in with provided credentials
      let token = await getAuthToken();
      if (!token) {
        token = await loginAndGetToken(email.trim(), password);
        await setAuthToken(token);
      }

      const vars = { notes: notes?.trim() || null };

      // Try JWT first (Graphene-JWT default), then Bearer
      let json = await postDelete('JWT', token, vars);
      if (json?.errors?.length) {
        const msg = json.errors[0]?.message || '';
        if (/token|auth|credential|permission|authenticate/i.test(msg)) {
          json = await postDelete('Bearer', token, vars);
        }
      }
      if (json?.errors?.length) throw new Error(json.errors[0]?.message || 'Deletion failed.');

      const payload = json?.data?.DeleteMyAccountKeepEmail;
      if (!payload || payload.ok === false) {
        throw new Error(payload?.message || 'Deletion failed.');
      }

      await clearAuthTokens();
      setOkMsg('Your account has been permanently deleted.');
      // Redirect to your sign-in page after a short delay
      setTimeout(() => router.replace('/signin'), 1200);
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setLoading(false);
    }
  }

  const labelCls = 'block text-sm font-medium mb-1';
  const inputCls =
    'w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-900 ' +
    'focus:outline-none focus:ring-2 focus:ring-zinc-900/20 ' +
    'dark:bg-zinc-900 dark:text-white dark:border-zinc-700';

  return (
    <main className="mx-auto max-w-lg px-6 py-10">
      <h1 className="text-2xl font-bold mb-2">Delete Account</h1>
      <p className="mb-6 text-sm opacity-80">
        Deleting your account is permanent. Some billing records may be kept for up to 7 years to comply with laws.
      </p>

      <form onSubmit={handleDelete} className="space-y-5">
        <div>
          <label className={labelCls}>Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className={inputCls}
            required
          />
          {!emailValid && email.length > 0 && (
            <p className="text-red-500 text-sm mt-1">Please enter a valid email address.</p>
          )}
        </div>

        <div>
          <label className={labelCls}>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
            className={inputCls}
            required
          />
        </div>

        <div>
          <label className={labelCls}>Notes (optional)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Reason for leaving…"
            className={inputCls}
          />
        </div>

        <button
          disabled={!canSubmit}
          className={`w-full rounded-md border px-4 py-2 font-semibold
            ${canSubmit ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-zinc-300 text-zinc-600 cursor-not-allowed'}
          `}
          type="submit"
        >
          {loading ? 'Deleting…' : 'Delete my account'}
        </button>

        {errorMsg && <p className="text-red-600 text-sm">{errorMsg}</p>}
        {okMsg && <p className="text-green-600 text-sm">{okMsg}</p>}
      </form>

      <p className="mt-8 text-xs opacity-70">
        This page mirrors the in-app flow. If you delete here, your account is removed in the same way.
      </p>
    </main>
  );
}
