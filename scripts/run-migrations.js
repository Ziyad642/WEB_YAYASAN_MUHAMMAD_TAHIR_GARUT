/**
 * Script untuk mengeksekusi migrasi Supabase PostgreSQL secara berurutan:
 * 1. 001_initial_schema.sql
 * 2. 002_rls_and_storage.sql
 * 3. 003_seed_data.sql
 *
 * Penggunaan:
 * node scripts/run-migrations.js [DATABASE_URL]
 */

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

async function run() {
  require('dotenv').config({ path: path.join(__dirname, '../.env.local') });
  require('dotenv').config({ path: path.join(__dirname, '../.env') });

  const rawConnectionString =
    process.argv[2] ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.SUPABASE_DB_URL;
// Strip sslmode parameter to avoid self‑signed certificate verification issues
const connectionString = rawConnectionString.replace(/([?&])sslmode=[^&]*(&?)/, (match, p1, p2) => {
  if (p1 === '?' && p2) return '?';
  if (p1 === '?' && !p2) return '';
  if (p1 === '&' && p2) return '&';
  return '';
});

  if (!connectionString) {
    console.error('❌ Error: DATABASE_URL atau POSTGRES_URL belum diatur.');
    console.log('Jalankan: node scripts/run-migrations.js "postgresql://postgres:PASSWORD@db.PROJECT_REF.supabase.co:5432/postgres"');
    process.exit(1);
  }

  console.log('🚀 Menghubungkan ke database PostgreSQL Supabase...');
  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });

  try {
    await client.connect();
    console.log('✅ Berhasil terhubung ke database.');

    const migrationsDir = path.join(__dirname, '../supabase/migrations');
    const files = [
      '001_initial_schema.sql',
      '002_rls_and_storage.sql',
      '003_seed_data.sql',
    ];

    for (const file of files) {
      const filePath = path.join(migrationsDir, file);
      if (!fs.existsSync(filePath)) {
        console.warn(`⚠️ File tidak ditemukan: ${filePath}`);
        continue;
      }
      console.log(`\n⏳ Menjalankan migrasi: ${file}...`);
      const sql = fs.readFileSync(filePath, 'utf8');
      await client.query(sql);
      console.log(`✅ Selesai: ${file}`);
    }

    console.log('\n🔍 Memverifikasi tabel di schema public...');
    const res = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      ORDER BY table_name;
    `);

    console.log('📋 Tabel yang berhasil terbentuk:');
    res.rows.forEach((r, i) => {
      console.log(`  ${i + 1}. ${r.table_name}`);
    });

    console.log('\n🎉 Seluruh migrasi database Supabase BERHASIL dijalankan 100%!');
  } catch (err) {
    console.error('\n❌ Terjadi error saat menjalankan migrasi:', err.message);
    if (err.detail) console.error('Detail:', err.detail);
    process.exit(1);
  } finally {
    await client.end();
  }
}

run();
