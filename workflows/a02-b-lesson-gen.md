# Workflow A02-B — Soạn Bài Học Thuật (Lesson Generation)

> **Xuất xứ:** Tái dựng chuẩn hóa từ đặc tả A02 & Lesson Import Contract A03-G.1 (`workflow_version: a02-v2.0`).

## Mục tiêu
Tổng hợp một tệp **Markdown học thuật duy nhất** (`.md`) phục vụ học lý thuyết, nghe lại lời giảng, đi lâm sàng và ôn thi vấn đáp — không tách thành 5 file riêng biệt.

## Cấu trúc chuẩn
1. **YAML Frontmatter:** Bắt buộc có `schema_version`, `subject_id`, `lesson_id`, `title`, `audit_status`, và giữ nguyên `request_id`, `workflow_version`, `generation_mode`, `parent_revision` (nếu có).
2. **Các khối Callout học thuật chuẩn Med Atlas Hub:**
   - `> [!LS]` — Câu hỏi kích hoạt tư duy trước khi đọc (gắn mã `**Q01.**`).
   - `> [!LECTURER]` — Điểm nhấn & transcript lời giảng (bọc nguyên văn trong `<details>` đóng mặc định).
   - `> [!VIGNETTE]` — Ca lâm sàng giảng viên / Bệnh án mẫu sinh viên đã khử định danh.
   - `> [!ANSWER]` — Chốt đáp án & giải thích (gắn khớp `**Q01.**`).
   - `> [!IMAGE_PENDING]` — Vị trí chờ bổ sung hình ảnh gốc (ghi rõ `Asset ID`, tên file gốc, trang/slide).
   - `> [!NEEDS_REVIEW]` — Nội dung cần đối chiếu lại tài liệu gốc.
3. **Trích dẫn & Liên kết nội bộ:**
   - Dùng `[Nguồn Sxx · vị trí]` nhất quán; liên kết đề mục nội bộ bằng `§x.y`.
   - Ký hiệu y khoa dùng chuẩn Unicode NFC (`β`, `≥`, `≤`, `−`, `SpO₂`, `10⁹/L`).

## Khi cập nhật bài hiện có (Incremental Update)
- Đọc gói cập nhật (Update Package) chứa bản BASE Markdown + `sources.json` hiện tại.
- **Chỉ chỉnh sửa phạm vi `update_scope` được yêu cầu** (trừ khi `generation_mode = FULL_REGENERATION`).
- Giữ nguyên `lesson_id`, các khối `IMG-xxx`, ảnh người dùng đã chèn, trích dẫn hợp lệ và transcript đã có.
