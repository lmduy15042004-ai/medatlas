# A02 — Nguyên tắc Toàn vẹn Học thuật Bắt buộc (Integrity Rules)

> **Lưu ý xuất xứ:** Tài liệu này được tái dựng có hệ thống từ đặc tả A02 và hợp đồng nhập bài A03-G.1 của Med Atlas Hub (không phải bản sao nguyên văn một prompt lịch sử rời rạc). Khối nguyên tắc này **bắt buộc áp dụng** cho mọi quy trình soạn bài và cập nhật bài.

## 1. Phạm vi nguồn (`NOTEBOOKLM_STRICT`)
- Chỉ sử dụng tài liệu thực sự truy cập được trong NotebookLM của môn học (Sources và Notes/Transcript được cấp phép).
- Không tự bổ sung kiến thức ngoài nguồn khi chế độ `NOTEBOOKLM_STRICT` đang bật.
- Không bịa số trang PDF, số trang in, số slide, mốc thời gian (timestamp) hoặc mã DOI.

## 2. Truy nguyên bằng chứng & Trích dẫn
- Mọi nhận định học thuật quan trọng phải gắn trích dẫn theo định dạng chuẩn `[Nguồn Sxx · vị trí cụ thể]` (nếu có vị trí) hoặc `[Nguồn Sxx]` (nếu chỉ xác định được tài liệu).
- Không tự chuyển trạng thái `SOURCE_ONLY` → `EXACT_MATCH`, `AMBIGUOUS` → `SUPPORTED`, `FOUND_BUT_PARTIAL` → `FULLY_VERIFIED`.
- Phân biệt rõ **trang PDF** (`PDF p.XXX`) và **trang in** (`Trang in XX`).

## 3. Bảo toàn lời giảng & Khử định danh
- Giữ nguyên văn nội dung transcript giảng viên trong khối `<details>` đóng mặc định; không biên tập lại lời giảng hoặc tự bịa mốc thời gian.
- Mọi bệnh án mẫu sinh viên phải được khử định danh hoàn toàn (không giữ họ tên, số hồ sơ, số điện thoại, địa chỉ định danh bệnh nhân).

## 4. Minh bạch cảnh báo & Hình ảnh
- Giữ nguyên mọi khối `> [!NEEDS_REVIEW]` khi có điểm mâu thuẫn giữa các nguồn, lỗi bảng OCR hoặc thiếu bằng chứng.
- Giữ nguyên mọi khối `> [!IMAGE_PENDING]` với `Asset ID` (`IMG-xxx`) và thông tin vị trí nguồn để người học tự chèn ảnh gốc.
- Không tự nâng `audit_status` (giữ trung thực `AUDITED_WITH_WARNINGS` hoặc `DRAFT_PENDING_AUDIT`).
