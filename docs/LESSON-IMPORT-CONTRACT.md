# Med Atlas Hub — Lesson Import Contract (A03-G.1)

Tài liệu kỹ thuật định nghĩa hợp đồng dữ liệu và API của **Import Engine** dùng chung giữa nhập thủ công (A03-G.1) và các quy trình tự động tương lai (A03-G.2 đến A03-G.6).

---

## 1. Cấu trúc Lesson Bundle chuẩn hóa

```json
{
  "request_id": null,
  "import_method": "FILE_PICKER",
  "subject_id": "lao",
  "lesson_id": "lao-mang-nao",
  "title": "Lao màng não",
  "schema_version": "1.0",
  "workflow_version": null,
  "generation_mode": "NEW_LESSON",
  "parent_revision": null,
  "notebook_id": null,
  "source_fingerprint": null,
  "generated_at": null,
  "markdown": "...",
  "sources": {},
  "audit_status": "AUDITED_WITH_WARNINGS"
}
```

### Trường bắt buộc & tùy chọn
* **Bắt buộc khi commit:** `subject_id`, `lesson_id`, `title`, và ít nhất `markdown` (bài mới / cập nhật bài) hoặc `sources` (cập nhật bản đồ nguồn cho bài đã có).
* **Tùy chọn (tương thích ngược bài cũ):** `request_id`, `workflow_version`, `generation_mode`, `parent_revision`, `notebook_id`, `source_fingerprint`, `generated_at`, `audit_status`, `sources`.
* **`import_method` hỗ trợ:** `FILE_PICKER`, `DRAG_AND_DROP`, `PASTE_MARKDOWN`, `BULK_IMPORT`, cùng interface sẵn sàng cho `LOCAL_BRIDGE`, `GEMINI_WORKFLOW`, `REMOTE_SYNC`.
* **`generation_mode` chuẩn bị sẵn:** `NEW_LESSON`, `FULL_REGENERATION`, `TRANSCRIPT_UPDATE`, `SLIDE_UPDATE`, `TEXTBOOK_UPDATE`, `CLINICAL_CASE_UPDATE`, `QUESTION_BANK_UPDATE`, `SOURCE_AUDIT`, `INCREMENTAL_UPDATE`.
* **`sync_status` mặc định trong G.1:** `LOCAL_ONLY` (chuẩn bị sẵn `PENDING_SYNC`, `SYNCING`, `SYNCED`, `CONFLICT`, `SYNC_ERROR` cho G.5).

---

## 2. Quy tắc ghép file (Smart File Pairing)

Thứ tự ưu tiên xác định cặp `.md` + `.sources.json`:
1. Khớp đồng thời `subject_id` + `lesson_id` từ YAML frontmatter và JSON.
2. Khớp `request_id` và metadata nhất quán.
3. Khớp metadata liên kết trực tiếp (`lesson_id` hợp lệ không xung đột `subject_id`).
4. Khớp tên file gốc đã chuẩn hóa (NFC/NFD, bỏ dấu tiếng Việt, chuẩn hóa dấu gạch/khoảng trắng, loại hậu tố tải xuống `(1)`, `(2)`).
5. Nếu có nhiều ứng viên → đánh dấu `PAIR_AMBIGUOUS` để người dùng xác nhận thủ công.

*Nguyên tắc:* Metadata xung đột (`METADATA_CONFLICT`) không bao giờ bị ghi đè bởi tên file giống nhau. File `.pdf` bị từ chối ở tầng intake và hướng dẫn dùng công cụ **Xử lý tài liệu scan**.

---

## 3. Quy tắc định danh & Lưu trữ cục bộ (IndexedDB v2)

* Khóa bài học ổn định: `subject_id::lesson_id` (không dùng tiêu đề làm khóa).
* Tái sử dụng database hiện có **`MedAtlasQuestionBankDB`** nâng cấp an toàn `v1 → v2` (bảo toàn 3 store A03-F: `lesson_question_index`, `personal_learning_state`, `personal_questions`) và bổ sung 5 store mới:
  * `local_lessons` (bản bài học đang hoạt động)
  * `lesson_revisions` (lịch sử phiên bản phục vụ rollback)
  * `local_subjects` (môn học do người dùng tạo)
  * `import_history` (nhật ký nhập gọn, tối đa 200 mục, không lưu toàn văn Markdown/token)
  * `orphaned_personal_data` (ảnh hoặc anchor đọc bị mất sau cập nhật chờ liên kết lại)
* Thứ tự hợp nhất thư viện (`mergeCatalog`): `STATIC CATALOG` + `LOCAL SUBJECTS` + `LOCAL LESSONS` + `PERSONAL DRAFTS` (không bao giờ ghi đè chỉnh sửa cá nhân âm thầm).

---

## 4. API Import Engine (`window.MedAtlasLessonImport`)

| Hàm | Vai trò |
|---|---|
| `pairLessonFiles(files, context)` | Ghép cặp `.md` và `.sources.json`, phân loại lỗi file (PDF, rỗng, JSON hỏng) |
| `extractLessonMetadata(markdown, sources, filename, context)` | Đọc YAML frontmatter + JSON metadata, không bịa giá trị thiếu |
| `validateLessonBundle(bundle, context)` | Kiểm tra Markdown, JSON, cross-file; trả `BLOCKING_ERROR`, `WARNING`, `INFO` |
| `detectDuplicate(bundle, registry, context)` | So sánh SHA-256 nguyên bản, `request_id`, `parent_revision`, phát hiện trùng / xung đột chỉnh sửa cá nhân |
| `compareRevisions(oldRec, newBundle)` | So sánh đề mục, từ, câu hỏi, đáp án, nguồn, transcript, hình ảnh, cảnh báo |
| `buildImportPreview(preparedItem)` | Tạo dữ liệu tổng quan & preview cô lập bằng `MedAtlasRenderer` |
| `prepareImport(input, context)` | Điểm vào duy nhất cho cả UI lẫn `LOCAL_BRIDGE` / `GEMINI_WORKFLOW` (**không bao giờ tự commit**) |
| `resolveImportConflict(preparedItem, resolution)` | Gắn lựa chọn xử lý xung đột của người dùng (`KEEP_EXISTING`, `UPDATE_PRESERVE_IMAGES`, `UPDATE_REPLACE_BASE`, `IMPORT_AS_NEW`) |
| `commitImport(preparedItem, options)` | Transaction nguyên tử trong IndexedDB + kiểm tra `expectedRevision` + đọc lại xác nhận + cập nhật gia tăng Catalog, Search, Question Bank |
| `rollbackImport(subjectId, lessonId, targetRevision)` | Khôi phục phiên bản trước từ `lesson_revisions` + làm mới index |
| `refreshLessonIndexes(record)` | Cập nhật gia tăng chỉ bài/môn bị ảnh hưởng (không parse lại toàn thư viện) |

---

## 5. Cách các phase G.2–G.6 tái sử dụng

* **A03-G.2 (Lesson Composer):** Tạo yêu cầu kèm `request_id`, `subject_id`, `lesson_id`, `generation_mode`, `parent_revision`.
* **A03-G.3 (Gemini Workflow):** Xuất cặp `.md` + `.sources.json` giữ nguyên các trường metadata trên.
* **A03-G.4 (Local Bridge):** Truyền thẳng `{ import_method: 'LOCAL_BRIDGE', request_id, markdown, sources }` vào `MedAtlasLessonImport.prepareImport()` để đi qua cùng pipeline validation + preview + xác nhận người dùng.
* **A03-G.5 (GitHub Sync):** Đọc `content_hash`, `sources_hash`, `revision`, `sync_status` từ `local_lessons` và cập nhật `sync_status` khi có xác nhận từ remote.
* **A03-G.6 (Incremental Update):** Gửi `generation_mode` cụ thể (`TRANSCRIPT_UPDATE`, `SLIDE_UPDATE`…) cùng `parent_revision` để đối chiếu xung đột ba chiều trước khi commit.
