// Check if kepalara exists in Supabase Auth and profiles
import { createAdminSupabaseClient } from '@/lib/supabase/server';

async function run() {
  const supabase = createAdminSupabaseClient();
  const email = 'kepalara@gmail.com';
  const { data: { user }, error: authErr } = await supabase.auth.admin.getUserByEmail(email);
  console.log('Auth user:', user, 'error:', authErr);
  if (user) {
    const { data: profile, error: profErr } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();
    console.log('Profile:', profile, 'error:', profErr);
  }
}
run().catch(e => console.error(e));
