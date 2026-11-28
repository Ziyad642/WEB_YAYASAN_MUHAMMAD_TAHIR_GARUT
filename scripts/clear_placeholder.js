// Script to clear logo placeholder flags in Supabase database
import { createAdminSupabaseClient } from '@/lib/supabase/server';

async function run() {
  const supabase = createAdminSupabaseClient();
  // Update units table
  const { error: errUnits } = await supabase
    .from('units')
    .update({ is_logo_placeholder: false })
    .eq('is_logo_placeholder', true);
  if (errUnits) console.error('Error updating units:', errUnits);
  else console.log('Units updated');

  // Clear placeholder strings in foundation_settings (if any)
  const { error: errSettings } = await supabase
    .from('foundation_settings')
    .update({ logo_url: null })
    .ilike('logo_url', '%placeholder%');
  if (errSettings) console.error('Error updating foundation_settings:', errSettings);
  else console.log('Foundation settings updated');
}

run().catch((e) => console.error(e));
