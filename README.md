# Arena Debat AI

Aplikasi web debat AI terinspirasi dari format **AI Debates** (*Clarified Mind*): dua AI beradu argumen (Pembukaan → Sanggahan → Penutup), sementara **panel juri** menilai setiap giliran dari **0–100** pada **5 indikator penilaian**.

Proyek ini dikemas sebagai **Static Web App (`output: "export"`)** sehingga dapat langsung di-*deploy* gratis dan diakses dari mana saja melalui **GitHub Pages** maupun **Cloudflare Pages**.

## Fitur Utama

1. **Debat Manual (Copy-Paste Prompt)** — *Tanpa API Key*
   - Sistem merakit otomatis **Prompt Debater** untuk tiap babak (beserta konteks transkrip) dan **Prompt Juri** 5 indikator.
   - Tinggal *copy-paste* ke chat AI mana pun yang dibuka di browser, lalu tempel balasan argumen & skor ke arena.
2. **Debat Otomatis dengan Custom API**
   - Bebas mendaftarkan koneksi API sesuai AI yang kamu punya (Nama tampilan, Format protokol endpoint *OpenAI-Compatible / Google Gemini REST / Anthropic Messages*, Base URL, Model ID, dan API Key) lengkap dengan tombol **Tes Koneksi**.
   - Kunci API dan riwayat debat disimpan langsung di browser pengguna masing-masing (`localStorage`).
3. **5 Indikator Penilaian Juri (0–100)**
   - *Logika & Penalaran*, *Bukti & Fakta*, *Ketajaman Sanggahan*, *Kejelasan & Fokus*, serta *Daya Persuasi & Etika*.

## Sanggahan dan rujukan

Debat baru menyediakan 2 menit per sanggahan (sekitar 260–330 kata). Di **Format debat**, pilih 1, 2, atau 3 menit dan buka **Fokus tiap ronde sanggahan** untuk melihat tugas peserta. Pembukaan dan penutup masing-masing 1 menit. Debat yang sudah tersimpan mempertahankan durasi lamanya.

Peserta menanggapi klaim terkuat dari giliran terakhir lawan. Hingga enam ronde tersedia untuk menguji klaim utama, kualitas bukti, premis tersembunyi, keberatan terbuka, penjelasan alternatif, dan batas posisi sendiri. Ronde sanggahan terakhir selalu meminta penyelesaian sengketa utama, berapa pun jumlah ronde yang dipilih.

Di **Rujukan bersama**, tempel identitas sumber, temuan atau kutipan, dan konteksnya. Kedua peserta dan juri menerima bahan yang sama. Rujukan disimpan dalam draf dan riwayat serta ikut diekspor. Saat topik berubah, tinjau kembali rujukan sebelum menggunakannya untuk topik baru.

Mode manual dan API menggunakan instruksi yang sama. Materi yang lebih panjang dapat menambah pemakaian token. Aplikasi tidak membuka tautan atau memeriksa kebenaran sitasi secara otomatis. Periksa sumber asli sebelum memublikasikan hasil debat. Simulasi Demo memakai teks contoh dan skor acak.

---

## Cara Deploy Agar Bisa Diakses di Mana Saja

### Opsi 1 — GitHub Pages (Gratis & Otomatis via GitHub Actions)

Workflow otomatis sudah disiapkan di [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml):

1. Push repositori ini ke GitHub (branch `main`).
2. Buka repositori di GitHub → **Settings** → **Pages**.
3. Pada bagian **Build and deployment → Source**, pilih **GitHub Actions**.
4. Setiap push ke `main` akan otomatis mem-*build* dan menerbitkan web di `https://<username>.github.io/<nama-repo>/`.

### Opsi 2 — Cloudflare Pages (Gratis + Edge Proxy CORS Otomatis)

Dilengkapi konfigurasi [`wrangler.toml`](./wrangler.toml) dan Cloudflare Pages Function [`functions/api/proxy.ts`](./functions/api/proxy.ts) sehingga endpoint API kustom yang tidak mengaktifkan CORS browser tetap bisa dipanggil lancar lewat *edge proxy* Cloudflare:

1. Masuk ke dashboard **Cloudflare** → **Workers & Pages** → **Create** → tab **Pages** → **Connect to Git**.
2. Pilih repositori GitHub proyek ini.
3. Isi pengaturan build:
   - **Build command**: `npm run build`
   - **Build output directory**: `out`
4. Klik **Save and Deploy** — web langsung online di `https://<nama-proyek>.pages.dev`!

---

## Menjalankan Secara Lokal

```bash
npm install
npm test
npm run dev
```

Untuk membangun folder statis `out/`:

```bash
npm run build
npm run start
```
