# PROJECT 144p (Beta)

Website editor gambar (pemburik gambar) dengan fitur **Pemburik**, **Teks**, dan **Transform**, plus sistem akun pengguna (daftar, masuk, logout, dan lupa password).

| Before | After |
|:-------|:------|
| <img src="assets/image/test.png" width="200" alt="test"> | <img src="assets/image/buriq_test.jpg" width="150" alt="buriq test"> |

## Teknologi

- Node.js (>= 20.19) + Express 5
- MongoDB Atlas + Mongoose
- express-session + connect-mongo (session disimpan di MongoDB)
- bcryptjs (hash password), express-rate-limit (pembatasan percobaan)
- nodemailer (pengiriman email reset password lewat SMTP)
- HTML, CSS, JavaScript frontend murni (tanpa framework)
- dotenv (konfigurasi environment)
- Pengujian: `node:test` + `mongodb-memory-server`

## Struktur folder

```text
Project-144p-beta/
├── assets/image/          gambar ikon dan contoh
├── config/db.js           koneksi MongoDB
├── css-js/                CSS dan JavaScript frontend
│   ├── app.css, burik.js, text.js, transform.js   editor gambar
│   ├── auth.css                                    gaya halaman akun
│   ├── nav-auth.css                                gaya menu akun di beranda
│   ├── auth-pages.js                               logika form daftar/masuk/reset
│   ├── auth-nav.js                                 status login dan menu akun
│   └── edit-history.js                             penyimpanan dan tampilan riwayat edit
├── lib/
│   ├── validation.js      validasi input
│   └── mailer.js          pengiriman email reset password
├── middleware/csrf.js     pembuatan dan pemeriksaan token CSRF
├── middleware/require-auth.js autentikasi endpoint privat
├── models/User.js         skema pengguna
├── models/EditHistory.js  metadata proyek dan pengaturan editing
├── routes/auth.js         endpoint autentikasi
├── routes/edit-history.js API riwayat dan berkas privat
├── tests/                 pengujian otomatis
├── index.html             halaman editor
├── riwayat.html           halaman Riwayat Edit (perlu login)
├── login.html             halaman masuk
├── register.html          halaman daftar
├── forgot-password.html   halaman lupa password
├── reset-password.html    halaman atur ulang password
├── server.js              server Express
├── .env.example           contoh konfigurasi environment
└── package.json
```

## Cara instalasi

1. Pasang Node.js versi 20.19 atau lebih baru.
2. Di folder project, jalankan:

   ```sh
   npm install
   ```

3. Di MongoDB Atlas, izinkan IP komputer pada **Network Access** dan pastikan user database dapat membaca/menulis database (misalnya `144p_database`).

## Konfigurasi `.env`

Salin `.env.example` menjadi `.env`:

```powershell
Copy-Item .env.example .env
```

Di Windows Command Prompt (`cmd`) gunakan `copy .env.example .env`.

Isi nilai berikut:

| Variabel | Wajib | Keterangan |
|---|---|---|
| `PORT` | tidak | Port server, default `3000` |
| `MONGODB_URI` | ya | Connection string MongoDB Atlas |
| `SESSION_SECRET` | ya | String acak minimal 32 karakter |
| `NODE_ENV` | tidak | `development` atau `production` |
| `TRUST_PROXY` | tidak | Isi `1` hanya jika di belakang reverse proxy HTTPS |
| `APP_URL` | tidak | URL publik aplikasi untuk tautan reset password, default `http://localhost:3000` |
| `SMTP_HOST` | untuk email | Host server SMTP |
| `SMTP_PORT` | tidak | Default `587` |
| `SMTP_SECURE` | tidak | `true` untuk port 465 |
| `SMTP_USER` | untuk email | Username SMTP |
| `SMTP_PASS` | untuk email | Password / app password SMTP |
| `MAIL_FROM` | untuk email | Alamat pengirim, misalnya `PROJECT 144p <no-reply@example.com>` |

Buat `SESSION_SECRET` dengan:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Jangan commit atau membagikan file `.env`. `.env` sudah diabaikan oleh `.gitignore`.

## Cara menjalankan server

```sh
npm run dev
```

Atau tanpa mode watch:

```sh
npm start
```

Buka `http://localhost:3000` di browser.

Penting:

- Selalu buka lewat `http://localhost:3000`. Jangan membuka file HTML langsung (klik dua kali), jangan memakai Live Server, dan jangan memakai GitHub Pages untuk fitur akun. Semua request `/api/auth/*` harus menuju server Express.
- Server hanya mulai setelah MongoDB terhubung. Jika `MONGODB_URI` atau `SESSION_SECRET` salah, server berhenti dan menampilkan pesan di terminal.
- Jika browser menampilkan **Failed to fetch** saat daftar/masuk, artinya browser tidak bisa mencapai server. Periksa: server masih berjalan di terminal, URL adalah `http://localhost:3000/...`, dan tidak ada pesan error di terminal server.

## Konfigurasi layanan email (lupa password)

Fitur lupa password mengirim tautan reset lewat SMTP. Server tidak memiliki kredensial email bawaan, jadi isi variabel `SMTP_*` dan `MAIL_FROM` di `.env`.

Contoh Gmail (butuh App Password, bukan password biasa):

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=akunanda@gmail.com
SMTP_PASS=app-password-16-karakter
MAIL_FROM="PROJECT 144p <akunanda@gmail.com>"
```

Contoh penyedia SMTP lain seperti Brevo, Mailtrap, atau Resend SMTP mengikuti format yang sama.

Jika `SMTP_HOST` dan `MAIL_FROM` kosong, permintaan reset tetap diproses dan responsnya tetap sama (tidak membocorkan apakah email terdaftar), tetapi email **tidak dikirim**. Server menulis peringatan `Layanan email belum dikonfigurasi` di terminal. Tidak ada token yang ditulis ke log.

## Fitur keamanan

- Password di-hash dengan bcrypt (cost 12). Field password tidak pernah dikirim ke frontend.
- Session disimpan di MongoDB (`sessions`), cookie `144p.sid` bersifat `HttpOnly`, `SameSite=Lax`, dan `Secure` saat `NODE_ENV=production`.
- Session ID dibuat ulang setelah login (mencegah session fixation).
- Logout menghapus session di database dan cookie di browser.
- Token CSRF disimpan di session dan wajib dikirim pada header `X-CSRF-Token` untuk semua POST. Permintaan lintas situs (`Origin` / `Sec-Fetch-Site` berbeda) ditolak.
- Rate limit: login 8 kali/15 menit, daftar 20 kali/15 menit, lupa password 5 kali/15 menit, reset password 10 kali/15 menit.
- Token reset password: 32 byte acak, hanya hash SHA-256 yang disimpan di database, berlaku 15 menit, sekali pakai, dan dihapus setelah dipakai.
- Respons lupa password selalu sama untuk email terdaftar maupun tidak terdaftar.
- Error database saat runtime dikembalikan sebagai HTTP 503 dengan pesan umum, tanpa detail internal.
- Header keamanan dasar: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`.

## Endpoint API

Semua endpoint mengembalikan JSON. Endpoint POST memerlukan header `X-CSRF-Token` yang didapat dari `GET /api/auth/me`.

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/auth/me` | Status login, data pengguna, dan token CSRF |
| POST | `/api/auth/register` | Daftar akun baru. Body: `name`, `email`, `password`, `confirmPassword` |
| POST | `/api/auth/login` | Masuk. Body: `email`, `password` |
| POST | `/api/auth/logout` | Keluar dan menghapus session |
| POST | `/api/auth/forgot-password` | Minta tautan reset. Body: `email` |
| POST | `/api/auth/reset-password` | Atur ulang password. Body: `token`, `password`, `confirmPassword` |
| GET | `/api/edit-history` | Daftar maksimal 100 proyek milik akun aktif |
| POST | `/api/edit-history/assets/source` | Unggah gambar sumber privat (maks. 20 MB) |
| POST | `/api/edit-history/assets/thumbnail` | Unggah thumbnail JPEG/PNG/WebP (maks. 200 KB) |
| POST | `/api/edit-history/assets/result` | Unggah hasil JPG privat (maks. 20 MB) |
| POST | `/api/edit-history` | Buat riwayat proyek |
| GET | `/api/edit-history/:id` | Detail dan konfigurasi proyek pemilik |
| GET | `/api/edit-history/:id/source` | Gambar sumber privat untuk melanjutkan editing |
| GET | `/api/edit-history/:id/result` | Hasil gambar privat |
| GET | `/api/edit-history/:id/thumbnail` | Thumbnail privat |
| PUT | `/api/edit-history/:id` | Perbarui konfigurasi dan hasil proyek pemilik |
| DELETE | `/api/edit-history/:id` | Hapus riwayat dan berkas yang tidak lagi dipakai |

Kode status penting: `200` sukses, `201` akun dibuat, `400` input tidak valid, `401` kredensial salah, `403` CSRF/sesi/lintas situs ditolak, `409` email sudah terdaftar, `429` terlalu banyak percobaan, `503` database tidak tersedia.

Contoh alur lupa password:

1. Pengguna membuka `/login.html`, klik **Lupa password?**.
2. Isi email di `/forgot-password.html`.
3. Server membuat token acak, menyimpan hash + waktu kedaluwarsa (15 menit), lalu mengirim email berisi `APP_URL/reset-password.html?token=...`.
4. Pengguna membuka tautan, mengisi password baru di `/reset-password.html`.
5. Server memvalidasi token, menyimpan password baru (bcrypt), lalu menghapus token. Pengguna diarahkan ke halaman masuk.

## Pengujian

```sh
npm test
```

Pengujian memakai `mongodb-memory-server` (database MongoDB sementara, bukan database Atlas) dan tidak menyentuh data asli. Pada pemakaian pertama, paket ini mengunduh binary MongoDB ke cache lokal.

Cakupan pengujian:

- Validasi input (unit test): nama, email, password, konfirmasi, token reset.
- `GET /api/auth/me` mengembalikan JSON + cookie session.
- CSRF: token kosong/salah dan permintaan lintas situs ditolak.
- Register: input tidak valid, sukses (bcrypt hash tersimpan, email dinormalisasi), email duplikat.
- Login: password salah, email tidak terdaftar, login sukses dengan session ID baru.
- Logout: session dihancurkan dan cookie dihapus.
- Forgot password: email terdaftar mendapat tautan, hanya hash token yang disimpan, masa berlaku 15 menit, email tidak terdaftar mendapat respons sama tanpa email.
- Reset password: token salah, password lemah, token valid (sekali pakai), token kedaluwarsa ditolak, login dengan password lama gagal dan password baru berhasil.
- Riwayat edit: hanya pengguna login dapat mengakses; pengguna lain tidak dapat membaca/mengubah/menghapus proyek; hasil dan konfigurasi tetap tersedia setelah login ulang.
- Rate limit login mengembalikan HTTP 429.
- Halaman HTML tersedia dan rute API tidak dikenal mengembalikan JSON 404.

## Deployment

1. Siapkan server/hosting Node.js (misalnya Render, Railway, VPS) dan database MongoDB Atlas.
2. Set variabel environment di panel hosting: `MONGODB_URI`, `SESSION_SECRET`, `NODE_ENV=production`, `TRUST_PROXY=1` (jika di belakang proxy HTTPS), `APP_URL=https://domainanda.com`, dan variabel `SMTP_*` + `MAIL_FROM`.
3. Jalankan `npm install --omit=dev` lalu `npm start`.
4. Pastikan IP server hosting diizinkan di MongoDB Atlas Network Access.
5. Jangan deploy sebagai situs statis (GitHub Pages) jika fitur akun dibutuhkan. Workflow `.github/workflows/static.yml` hanya untuk konten statis dan tidak menjalankan server Express.
6. Sediakan disk persisten untuk folder `data/edit-history`; berkas gambar disimpan di sana, bukan di MongoDB.

## Riwayat Edit

Setelah mengedit gambar dan menekan **Download image**, hasil JPG tetap diunduh seperti sebelumnya. Jika pengguna sudah masuk, editor menyimpan gambar sumber, hasil JPG, dan thumbnail di `data/edit-history/<userId>/` (direktori ini diabaikan Git), lalu menyimpan metadata serta konfigurasi transformasi di koleksi MongoDB `edithistories`. Gambar berukuran besar tidak disimpan di MongoDB. Endpoint gambar memeriksa pemilik dari session; direktori penyimpanan tidak disajikan sebagai file statis.

Menu **Riwayat Edit** hanya ditampilkan setelah login. Proyek dapat dilihat, dibuka kembali (gambar sumber dan seluruh pengaturan editor dipulihkan), atau dihapus. Semua perubahan menggunakan session aktif dan token CSRF yang sama seperti API autentikasi.
