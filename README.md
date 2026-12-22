# Med Atlas Hub

Website thư viện học tập y khoa theo đặc tả **Modern Academic Library v2.0** (Charcoal Library Dark mode / Warm Paper Light mode).

## Chạy thử trên máy tính
```bash
python -m http.server 8000
```
Mở `http://localhost:8000`.

## Đưa lên GitHub Pages
1. Tạo repo mới trên GitHub và đẩy toàn bộ thư mục này lên nhánh `main`.
2. Vào **Settings → Pages → Build and deployment → Source: Deploy from a branch (`main` / `/root`)**.
3. Khi thêm môn/bài mới: tạo file `.md` trong `content/<ma-mon>/` và thêm 1 dòng vào `data/catalog.json` (không cần sửa HTML/CSS/JS).
