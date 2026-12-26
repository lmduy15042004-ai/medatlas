# Workflow A02-A — Khảo sát & Lập Bản đồ Nguồn (Source Mapping)

> **Xuất xứ:** Tái dựng chuẩn hóa từ đặc tả A02 của Med Atlas Hub (workflow_version: `a02-v2.0`).

## Mục tiêu
Khảo sát toàn bộ nguồn tài liệu liên quan đến tên bài học trong NotebookLM của môn trước khi viết bài, bảo đảm không bỏ sót slide, giáo trình, hướng dẫn Bộ Y tế, lời giảng (transcript), bệnh án mẫu và câu hỏi vấn đáp.

## Các bước thực hiện
1. **Liệt kê nguồn liên quan:** Đánh số tuần tự `S01, S02, ...` kèm tên file chính xác, loại nguồn (`textbook_ocr`, `national_guideline`, `lecture_slide`, `lecturer_transcript`, `question_bank`, `student_case`) và trạng thái truy cập (`READABLE`, `READABLE_OCR`, `FOUND_BUT_PARTIAL`).
2. **Lập khung đề mục (H2–H4):** Đối chiếu mục tiêu học tập giáo trình và slide để xây dựng cấu trúc bài hợp lý theo mẫu bài soạn (Lesson Template) được yêu cầu.
3. **Ánh xạ nguồn theo đề mục:** Ghi nhận từng vị trí cụ thể (`PDF p.XXX · ĐXX`, `Trang in XX`, `Slide XX`, `P1-TXX`, `Bảng X`, `Sơ đồ X`).
4. **Đánh dấu khoảng trống & xung đột:** Ghi nhận sớm mọi chỗ OCR lỗi, transcript bán phần hoặc khác biệt giữa giáo trình và hướng dẫn Bộ Y tế để chuyển thành `NEEDS_REVIEW`.

## Điều kiện bắt buộc
Tuân thủ toàn bộ quy tắc trong `workflows/a02-integrity-rules.md`.
