# Med Atlas Hub — Lộ trình phát triển (Roadmap)

Cập nhật: 2026-12-25  
Kiến trúc: Local-first · Academic Editorial UI · Không phụ thuộc server trả phí.

---

## Tổng quan các giai đoạn

| Phase | Tên giai đoạn | Trạng thái | Ghi chú thực tế |
|---|---|---|---|
| **A01** | OCR & NotebookLM Source Processing | **COMPLETED** | Chuẩn hóa OCR tài liệu scan (`BỆNH HỌC LAO PNT 2024.pdf`) và đối chiếu nguồn NotebookLM. |
| **A02** | Academic Lesson Generation & Audit (A02-A, A02-B, A02-C) | **COMPLETED** | Bài thí điểm `Xet-nghiem-chan-doan-lao-va-lao-khang-thuoc.md` + `sources.json` (`AUDITED_WITH_WARNINGS`). |
| **A03-A** | Medical Markdown Renderer | **COMPLETED** | 17/17 unit & integration tests PASS (`medical-renderer.js`, `editor-roundtrip.js`). |
| **A03-B** | Interactive Citations & Source Map (B.1, B.1.1, B.1.2) | **COMPLETED** | Citation Engine 2 lớp, Contextual Sidebar State B, 3 chế độ hiển thị, 40/40 E2E B.1.1 PASS. |
| **A03-C** | Image Management & Direct Insertion | **SKIPPED** | Bỏ qua theo lộ trình rút gọn; giữ nguyên placeholder `IMAGE_PENDING` và chèn ảnh qua editor. |
| **A03-D** | Five Study Modes | **SKIPPED** | Bỏ qua theo lộ trình rút gọn. |
| **A03-E** | Transcript & Recording Studio | **SKIPPED** | Bỏ qua theo lộ trình rút gọn; giữ nguyên 23 khối transcript nguyên văn trong bài. |
| **A03-F** | Question Bank (Ngân hàng Vấn đáp) | **COMPLETED** | Đã triển khai `question-bank-engine.js` & `question-bank-ui.js`, lưu trạng thái học trong IndexedDB. |
| **A03-F.1** | Active Oral-Exam Practice & Spaced Repetition | **BOOKMARKED / DEFERRED** | Lưu bookmark triển khai sau (chi tiết bên dưới). |
| **A03-G.1** | Smart Lesson Import & Version Management | **COMPLETED** | 64/64 tests PASS, 16/16 ảnh nghiệm thu, 0 lỗi console. Import Engine độc lập UI, IndexedDB v2, Smart Pairing, Validation, Versioning, Rollback, Bulk Import. |
| **A03-G.2** | Lesson Composer | **COMPLETED** | Nút "Soạn bài mới", sidebar gọn (Q1=B), Lesson Templates theo môn (Q3=C), tạo đơn lẻ & hàng loạt (Q4=B), menu "Cập nhật ▾" & Update Package cho IndexedDB (Q5=C). |
| **A03-G.3** | Gemini Workflow Integration | **COMPLETED** | Bộ 4 file `workflows/a02-*.md`, Short Command + Full Prompt dự phòng (Q2=C), Quản lý Prompt có phiên bản & khóa Nguyên tắc toàn vẹn (Q6=C), 22/22 test PASS. |
| **A03-G.4** | Local Bridge & Automatic Lesson Reception | **PENDING** | Local Bridge để Gemini qua Easy MCP chuyển kết quả về Hub và Hub tự phát hiện bài mới (không tự commit). |
| **A03-G.5** | GitHub Cross-device Synchronization | **PENDING** | Đồng bộ đa thiết bị qua hạ tầng GitHub phù hợp, kiểm tra quyền riêng tư và xử lý xung đột. |
| **A03-G.6** | Incremental Lesson Update | **PENDING** | Cập nhật từng phần theo nguồn mới (transcript, slide, giáo trình, bệnh án, câu hỏi). |
| **A03-H** | Full System Validation | **PENDING** | Kiểm thử tổng thể toàn bộ hệ thống trước phát hành. |
| **A04** | Clinical Inquiry & Clinical Reasoning Workspace | **PENDING** | Không gian thắc mắc và biện luận lâm sàng cá nhân. |

---

## Nội dung Bookmark — A03-F.1 (DEFERRED)

Các tính năng đã được ghi nhận nhưng **chưa triển khai trong G.1**:
* Chế độ Tra cứu và Tự ôn tách biệt.
* Phiên luyện vấn đáp theo lượt.
* Tự nhập câu trả lời của người học.
* Tự đánh giá mức độ ghi nhớ sau mỗi câu.
* Spaced Repetition (lập lịch ôn tập giãn cách).
* Lịch sử học cá nhân chi tiết theo phiên.
* Nhắc câu hỏi đến hạn ôn.
