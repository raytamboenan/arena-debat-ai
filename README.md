# Arena Debat AI

Aplikasi web debat AI terinspirasi dari format **AI Debates** (*Clarified Mind*): dua AI beradu argumen (Pembukaan → Sanggahan → Penutup), sementara **panel juri** menilai setiap giliran dari **0–100** pada **5 indikator penilaian**.

Proyek ini dikemas sebagai **Static Web App (`output: "export"`)** sehingga dapat langsung di-*deploy* gratis dan diakses dari mana saja melalui **GitHub Pages** maupun **Cloudflare Pages**.

## Fitur Utama

1. **Debat Manual (Copy-Paste Prompt)** — *Tanpa API Key*
   - Salin prompt peserta untuk tiap giliran, lalu tempel argumennya sampai kedua penutup selesai.
   - Gunakan satu prompt per juri di akhir debat. Arena menempatkan skor dan komentar di setiap giliran.
2. **Debat Otomatis dengan Custom API**
   - Bebas mendaftarkan koneksi API sesuai AI yang kamu punya (Nama tampilan, Format protokol endpoint *OpenAI-Compatible / Google Gemini REST / Anthropic Messages*, Base URL, Model ID, dan API Key) lengkap dengan tombol **Tes Koneksi**.
   - Kunci API dan riwayat debat disimpan langsung di browser pengguna masing-masing (`localStorage`).
3. **Debat Tanya Jawab** · salin dan tempel tanpa API
   - Pilih 3–10 babak dan sunting satu pertanyaan per babak. Atur waktu jawaban dan sanggahan secara terpisah, masing-masing 60, 90, 120 atau 150 detik per peserta.
   - Moderator membuka debat dan memperkenalkan peserta. Keduanya menjawab pertanyaan yang sama secara mandiri, lalu saling menyanggah satu kali. Peserta pertama bergantian setiap babak. Gunakan percakapan AI baru agar konteks mengikuti prompt.
   - Timer dan estimasi waktu membantu menyiapkan naskah. Setelah sanggahan terakhir, satu prompt per juri mencakup semua giliran. Skor setiap babak merangkum jawaban dan sanggahan. Markdown lengkap memuat pembukaan, pertanyaan, nilai dan ulasan yang sudah disimpan.
4. **5 Indikator Penilaian Juri (0–100)**
   - *Logika & Penalaran*, *Bukti & Fakta*, *Ketajaman Sanggahan*, *Kejelasan & Fokus*, serta *Daya Persuasi & Etika*.

## Penilaian akhir Debat Manual dan Tanya Jawab

1. Simpan giliran terakhir untuk membuka **Penilaian akhir**. Jika kamu membuka kembali debat dari riwayat, klik **Penilaian akhir** di atas transkrip.
2. Pilih juri, klik **Salin prompt juri**, lalu tempel di percakapan AI baru. Prompt memuat seluruh transkrip aktif, bahan rujukan, bobot tiap babak dan templat JSON. Nilai juri lain dan versi argumen terdahulu tidak disertakan.
3. Tempel seluruh jawaban JSON sekali. Tinjau **Pratinjau penempatan nilai**, lalu klik **Terapkan**. Arena berpindah ke juri yang belum selesai.
4. Klik skor di bawah argumen untuk membaca komentar, melihat indikator, atau mengoreksi satu giliran. Hasil akhir muncul setelah setiap giliran dinilai oleh semua juri.

Contohnya, tiga ronde sanggahan dengan dua pembukaan dan dua penutup menghasilkan sepuluh giliran. Tiga juri cukup memberikan tiga jawaban yang menghasilkan 30 penilaian terpisah. Juri diminta menilai secara kronologis berdasarkan informasi yang tersedia pada setiap giliran. Semua giliran terlihat oleh AI dalam satu prompt, jadi tinjau komentarnya untuk memeriksa kepatuhan terhadap aturan ini.

Setiap penilaian memerlukan kode giliran unik, skor bulat 0–100 untuk semua indikator dan komentar. Jika JSON terpotong, ada kode yang hilang atau salah, atau transkrip sudah berubah, Arena menolak seluruh jawaban juri itu. Setelah mengubah argumen atau referensi, salin prompt baru. Nilai sah yang sudah ada tetap dipertahankan kecuali kamu mencentang opsi untuk menggantinya. Perubahan skor masuk ke riwayat revisi.

## Catatan Akhir Dewan Juri

Setelah skor final muncul, pilih **Buat catatan akhir juri** di bawah hasil debat. Fitur ini opsional dan tersedia di ketiga mode. Ulasan baru dibatasi 120 kata untuk target maksimal satu menit pada kecepatan 120 kata per menit. Durasi audio sebenarnya mengikuti tempo dan jeda pembacaan.

1. Klik **Salin prompt ulasan**. Prompt mencakup jawaban kedua peserta, referensi, skor akhir, serta skor dan komentar setiap juri per giliran. Saat menyalin ke AI lain, pastikan seluruh bahan tersebut boleh dibagikan.
2. Tempel di percakapan AI baru. AI diminta menyusun satu ulasan bersama yang menjelaskan pertukaran argumen paling menentukan, kekuatan dan keterbatasan kedua pihak, serta saran konkret. Skor tetap mengikuti hasil Arena.
3. Tempel jawaban lengkap atau unggah berkas teks UTF-8 `.txt` atau `.md` hingga 64 KB. Periksa hasilnya lalu klik **Simpan catatan**. Kode versi pada baris pertama dipakai untuk mencocokkan jawaban dan dihapus dari narasi. Jika kamu memasukkan teks tanpa kode, periksa sendiri kecocokannya dengan debat terbaru.

Untuk langsung membuat naskah video, pilih **Simpan & unduh .md**. Jika catatan sudah tersimpan, pilih **Unduh Markdown lengkap** di bawah catatan. Gunakan berkas ini untuk video lengkap karena memuat nilai dan komentar setiap juri per giliran. Pada generator v7.2.2, moderator membacakan catatan sekali setelah pengumuman hasil dalam mode penuh. Mode cuplikan melewati penutup.

Catatan dapat dibaca, disunting dan disalin dari debat yang tersimpan di browser. Jika argumen, referensi, skor atau komentar juri berubah, buat ulasan baru. Arena menyembunyikan catatan yang sudah tidak cocok dari tampilan dan ekspor. Langkah ini tidak memanggil API atau mengubah perhitungan nilai.

## Mengisi posisi dan persona dari topik

Di ketiga mode, ketik atau pilih topik. Di **Posisi & persona A/B**, pilih AI kustom lalu klik **Isi dengan AI**. Jika belum ada koneksi, gunakan **Tambah AI**. Mode manual tetap bisa dipakai tanpa API.

Arena hanya meminta profil saat tombol diklik. AI menerima topik dengan instruksi sesuai bahasa debat dan menyusun pendirian serta gaya bicara yang berbeda untuk kedua pihak. Untuk menentukan kubu, cantumkan pembagian A dan B dalam topik. Nama peserta, model debat, pengaturan juri dan rujukan tetap sama.

**Batalkan** menghentikan penantian. Mengganti topik, bahasa atau AI pengisi juga membatalkan pengisian yang berjalan. **Urungkan** mengembalikan isian sebelum permintaan terakhir. Kolom yang kamu edit saat menunggu atau setelah jawaban muncul tetap dipertahankan.

## Jika jawaban API lama muncul

**Tes Koneksi** meminta jawaban singkat selama maksimal 30 detik. Saat debat, Arena menunggu hingga 180 detik sejak permintaan peserta atau juri keluar dari antrean. Status **Terhubung** berarti server sudah merespons, meski isi jawaban masih diproses.

Untuk respons bertahap, waktu tunggu 180 detik dimulai lagi ketika ada teks atau penalaran baru. Sinyal koneksi saja tidak memperpanjang waktu tunggu. Jika waktu habis, Arena menghentikan permintaan itu tanpa otomatis mengirim ulang. Jika server menutup aliran tanpa teks, Arena masih bisa mencoba sekali dalam mode respons utuh.

Gunakan **Hentikan** untuk menjeda. **Lanjutkan** mengulang giliran yang belum selesai dan mempertahankan giliran yang sudah tersimpan. Jika hanya skor yang belum lengkap, pilih **Lengkapi penilaian**.

## Estimasi durasi

Ketiga mode menargetkan 120–135 kata lisan per menit. Estimasi peserta memakai 135 kata per menit dan dibulatkan ke atas dalam detik. Dalam bahasa Indonesia, 2024 dan 6,77% masing-masing dihitung lima kata lisan. Titik tiga digit dibaca sebagai pemisah ribuan. Referensi terpisah tidak dihitung. Ringkasan akhir maksimal 120 kata lisan. Angka asli tetap tersimpan dalam naskah. Durasi sebenarnya bergantung pada suara, tempo dan jeda.

## Sanggahan dan rujukan

Debat baru menyediakan 2 menit per sanggahan (sekitar 240–270 kata lisan). Di **Format debat**, pilih 1, 2, atau 3 menit dan buka **Fokus tiap ronde sanggahan** untuk melihat tugas peserta. Pembukaan dan penutup masing-masing 1 menit. Debat yang sudah tersimpan mempertahankan durasi lamanya.

Peserta menanggapi klaim terkuat dari giliran terakhir lawan. Hingga enam ronde tersedia untuk menguji klaim utama, kualitas bukti, premis tersembunyi, keberatan terbuka, penjelasan alternatif, dan batas posisi sendiri. Ronde sanggahan terakhir selalu meminta penyelesaian sengketa utama, berapa pun jumlah ronde yang dipilih.

Buka **Riset & naskah moderator** di ketiga mode setelah mengisi topik, peserta dan jumlah babak. Salin prompt riset ke AI dengan akses pencarian, atau kirim ke API pilihan dengan tombol yang disediakan. Periksa sumber, angka, periode dan pembanding sebelum menekan **Terapkan riset**. Tombol API memakai kuota dan mengirim isi prompt ke penyedia yang dipilih. Akses pencarian bergantung pada penyedia.

Pilih **2. Moderator** untuk membuat pembukaan dan pertanyaan Tanya Jawab dari hasil riset. Tempel JSON moderator, terapkan, lalu tinjau pembukaan dan pertanyaan. Ulangi jika mengubah posisi peserta atau topik.

Di **Rujukan bersama**,  tempel identitas sumber, temuan atau kutipan, dan konteksnya. Kedua peserta dan juri menerima bahan yang sama. Rujukan disimpan dalam draf dan riwayat serta ikut diekspor. Saat topik berubah, tinjau kembali rujukan sebelum menggunakannya untuk topik baru.

Ketiga mode memakai pedoman bukti dan bobot penilaian yang sama. Materi yang lebih panjang dapat menambah pemakaian token. Aplikasi tidak membuka tautan atau memeriksa kebenaran sitasi secara otomatis. Periksa sumber asli sebelum memublikasikan hasil debat. Simulasi Demo memakai teks contoh dan skor acak.

## Menyiapkan naskah video

Di mode manual, tempel seluruh jawaban AI dalam satu kolom. Ucapan ditulis lebih dulu. Untuk pembukaan peserta, jawaban dan sanggahan, AI diminta menaruh `[[REFERENSI]]` (atau `[[REFERENCES]]` dalam bahasa Inggris) pada baris tersendiri, lalu menuliskan sumber yang mendukung tiap klaim. Catatan bukti wajib diisi kecuali pada penutup dan simulasi Demo. Penalaran murni perlu mencantumkan premis dan langkah inferensi. Pemeriksaan struktur tidak menjamin kebenaran isi. Jika catatan kosong, mode API menghentikan giliran sebelum penilaian. Klik Lanjutkan untuk meminta ulang. Mode API memisahkan kedua bagian dengan cara yang sama.

Hanya ucapan yang dihitung untuk estimasi waktu dan disalin lewat **Salin naskah**. Peserta berikutnya dan juri juga menerima catatan sumber dengan label terpisah. Mengedit naskah atau referensi mengarsipkan penilaian lama dan membuka penilaian ulang.

Di arena dan riwayat, buka **Naskah video & referensi** setelah menyimpan satu giliran atau lebih.

| Unduhan | Isi |
| --- | --- |
| Markdown lengkap (.md) | Transkrip, nilai dan komentar per juri, referensi serta catatan akhir moderator jika sudah disimpan. Gunakan untuk membuat video lengkap. |
| Video (.md) | Naskah ringkas dengan skor tiap giliran dan catatan akhir moderator jika tersedia. Rincian nilai dan komentar per juri di tiap giliran serta referensi tidak disertakan. |
| Catatan juri (.txt) | Satu narasi penutup untuk kedua peserta. Tersedia setelah catatan disimpan, termasuk dari halaman riwayat. |
| Suara (.txt) | Ucapan berurutan tanpa judul, nama pembicara, skor, komentar, atau daftar referensi. Untuk suara berbeda, pakai **Salin naskah** pada masing-masing giliran. |
| Referensi (.txt) | Rujukan bersama dan catatan sumber per peserta dan babak, untuk ditinjau editor. |

Kedua jenis Markdown menempatkan **Catatan Akhir Dewan Juri (Dibacakan Moderator)** setelah giliran terakhir, terpisah dari ucapan peserta. Unduh ulang setelah menyimpan atau memperbarui ulasan. Markdown lengkap menempatkan referensi sebelum transkrip. JSON menyertakan ulasan yang masih sesuai, naskah pada `content` dan sumber opsional pada `references` untuk giliran baru. Pada debat lama, periksa kembali sumber yang ditulis dalam kalimat biasa. Aplikasi mengenali format sitasi umum, tetapi tidak menulis ulang kalimat yang menyebut sumber secara langsung. Gunakan **Edit** untuk memindahkannya ke kolom referensi.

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
