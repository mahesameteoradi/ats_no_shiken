# Sistem Ujian JFT dan JLPT ATS

Web ujian berbasis komputer (CBT) yang berdiri sendiri untuk latihan dan ujian format **JFT-Basic** dan **JLPT (N5–N1)**. Soal, ujian, dan rekap nilai JFT-Basic dan JLPT selalu dipisah.

## Teknologi

- **Frontend:** Astro (output statis), CSS biasa (variabel palet washi/sumi/shuiro, responsif 390 px–laptop, target sentuh minimal 44 px), TypeScript tanpa React/Vue/Tailwind.
- **Backend:** Supabase (Postgres + Row Level Security, Auth, Storage bucket privat `cbt-media`, Edge Functions, RPC Postgres).
- **Hosting:** Vercel (halaman statis).
  > Catatan lisensi Vercel: Paket gratis Vercel (Hobby) hanya untuk pemakaian pribadi atau non-komersial. Untuk lembaga kursus berbayar, gunakan paket Vercel Pro.

---

## Persiapan & Instalasi

### 1. Kloning / Instal Dependensi
```powershell
npm install
```

### 2. Konfigurasi Supabase (Proyek Baru)
1. Buat proyek Supabase baru.
2. Jalankan file migrasi secara berurutan di **SQL Editor** Supabase:
   - `supabase/migrations/0001_fondasi.sql`
   - `supabase/migrations/0002_bank_soal.sql`
   - `supabase/migrations/0003_ujian_peserta.sql`
   - `supabase/migrations/0004_rpc_penilaian.sql`
3. Salin `.env.example` menjadi `.env` dan isi kredensial proyek Supabase Anda:
   ```env
   PUBLIC_SUPABASE_URL=https://PROJECT_REF.supabase.co
   PUBLIC_SUPABASE_ANON_KEY=...
   SUPABASE_URL=https://PROJECT_REF.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=...
   ```
   *(Jangan pernah menaruh `SUPABASE_SERVICE_ROLE_KEY` di `PUBLIC_*`, frontend, atau repositori Git.)*

### 3. Deploy Edge Functions
```powershell
npx supabase login
npx supabase link --project-ref PROJECT_REF

npx supabase functions deploy auth-login --no-verify-jwt
npx supabase functions deploy auth-ganti-pin --no-verify-jwt
npx supabase functions deploy auth-sesi --no-verify-jwt
npx supabase functions deploy admin-kelola --no-verify-jwt
npx supabase functions deploy guru-soal --no-verify-jwt
npx supabase functions deploy media-url --no-verify-jwt
npx supabase functions deploy guru-ujian --no-verify-jwt
npx supabase functions deploy siswa-ujian --no-verify-jwt
npx supabase functions deploy ujian-mulai --no-verify-jwt
npx supabase functions deploy ujian-simpan --no-verify-jwt
npx supabase functions deploy ujian-selesai --no-verify-jwt
npx supabase functions deploy ujian-keluar --no-verify-jwt
npx supabase functions deploy guru-buka-ulang --no-verify-jwt
npx supabase functions deploy admin-ujian --no-verify-jwt
npx supabase functions deploy ujian-hasil --no-verify-jwt
npx supabase functions deploy rekap-nilai --no-verify-jwt
```

### 4. Buat Admin Pertama
```powershell
npm run setup:admin
```
PIN acak 6 angka hanya tampil sekali di terminal dan **wajib diganti saat login pertama**.

### 5. Jalankan Lokal & Build
```powershell
npm run dev      # Server pengembangan lokal
npm run check    # Pemeriksaan tipe Astro & TypeScript
npm run build    # Build statis ke dist/
npm run verify:api # Uji keamanan RLS langsung ke API Supabase
```

### 6. Deploy ke Vercel
1. Hubungkan repositori ke proyek Vercel baru.
2. Build Command: `npm run build` | Output Directory: `dist`.
3. Tambahkan Environment Variables di Vercel:
   - `PUBLIC_SUPABASE_URL`
   - `PUBLIC_SUPABASE_ANON_KEY`
   *(Jangan masukkan `SUPABASE_SERVICE_ROLE_KEY` ke Vercel.)*

---

## Batasan Deteksi "Keluar" per Perangkat

Sistem ini **bukan** anti-curang mutlak dan hanya mengurangi kecurangan:
- **iPhone (iOS Safari):** Dialog `beforeunload` saat menutup tab/browser tidak muncul; jika browser ditutup paksa, `pagehide` tidak selalu terkirim (baru terkunci jika dibuka ulang di sesi/perangkat lain). Tangkapan layar dan overlay sistem tidak terdeteksi.
- **Android:** Dialog `beforeunload` tidak selalu muncul di semua browser seluler; notifikasi mengambang, split-screen sebelum ujian dimulai, atau overlay aplikasi lain dapat tidak memicu event `blur`/`visibilitychange`.
- **Laptop:** Perangkat kedua (HP kedua), monitor eksternal dengan perangkat lain, tangkapan layar OS, dan sebagian overlay aplikasi di luar browser tidak terdeteksi. Untuk ujian penting, pengawasan guru di kelas tetap diperlukan.
