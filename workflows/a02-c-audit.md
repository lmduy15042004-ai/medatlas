# Workflow A02-C — Kiểm Duyệt Học Thuật Hai Lượt & Xuất Bản Đồ Nguồn

> **Xuất xứ:** Tái dựng chuẩn hóa từ đặc tả A02 & A03-G.1 (`workflow_version: a02-v2.0`).

## Mục tiêu
Kiểm duyệt chéo bài soạn A02-B và xuất đồng bộ cặp đầu ra tương thích hoàn toàn với **Import Engine A03-G.1**:
1. `<lesson_id>.md`
2. `<lesson_id>.sources.json`

## Quy trình kiểm duyệt hai lượt
1. **Lượt 1 — Đối chiếu cấu trúc & bằng chứng:**
   - Rà mọi `[Nguồn Sxx ...]` bảo đảm khớp `sources[]` trong `sources.json` (0 `UNRESOLVED`).
   - Kiểm tra từng `evidence[]` có đúng `pdf_page` / `printed_page` / `slide_number` / `paragraph`, không gán nhầm đoạn.
   - Kiểm tra toàn bộ câu hỏi `Q01..Qnn` có đáp án tương ứng hoặc ghi rõ chưa có đáp án.
   - Kiểm tra toàn bộ `transcripts[]` có anchor tương ứng trong Markdown.
2. **Lượt 2 — Kiểm tra toàn vẹn học thuật & an toàn dữ liệu:**
   - Không còn thông tin định danh bệnh nhân trong bệnh án mẫu.
   - Mọi bảng OCR lỗi hoặc điểm mâu thuẫn đều có `> [!NEEDS_REVIEW]` và bản ghi trong `review_items[]`.
   - Đánh giá trung thực `audit_status` (`AUDITED_WITH_WARNINGS` nếu còn bất kỳ cảnh báo/OCR/transcript bán phần nào).

## Schema `sources.json` tương thích A03-G.1
Gồm các khóa: `schema_version`, `lesson_id`, `subject_id`, `title`, `source_mode`, `notebook_id`, `request_id`, `workflow_version`, `generation_mode`, `parent_revision`, `sources[]`, `sections[]`, `evidence[]`, `transcripts[]`, `questions[]`, `clinical_cases[]`, `figures[]`, `tables[]`, `flowcharts[]`, `review_items[]`, `study_modes`, `audit`.
