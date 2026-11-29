// Script to ensure the admin user kepalara@gmail.com has a profile and unit access in Supabase
// Run via `npm run sync-kepalara` (add script in package.json if needed)
import { createAdminSupabaseClient } from '../lib/supabase/server';

const EMAIL = 'kepalara@gmail.com';
const ROLE = 'admin_unit'; // desired role

async function main() {
  const supabase = createAdminSupabaseClient();

  // 1. Find auth user id
  const { data: authUser, error: authError } = await supabase
    .from('auth.users')
    .select('id')
    .eq('email', EMAIL)
    .single();
  if (authError) {
    console.error('Auth user not found:', authError);
    return;
  }

  const userId = authUser.id;

  // 2. Upsert profile
  const { error: profileErr } = await supabase.from('profiles').upsert({
    id: userId,
    email: EMAIL,
    full_name: 'Kepala Sekolah',
    role: ROLE,
    is_active: true,
  });
  if (profileErr) {
    console.error('Failed to upsert profile:', profileErr);
    return;
  }
  console.log('Profile ensured for', EMAIL);

  // 3. Ensure at least one unit access (you may customize unit IDs)
  // Here we fetch any unit IDs the user might already have
  const { data: existingAccess } = await supabase
    .from('user_unit_access')
    .select('unit_id')
    .eq('auth_user_id', userId);
  const existingIds = existingAccess?.map((a: any) => a.unit_id) ?? [];

  // If none, grant access to all units (or a specific list)
  if (existingIds.length === 0) {
    // Example: grant access to all education units
    const { data: units, error: unitsErr } = await supabase.from('education_units').select('id');
    if (unitsErr) {
      console.error('Failed to fetch units:', unitsErr);
      return;
    }
    const inserts = units.map((u: any) => ({
      auth_user_id: userId,
      unit_id: u.id,
      can_manage_content: true,
      can_verify_ppdb: true,
    }));
    const { error: accessErr } = await supabase.from('user_unit_access').insert(inserts);
    if (accessErr) {
      console.error('Failed to insert unit access:', accessErr);
    } else {
      console.log('Granted unit access to all units for', EMAIL);
    }
  } else {
    console.log('User already has unit access entries');
  }
}

main().catch((e) => console.error(e));
