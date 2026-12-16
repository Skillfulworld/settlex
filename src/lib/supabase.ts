import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const service = process.env.SUPABASE_SERVICE_ROLE_KEY!

// Browser / frontend client — respects RLS
export const supabase = createClient(url, anon)

// Server-only admin client — bypasses RLS (never send to browser)
//
// Next.js caches GET fetches made on the server. supabase-js reads are GET
// requests, so without this every repeat query returned a stale cached answer
// (saved data "never appeared"). Always go to the database for fresh data.
export const supabaseAdmin = createClient(url, service, {
  auth: { persistSession: false },
  global: {
    fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
  },
})
