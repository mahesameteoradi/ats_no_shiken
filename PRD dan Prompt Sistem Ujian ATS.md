# PRD dan Prompt: Sistem Ujian JFT dan JLPT ATS

Dec 30, 2026 · @Putu mahesa Andriana Meteor Adi

Web ujian berbasis komputer yang berdiri sendiri: guru menentukan soal, nilai, jumlah soal, dan waktu total, dan ujian terkunci begitu siswa keluar.

## 1. Tujuan, ruang lingkup, dan peran

Siswa berlatih dan diuji dengan format bergaya CBT, dengan soal buatan sendiri. **JFT-Basic dan JLPT adalah dua jenis ujian yang terpisah.** Guru memilih salah satu saat membuat ujian, dan keduanya tidak bisa dicampur.

- **Termasuk:** bank soal, pembuatan ujian, pengerjaan, penguncian, penilaian, hasil, pantauan, dan unduh CSV.
- **Tidak termasuk:** menyalin soal resmi, skor berskala resmi JFT/JLPT, pengawasan lewat kamera, ujian lisan atau tulisan bebas, dan sertifikat.

| Peran | Hak |
| --- | --- |
| Siswa (peserta) | Mengikuti ujian yang ditugaskan dan melihat hasil sendiri |
| Guru (sensei) | Mengelola soal dan ujian kelasnya, memantau, membuka ulang, melihat nilai |
| Admin | Mengelola akun, kelas, dan pengaturan; melihat rekap dan log; mematikan aturan keluar dan membatalkan penguncian |

Satu akun satu peran. Akun hanya dibuat admin.

**Login:** ID dan PIN 6 angka, wajib ganti PIN saat login pertama, terkunci 15 menit setelah 5 kali gagal, dan sesi berakhir setelah 6 jam. Sesi login tidak boleh berakhir di tengah ujian yang sedang berjalan.

## 2. Kebutuhan fungsional

### Soal dan ujian (diatur guru)

- Langkah pertama membuat ujian: pilih **JFT-Basic** atau **JLPT** (lalu level N5 sampai N1). Jenis tidak bisa diganti setelah ada soal.
- Bank soal dipisah per jenis, dan untuk JLPT juga per level. Ujian hanya bisa mengambil soal dari jenis dan level yang sama.
- Bagian JFT: Huruf dan Kosakata, Percakapan dan Ungkapan, Menyimak, Membaca.
- Bagian JLPT: Pengetahuan Bahasa (Kosakata, Tata Bahasa), Membaca, Menyimak.
- Soal pilihan ganda 2 sampai 4 opsi dengan satu kunci; teks Jepang, gambar, dan audio opsional.
- Guru menentukan soal, **nilai tiap soal**, **jumlah soal**, **satu waktu total**, jadwal buka dan tutup, peserta, nilai lulus, dan batas putar audio (bawaan: JFT 2 kali, JLPT 1 kali).
- Nilai minimum per bagian bersifat opsional. Tombol “terapkan nilai ke semua soal” tersedia.
- Tidak ada waktu per soal maupun per bagian.
- Soal dan opsi bisa diacak di dalam bagiannya.
- Guru bisa mencoba ujian sebagai pratinjau. Ujian yang sudah dikerjakan tidak bisa diubah, hanya disalin.
- Daftar ujian, hasil, dan rekap bisa disaring per jenis; nilai JFT dan JLPT tidak digabung.

### Pengerjaan (siswa)

- Sebelum mulai: aturan, jumlah soal, waktu, persetujuan, dan token ujian dari guru.
- Tombol Kembali, Lanjut, nomor soal untuk melompat, dan tanda ragu-ragu.
- Siswa bebas kembali ke semua soal di semua bagian dan mengubah jawaban.
- Status nomor soal: dijawab, belum, ragu-ragu; dibedakan dengan warna dan ikon.
- Ujian terkumpul saat menekan Selesai (konfirmasi menampilkan jumlah soal kosong), saat waktu habis, atau saat keluar.

### Penilaian dan hasil

- Server menjumlahkan nilai soal yang benar; soal salah atau kosong bernilai 0.
- Hasil: total, per bagian, lulus atau tidak, dan cara berakhir (selesai, waktu habis, keluar).
- Guru memilih apakah siswa boleh melihat pembahasan setelah ujian ditutup.
- Rekap per ujian dan per siswa, unduh CSV. Admin juga bisa melihat rekap.

### Pantauan (guru)

- Daftar peserta: belum mulai, mengerjakan, selesai, terkunci; jumlah terjawab dan sisa waktu.
- Buka ulang dengan alasan wajib. Jawaban lama tetap ada, sisa waktu sama seperti saat terkunci, dan guru boleh menambah menit.

## 3. Aturan keluar, data, dan keamanan

### Keluar = selesai

- **Menutup, memuat ulang, atau menekan Kembali di browser:** muncul pop-up peringatan. Pilih **Batal**, ujian berlanjut dan tidak dihitung keluar. Pilih **Keluar**, jawaban dikumpulkan dan ujian terkunci.
- Pop-up tutup dan muat ulang memakai dialog bawaan browser, jadi teksnya tidak bisa diubah. Di iPhone dialog ini tidak muncul, dan di Android tidak selalu muncul.
- **Pindah tab atau aplikasi, meminimalkan jendela, atau keluar layar penuh:** tidak bisa ditahan dengan pop-up, sehingga ujian langsung terkunci. Di laptop, kehilangan fokus jendela juga dihitung, kecuali yang disebabkan pop-up ujian sendiri.
- Jika ujian tertutup tanpa pop-up, ujian terkunci saat dibuka lagi. Membuka di perangkat lain juga mengunci.
- Koneksi putus **bukan** keluar: jawaban disimpan ulang saat tersambung, dan waktu tetap berjalan di server.
- Setiap penguncian dicatat beserta waktu dan penyebabnya.

**Pembatalan oleh admin:**

- Admin bisa **mematikan aturan keluar** untuk satu ujian. Selama mati, keluar dari ujian tidak mengunci, hanya dicatat; waktu tetap berjalan.
- Admin bisa **membatalkan penguncian** seorang siswa, sehingga ia melanjutkan dengan jawaban lama dan sisa waktu saat terkunci.
- Aturan bawaan tetap aktif. Setiap pembatalan wajib diberi alasan dan dicatat di log.

### Data (Supabase)

Proyek Supabase sendiri. Tabel: `pengguna`, `kelas`, `cbt_soal`, `cbt_ujian`, `cbt_ujian_soal`, `cbt_peserta`, `cbt_jawaban`, `cbt_log`. Gambar dan audio di bucket privat.

### Keamanan

- Row Level Security di semua tabel. Guru hanya kelasnya, siswa hanya datanya sendiri.
- Kunci jawaban tidak pernah dikirim ke browser siswa selama ujian.
- Mulai, simpan jawaban, kunci, dan penilaian lewat Edge Function atau RPC. Waktu dihitung di server, dan jawaban setelah batas ditolak.
- Halaman ujian diberi `translate="no"`; salin, pilih teks, dan klik kanan dimatikan.

**Batasan:** ini hanya mengurangi kecurangan. HP kedua, teman, tangkapan layar, dan sebagian alat AI di HP bisa tidak terdeteksi. Untuk ujian penting, guru tetap mengawasi di kelas.

## 4. Desain, kriteria selesai, dan asumsi

Layar ujian meniru pola [contoh JFT-Basic](https://www.jpf.go.jp/jft-basic/sample/q01.html): judul bagian dan sisa waktu di atas, nomor soal di samping, soal di tengah, Kembali dan Lanjut di bawah. Jangan memakai logo, gambar, atau soal Japan Foundation. Nyaman di HP (390 px) dan laptop, tombol minimal 44 px, bahasa antarmuka Indonesia, zona waktu WITA.

### Teknologi, suasana Jepang, dan kecepatan

- **Teknologi ringan:** Astro (halaman statis), TypeScript tanpa framework UI, CSS biasa, Supabase, dan deploy di **Vercel**.
- **Suasana ujian Jepang:** label dwibahasa (文字・語彙, 聴解, 読解 dengan terjemahan), motif washi, seigaiha, dan sakura buatan sendiri, serta cap 合格 di hasil jika lulus.
- **Layar pengerjaan tenang:** tanpa animasi hiasan, agar siswa fokus. Animasi ringan hanya di login, halaman mulai, dan hasil.
- **Semua perangkat:** di HP, nomor soal ada di panel bawah; di tablet dan laptop, di samping. Huruf Jepang besar dan bisa diperbesar.
- **Mudah:** siswa cukup login, masukkan token, lalu Mulai.
- **Cepat:** pindah soal terasa seketika, gambar dan audio dimuat sebelum waktu mulai berjalan, font di-host sendiri. Target Lighthouse mobile di atas 90 dan LCP di bawah 2,5 detik.

ℹ️ Paket gratis Vercel (Hobby) hanya untuk [pemakaian pribadi atau non-komersial](https://vercel.com/terms). Untuk dipakai lembaga kursus berbayar, siapkan paket Pro.

### Kriteria selesai

- [ ] Guru membuat ujian bergambar dan beraudio dengan nilai berbeda per soal.
- [ ] Siswa bisa maju, mundur, melompat, dan mengubah jawaban.
- [ ] Tiap jenis “keluar” mengunci ujian di Android, iPhone, dan laptop; yang gagal terdeteksi dicatat.
- [ ] Guru bisa membuka ulang, dan jawaban serta sisa waktu benar.
- [ ] Waktu habis mengumpulkan otomatis walau browser sudah ditutup.
- [ ] Siswa tidak bisa membaca kunci atau data siswa lain (diuji langsung ke API).
- [ ] 20 siswa mengerjakan bersamaan tanpa jawaban hilang.

### Asumsi yang bisa Anda ubah

- Teknologi: Astro statis, Supabase, dan Vercel.
- Terkunci pada kejadian keluar pertama.
- Batas putar audio bisa diubah guru, dan hitungannya tidak diulang saat siswa kembali ke soal.

## 5. Prompt untuk agen koding

Simpan bagian 1 sampai 4 sebagai `PRD-UJIAN.md` di folder proyek, lalu tempel prompt ini.

```markdown
# Prompt: Web Ujian JFT dan JLPT ATS

Baca PRD-UJIAN.md sampai habis. Itu satu-satunya acuan. Ini proyek BARU yang berdiri
sendiri: jangan memakai kode, database, atau akun dari proyek lain.

Teknologi: Astro statis, CSS biasa, TypeScript secukupnya, tanpa React/Vue/Tailwind,
Supabase (Postgres, Auth, Storage privat, Edge Functions), deploy di Vercel.
Ikuti bagian desain di PRD: UI interaktif dan responsif di HP, tablet, dan laptop,
bernuansa ujian Jepang, mudah dipakai, dan cepat (Lighthouse mobile di atas 90).
Layar pengerjaan tanpa animasi hiasan. Ukur dan laporkan angka sebenarnya.

## Sebelum menulis kode
Tampilkan rencana, struktur folder, daftar halaman, skema tabel, kebijakan RLS per
tabel dan peran, daftar Edge Function/RPC, dan pertanyaanmu. Berhenti dan tunggu
persetujuan saya.

## Tahapan (berhenti setelah tiap tahap)
1. Fondasi: login ID + PIN, ganti PIN, penguncian, peran, kelola akun dan kelas,
   admin pertama lewat skrip setup (PIN acak, tampil sekali, wajib ganti).
2. Tabel cbt_* beserta RLS, bucket privat, bank soal (teks, gambar, audio).
3. Pembuatan ujian: pilih JFT atau JLPT (dan level), nilai per soal, waktu total,
   jadwal, peserta, token, pratinjau.
4. Layar ujian: navigasi bebas, simpan otomatis, timer server.
5. Aturan keluar = selesai (pop-up peringatan saat menutup, memuat ulang, atau
   Kembali; Batal = lanjut) dan buka ulang oleh guru. Admin bisa mematikan aturan
   ini per ujian dan membatalkan penguncian, dengan alasan yang dicatat.
6. Penilaian, hasil, pantauan, rekap CSV.
7. Uji semua kriteria selesai, lalu README.
JFT dan JLPT selalu terpisah: soal, ujian, dan rekap tidak dicampur.

## Aturan
- Jangan menambah fitur di luar PRD tanpa bertanya. Jika tidak jelas, tanya.
- Kunci jawaban, waktu, dan nilai hanya diputuskan server.
- Jangan taruh service role key, rahasia, atau data siswa di repo, frontend, atau log.
- Jangan menyalin soal, gambar, atau logo resmi. Contoh soal buatan sendiri dan
  ditandai [CONTOH].
- Jangan menjalankan perintah yang menghapus data tanpa persetujuan saya.
- Jangan klaim sistem anti-curang. Laporkan jenis "keluar" yang tidak terdeteksi
  di tiap perangkat.

## Laporan tiap tahap
Apa yang jadi dan cara mencobanya; uji yang benar-benar dijalankan beserta hasilnya
(pisahkan yang belum diuji); langkah manual saya; masalah yang tersisa.
```
