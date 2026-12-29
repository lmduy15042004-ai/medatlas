---
schema_version: "1.0"
subject_id: "lao"
lesson_id: "vi-khuan-lao-va-cac-phuong-phap-chan-doan-lao"
title: "VI KHUẨN LAO VÀ CÁC PHƯƠNG PHÁP CHẨN ĐOÁN LAO"
request_id: "req_20261228_dk7m_mprzq"
workflow_version: "a02-v2.0"
generation_mode: "NEW_LESSON"
update_scopes: []
template_id: "lao-benh-phoi"
depth: "D"
source_mode: "NOTEBOOKLM_STRICT"
notebook_id: "8f19956b-927a-48e0-83bd-c236d21ee31a"
parent_revision: null
content_hash: null
sources_hash: null
audit_status: "AUDITED_WITH_WARNINGS"
generated_at: "2026-12-28T15:00:00+07:00"
---

# VI KHUẨN LAO VÀ CÁC PHƯƠNG PHÁP CHẨN ĐOÁN LAO

> **Phạm vi học liệu (`NOTEBOOKLM_STRICT`):** Tổng hợp từ Giáo trình *Bệnh học Lao* PNT 2024 (`S01`), Slide *Xét nghiệm vi chẩn đoán lao* — TS.BS Đặng Thị Minh Hà (`S02`), Slide *Chẩn đoán Lao phổi - 2026* (`S03`), Hướng dẫn Bộ Y tế QĐ 162/QĐ-BYT 2024 (`S04`), Transcript ghi âm bài giảng P1 (`S05`), Bệnh án mẫu sinh viên Lao phổi AFB (+) đã khử định danh (`S06`), và hệ thống ghi chú/câu hỏi vấn đáp lâm sàng (`S07`, `S08`, `S09`). Không bổ sung kiến thức ngoài nguồn; các điểm sai khác giữa các bản OCR/slide và lưu ý phân loại được giữ nguyên trong `[!NEEDS_REVIEW]`.

---

## 1. Mục tiêu học tập

### 1.1. Mục tiêu chính thức từ Giáo trình & Slide bài giảng
Theo Giáo trình *Bệnh học Lao* (TS.BS Đặng Thị Minh Hà) [Nguồn S01 · PDF p.031 / Trang in 21] và Slide *Chẩn đoán Lao phổi - 2026* [Nguồn S03 · Slide 6–8, 39–40]:

1. **Trình bày được phân loại Mycobacteria, dịch tễ nền và 6 đặc điểm sinh học cốt lõi của vi khuẩn lao** (*Mycobacterium tuberculosis* — hiếu khí tuyệt đối, nhân đôi chậm, vách giàu acid mycolic, nội bào, tồn tại dai dẳng, đột biến kháng thuốc) → Liên kết: §2.
2. **Liệt kê và phân tích được các xét nghiệm vi sinh chẩn đoán bệnh lao, lao kháng thuốc và lao tiềm ẩn** (nhuộm soi AFB ZN/huỳnh quang LED, nuôi cấy đặc/lỏng + MPT64, TB-LAMP, LF-LAM nước tiểu, Truenat, Xpert MTB/RIF & Ultra, Xpert MTB/XDR, LPA hàng 1/hàng 2, KSĐ kiểu hình, TST, IGRA, TBST) → Liên kết: §3, §4, §5, §6.
3. **Nêu được ưu điểm, hạn chế và quy định đọc kết quả của xét nghiệm soi trực tiếp tìm AFB**; giải thích lý do bỏ cách phân loại đơn thuần "AFB (+)/AFB (−)" theo QĐ 162/QĐ-BYT 2024 → Liên kết: §3.1, §7.
4. **Phân biệt rõ xét nghiệm dùng để chẩn đoán vs xét nghiệm dùng để theo dõi đáp ứng điều trị**, cũng như **kháng thuốc kiểu gen vs kháng thuốc kiểu hình** → Liên kết: §4, §5.
5. **Vận dụng được lưu đồ chẩn đoán lao phổi có/không có bằng chứng vi khuẩn học, định nghĩa lao kháng thuốc và chỉ định xét nghiệm theo nhóm nguy cơ** → Liên kết: §7.

> [!LECTURER]
> **Bối cảnh bài giảng & mô hình "tảng băng trôi" trong chẩn đoán lao** [Nguồn S05 · P1-T01]
> - Buổi giảng sử dụng bài gốc của TS.BS Đặng Thị Minh Hà, bổ sung các slide nối mạch giúp kết nối lịch sử xét nghiệm (từ nhuộm Ziehl-Neelsen năm 1880s đến kỷ nguyên sinh học phân tử từ 2010: GeneXpert, Truenat, Ultra) với thực hành tại BV Phạm Ngọc Thạch.
> - **Mô hình tảng băng trôi:** Ca có triệu chứng điển hình chỉ là phần nổi (dễ chẩn đoán); nhóm khó hơn là lao không triệu chứng/không điển hình cần X-quang và cấy, hoặc tổn thương lao nhưng xét nghiệm thường quy âm tính cần phương pháp tăng độ nhạy.
>
> <details>
> <summary>Xem nguyên văn lời giảng — <strong>GHI ÂM LAO P1 · P1-T01</strong></summary>
>
> <a id="med-tr-P1-T01"></a>
> "Và đây là lịch sử của các xét nghiệm chẩn đoán lao. Thì phải bắt đầu từ 19 1880 Robert Koch là người phát hiện ra trực khuẩn lao bằng phương pháp nhuộm Ziehl-Neelsen... Ngoài ra thì là xét nghiệm lao tiềm ẩn là bắt đầu phát hiện vào năm 2000. Và cái dấu mốc quan trọng thứ hai từ cái dấu mốc đầu tiên là phát hiện vi khuẩn lao trong phương pháp nhuộm Ziehl-Neelsen đó là phương pháp GeneXpert... Và từ năm 2010 là những cái phương pháp tiếp theo được xuất hiện như là Truenat, MTB Plus hoặc là phát hiện kháng Rifampicin vân vân... Và đây là cái ngọn tháp hay còn gọi là tảng băng trôi. Có nghĩa là để chẩn đoán lao mà bệnh nhân có triệu chứng thì rất là dễ, nó là bùng đỉnh... Ngoài ra có một số bệnh nhân có bị lao nhưng mà triệu chứng không điển hình, không rõ. Thì lúc này mình sẽ dựa vào những phương pháp như là cấy, X-quang để chẩn đoán lao mà không có triệu chứng." [Nguồn S05 · P1-T01]
>
> </details>

---

## 2. Đại cương, Phân loại Mycobacteria & Đặc điểm Sinh học Vi khuẩn lao

> [!LS]
> **Câu hỏi kích hoạt tư duy (Đọc trước khi học mục này)**
> - **Q01.** Phức hợp vi khuẩn lao điển hình (*M. tuberculosis complex*) gồm những loài nào và khác gì với vi khuẩn không lao (*NTM / MOTT*) theo phân loại Runyon? [Nguồn S03 · Slide 6–7]
> - **Q02.** Những đặc điểm sinh học nào của *M. tuberculosis* giải thích vì sao phải nhuộm Ziehl-Neelsen/Auramin, vì sao nuôi cấy mất 2–4 tuần, vì sao tổn thương ưu thế đỉnh phổi và vì sao phải phối hợp nhiều thuốc điều trị kéo dài? [Nguồn S01 · PDF p.011–p.012, p.032, p.035; S03 · Slide 8]

### 2.1. Bối cảnh dịch tễ & Lịch sử phát triển xét nghiệm lao
- **Gánh nặng dịch tễ (WHO Global TB Report 2025 & BYT 2024):** Năm 2024 ước tính **10,7 triệu** người mắc lao và **~1,23 triệu** ca tử vong toàn cầu; lao phổi chiếm **80%–85%** và là nguồn lây chính; người nhiễm HIV (+) có nguy cơ mắc lao cao gấp **~16 lần** người HIV (−) [Nguồn S03 · Slide 2–3]. Tại Việt Nam, tỷ lệ mắc lao vẫn **> 180 ca/100.000 dân** và thuộc nhóm gánh nặng lao đa kháng/kháng Rifampicin cao [Nguồn S03 · Slide 4–5].
- **Tỷ lệ lây truyền theo AFB:** Khoảng **35%** người tiếp xúc gần và **10%** người tiếp xúc thông thường với BN lao phổi AFB (+) sẽ bị nhiễm lao; tỷ lệ lây nhiễm tương đối giữa lao AFB (−) so với AFB (+) là **0,24** [Nguồn S01 · PDF p.033 / Trang in 23].
- **Mốc lịch sử xét nghiệm lao** [Nguồn S01 · PDF p.011; S02]:
  - **1880s (24/03/1882):** Robert Koch phát hiện *M. tuberculosis* bằng phương pháp nhuộm **Ziehl-Neelsen**.
  - **1900s:** Phản ứng nội bì **Mantoux (TST)** với tuberculin.
  - **1920s–1950s:** Các môi trường nuôi cấy đặc/lỏng lần lượt ra đời (**Petragnani** 1920s → **Lowenstein-Jensen** 1930s → **Dubos/Ogawa** 1940s → **Middlebrook 7H9** 1950s).
  - **1990s–2000s:** Kỹ thuật khuếch đại acid nucleic (NAAT/PCR); xét nghiệm miễn dịch lao tiềm ẩn (**ELISPOT, QuantiFERON**).
  - **Từ 2010:** Kỷ nguyên chẩn đoán nhanh sinh học phân tử & *point-of-care*: **GeneXpert**, **iLED**, **TB-LAMP**, **LF-LAM**, **Xpert Ultra**, **Truenat** (MTB / Plus / MTB-RIF Dx) [Nguồn S02].

### 2.2. Phân loại Mycobacteria
Theo Slide *Chẩn đoán Lao phổi - 2026* [Nguồn S03 · Slide 6–7]:
- **Vi khuẩn lao điển hình (*Mycobacterium tuberculosis complex — MTBC*):**
  - *M. tuberculosis* (gây bệnh ở người — tác nhân phổ biến nhất).
  - *M. bovis* (bò — lây qua sữa bò chưa tiệt trùng), *M. africanum* (Châu Phi), *M. ulcerans (Buruli ulcer)* *(ghi nhận theo slide gốc `S03` — xem `REV-01`)*.
- **Vi khuẩn Mycobacteria không lao (*NTM / MOTT*, phân loại Runyon cuối thập niên 1950):**
  1. **Nhóm sinh sắc tố ngoài ánh sáng (*Photochromogens*):** *M. kansasii, M. marinum, M. simiae, M. genavense, M. asiaticum…*
  2. **Nhóm sinh sắc tố trong bóng tối (*Scotochromogens*):** *M. scrofulaceum, M. szulgai, M. xenopi, M. celatum, M. gordonae, M. flavescens…*
  3. **Nhóm không sinh sắc tố (*Nonphotochromogens*):** *M. avium-intracellulare complex (MAC), M. paratuberculosis, M. terrae, M. shimoidei…*
  4. **Nhóm sinh trưởng nhanh (*Rapid growers*):** *M. fortuitum, M. chelonae, M. abscessus, M. thermoresistible…*

> [!NEEDS_REVIEW] REV-01
> **Mức độ:** Thấp · **Nguồn:** `Chẩn đoán Lao phổi - 2026.pptx` (`S03` Slide 6).
> **Nội dung cần đối chiếu:** Slide 6 liệt kê *M. ulcerans (Buruli ulcer)* dưới tiêu đề *Mycobacterium tuberculosis complex*; trong phân loại vi sinh chuẩn, *M. ulcerans* là NTM chứ không thuộc phức hợp *M. tuberculosis*. Giữ nguyên cảnh báo để sinh viên đối chiếu lại giáo trình vi sinh khi ôn thi.

### 2.3. 6 đặc điểm sinh học cốt lõi của vi khuẩn lao & Hệ quả lâm sàng
Tổng hợp từ Giáo trình [Nguồn S01 · PDF p.011–p.012, p.032, p.035] và Slide [Nguồn S03 · Slide 8]:

| Đặc điểm sinh học | Bản chất vi sinh | Hệ quả chẩn đoán & điều trị lâm sàng |
|---|---|---|
| **Hiếu khí tuyệt đối** | Cần phân áp oxy cao để phát triển mạnh | Lao phổi chiếm 80%–85%; tổn thương điển hình ưu thế **đỉnh phổi** và thành hang lao |
| **Vách dày giàu acid mycolic & lipid, kỵ nước, kháng cồn – acid** | Khó bắt màu nhuộm thường; không bị tẩy màu bởi cồn–acid | Phải nhuộm **Ziehl-Neelsen** (đèn sáng) hoặc **Auramin** (huỳnh quang LED); cản trở nhiều kháng sinh thấm vào tế bào |
| **Thời gian nhân đôi rất chậm** | **16–20 giờ** (PDF p.012) đến **18–24 giờ** (PDF p.035) | Nuôi cấy trả kết quả chậm (**LJ: 3–4 tuần**; **MGIT: 10–14 ngày**) |
| **Tồn tại trạng thái không hoạt động / dai dẳng** | Tự cô lập trong mô hạt/mô hóa vôi thiếu oxy nhiều năm rồi tái hoạt động; có thể tồn tại dai dẳng dù điều trị thuốc nhạy | Cần điều trị kéo dài đủ giai đoạn (tấn công + duy trì) để diệt quần thể ngủ/chuyển hóa chậm, phòng tái phát |
| **Vi sinh vật nội bào** | Sống và nhân lên bên trong đại thực bào (thực bào đơn nhân) | Cần chọn thuốc diệt được cả nội bào lẫn ngoại bào (đặc biệt **Rifampicin**, **Pyrazinamide** ở pH acid nội bào) |
| **Tỷ lệ đột biến kháng thuốc cao** | Dễ chọn lọc đột biến kháng trên các gen đích (*rpoB, katG, inhA, gyrA/B…*) | Tuyệt đối không đơn trị liệu (thử nghiệm Streptomycin đơn độc 1947 kháng tới 35/41 ca) → bắt buộc phối hợp đa thuốc |

> [!ANSWER]
> **Q01.** Phức hợp lao điển hình gồm *M. tuberculosis, M. bovis, M. africanum* (slide gốc `S03` có ghi kèm *M. ulcerans* — xem `REV-01`), còn NTM/MOTT theo Runyon gồm 4 nhóm: sinh sắc tố ngoài ánh sáng (*M. kansasii…*), sinh sắc tố trong bóng tối (*M. xenopi…*), không sinh sắc tố (*MAC…*) và sinh trưởng nhanh (*M. abscessus, M. fortuitum…*) [Nguồn S03 · Slide 6–7].
>
> **Q02.** Hiếu khí tuyệt đối → ưu thế đỉnh phổi/hang; vách giàu acid mycolic/lipid (kháng cồn–acid) → nhuộm Ziehl-Neelsen/Auramin; nhân đôi chậm (16–24 giờ) → nuôi cấy mất 2–4 tuần; nội bào + tồn tại dai dẳng + đột biến kháng thuốc cao → phải phối hợp đa thuốc kéo dài [Nguồn S01 · PDF p.011–p.012, p.032, p.035; S03 · Slide 8].

---

## 3. Các Xét nghiệm Vi sinh Cổ điển & Test nhanh Kháng nguyên

> [!LS]
> **Câu hỏi kích hoạt tư duy (Đọc trước khi học mục này)**
> - **Q03.** Soi trực tiếp tìm AFB có ngưỡng phát hiện, độ nhạy/đặc hiệu bao nhiêu và 5 hạn chế cốt lõi nào? Nếu **AFB đờm (+) nhưng Xpert MTB/RIF (−)** thì cần nghĩ tới nguyên nhân gì? [Nguồn S01 · PDF p.032, p.035; S02; S05 · P1-T02]
> - **Q04.** Vì sao nuôi cấy vẫn là **tiêu chuẩn vàng** trong chẩn đoán lao và lao kháng thuốc? So sánh **cấy đặc (LJ)** vs **cấy lỏng (MGIT 960)** về ngưỡng phát hiện, thời gian, độ nhạy và ngoại nhiễm? [Nguồn S01 · PDF p.035–p.037, p.190; S02; S05 · P1-T03]
> - **Q05.** Test nhanh **LF-LAM nước tiểu** phát hiện thành phần nào và Bộ Y tế 2024 chỉ định cho những nhóm người bệnh HIV nào? [Nguồn S01 · PDF p.039, p.041, p.210; S04 · Phụ lục 2a; S05 · P1-T06]

### 3.1. Nhuộm soi trực tiếp tìm AFB (*Acid-Fast Bacilli*)
Theo Giáo trình [Nguồn S01 · PDF p.032–p.035], Slide [Nguồn S02; S03 · Slide 35], QĐ 162/QĐ-BYT 2024 [Nguồn S04 · Mục 2.1, 3.2.2] và lời giảng [Nguồn S05 · P1-T02]:
- **Ngưỡng phát hiện & Độ chính xác:** **~5.000–10.000 vi khuẩn/mL đờm** *(PDF p.051 và slide `S02` ghi 5.000–10.000 / 10.000 vi khuẩn/mL; bản OCR PDF p.032 bị lỗi ghi "5000 — 19.000" — xem `REV-02`)*; độ nhạy **50%–60%**, độ đặc hiệu **98%–99%**.
- **Quy định lấy mẫu đờm (BYT 2024):**
  - **Ngoại trú:** **02 mẫu** đờm tại chỗ cách nhau **ít nhất 02 giờ** trong ngày (tốt nhất nếu có điều kiện là 2 mẫu sáng sớm).
  - **Nội trú:** **02 mẫu** đờm **sáng sớm vào 02 ngày liên tiếp** [Nguồn S04 · Mục 3.2.2].
- **2 kỹ thuật nhuộm & Bảng đọc kết quả bán định lượng:**
  - **Nhuộm Ziehl-Neelsen (ZN):** Kính hiển vi đèn sáng (vật kính dầu 100×, phóng đại 1.000×) → trực khuẩn hình que mảnh hơi cong bắt màu **đỏ trên nền xanh** [Nguồn S01 · PDF p.034].
  - **Nhuộm Auramin (Huỳnh quang LED / iLED):** Vật kính 20× (phóng đại 200×; xác nhận hình thái ở 40× rồi quay về 20×) → trực khuẩn **vàng sáng/xanh phản quang trên nền đen** [Nguồn S01 · PDF p.034–p.035; S05 · P1-T02].

| Phân loại kết quả | Nhuộm Ziehl-Neelsen (`S01` Bảng 2.1, kính 100×) | Nhuộm huỳnh quang Auramin (`S03` Slide 35, vật kính 20×) |
|---|---|---|
| **Âm tính** | 0 AFB / 100 vi trường | 0 AFB / 1 dòng |
| **Dương tính (ghi số lượng cụ thể)** | 1–9 AFB / 100 vi trường | 1–29 AFB / 1 dòng *(bảng OCR `S01` p.034 ghi "30 vi trường" — xem `REV-02`)* |
| **Dương tính 1+** | 10–99 AFB / 100 vi trường *(ghi chú: dòng 1+ bị mất OCR trong `S01` p.034 — xem `REV-02`)* | **30–299 AFB / 1 dòng** |
| **Dương tính 2+** | 1–10 AFB / 1 vi trường *(soi ≥ 50 vi trường)* | **10–100 AFB / 1 vi trường** *(soi ≥ 10 vi trường)* |
| **Dương tính 3+** | > 10 AFB / 1 vi trường *(soi ≥ 20 vi trường)* | **> 100 AFB / 1 vi trường** *(soi ≥ 4 vi trường)* |

- **Ưu điểm:** Đơn giản, nhanh, rẻ tiền; thực hiện được ở mọi cấp phòng xét nghiệm (kể cả ATSH cấp 1); **vừa có giá trị chẩn đoán vừa theo dõi đáp ứng điều trị** [Nguồn S01 · PDF p.035; S02].
- **5 hạn chế cốt lõi:** (1) Độ nhạy thấp (~50–60%), càng thấp hơn ở **trẻ em, lao ngoài phổi, đồng nhiễm HIV**; (2) **Không phân biệt được MTB với NTM**; (3) **Không biết nhạy hay kháng thuốc**; (4) **Không phân biệt vi khuẩn sống hay chết**; (5) Khó kiểm chuẩn chất lượng (*quality assurance*) và kém hiệu quả trên bệnh phẩm ngoài đờm [Nguồn S01 · PDF p.035; S05 · P1-T02].

> [!NEEDS_REVIEW] REV-02
> **Mức độ:** Trung bình · **Nguồn:** `Bệnh Học Lao` (`S01` PDF p.032, p.034, p.051) vs `XÉT NGHIỆM VI CHẨN ĐOÁN LAO.pptx` (`S02`) & `Chẩn đoán Lao phổi - 2026.pptx` (`S03` Slide 35).
> **Các ô cần đối chiếu trực tiếp PDF gốc:**
> 1. **Ngưỡng AFB PDF p.032:** Bản OCR ghi `"5000 — 19.000 vi khuẩn/ml"`, trong khi sơ đồ LOD PDF p.051 ghi `5.000–10.000 CFU/mL` và slide `S02` ghi `10.000 vi khuẩn/mL`.
> 2. **Bảng 2.1 (ZN) PDF p.034:** Dòng `1+` bị mất chữ khi OCR; cột `2+` và `3+` đọc lệch dòng — không tự điền giá trị thiếu chưa xác minh trong bản in gốc.
> 3. **Bảng 2.2 (Auramin) PDF p.034 vs Slide 35 (`S03`):** `S01` OCR ghi `"30 vi trường"`, `"1-100 AFB/1 VT"` (thiếu dấu `>`), trong khi `S03` Slide 35 ghi rõ `1–29/1 dòng`, `30–299/1 dòng (1+)`, `10–100/1 VT (2+)`, `>100/1 VT (3+)`.

> [!LECTURER]
> **Soi AFB thực tế tại BV Phạm Ngọc Thạch** [Nguồn S05 · P1-T02]
> - Mọi bệnh nhân nghi lao nhập viện BV Phạm Ngọc Thạch đều được làm thường quy **AFB đờm 2 mẫu** (cách nhau ≥ 2 giờ) vì chi phí chỉ vài chục ngàn, nhanh, và theo dõi điều trị tốt — nhưng luôn nhớ 50% ca có thể bỏ sót và không phân biệt được NTM!
>
> <details>
> <summary>Xem nguyên văn lời giảng — <strong>GHI ÂM LAO P1 · P1-T02</strong></summary>
>
> <a id="med-tr-P1-T02"></a>
> "Tất cả các trường hợp bệnh nhân nghi lao, tất cả các trường hợp bệnh nhân nhập viện bệnh viện Phạm Ngọc Thạch thì xét nghiệm thường quy đó là xét nghiệm đàm AFB hai mẫu. Thì với cái ngưỡng phát hiện của cái xét nghiệm này nó là 10.000 vi khuẩn trên 1 ml đàm thì xét nghiệm này sẽ bắt được. Và độ nhạy của xét nghiệm này nó tầm khoảng 50 tới 60% và đặc hiệu khá là cao, 98% tới 99%... Tuy nhiên nó có khuyết điểm đó là độ nhạy nó khá thấp... Và đặc biệt với một số đối tượng như con nít nè, lao ngoài phổi nè, lao nhiễm HIV nè thường là độ nhạy nó sẽ thấp hơn... Và nó sẽ không phân biệt được lao hay là con không lao NTM... Và dĩ nhiên nó không phân biệt cái con này nó nhạy hay là không nhạy thuốc. Và cái con này mình cũng không biết là nó đang sống hay đang chết tại vì cái xét nghiệm này nó phải đốt cháy con vi khuẩn đó." [Nguồn S05 · P1-T02]
>
> </details>

### 3.2. Nuôi cấy tìm vi khuẩn lao & Định danh MPT64 (Tiêu chuẩn vàng)
Theo Giáo trình [Nguồn S01 · PDF p.035–p.037, p.051, p.190], Slide [Nguồn S02] và lời giảng [Nguồn S05 · P1-T03]:
- **Vai trò tiêu chuẩn vàng:** Ngưỡng phát hiện rất thấp (**10–100 CFU/mL** ở cấy lỏng; **> 100 CFU/mL** ở cấy đặc [Nguồn S01 · PDF p.051, p.190; S02]); **phân biệt vi khuẩn sống hay xác vi khuẩn**; cung cấp chủng thuần để **định danh MTB complex vs NTM bằng test sắc ký miễn dịch kháng nguyên MPT64**, làm **kháng sinh đồ kiểu hình** (chuẩn vàng chẩn đoán lao kháng thuốc), làm SHPT trên chủng cấy và **theo dõi đáp ứng điều trị** [Nguồn S01 · PDF p.036; S02].

| Tiêu chí | Cấy môi trường đặc (Lowenstein-Jensen / Ogawa) | Cấy môi trường lỏng (BACTEC MGIT 960) |
|---|---|---|
| **Môi trường & Nguyên lý** | Môi trường trứng gà + glycerol + asparagine; quan sát khuẩn lạc bằng mắt thường | Môi trường lỏng + huyết thanh/albumin bò; hệ thống tự động giám sát phát quang |
| **Ngưỡng phát hiện (LOD)** | Khoảng **100–1.000 CFU/mL** *(PDF p.051)* / > 100 vi khuẩn/mL | **10–100 CFU/mL** *(cao nhất trong các xét nghiệm)* |
| **Thời gian có kết quả dương** | Chậm: **3–4 tuần** (tới 1 tháng) | Nhanh hơn: **10–14 ngày** (thực tế 2–3 tuần) |
| **Độ nhạy so với soi AFB** | Cao hơn soi trực tiếp **30%–50%** | Cao hơn cấy đặc khoảng **10%** *(WHO khuyến cáo từ 2007)* |
| **Tỷ lệ ngoại nhiễm** | Thấp (**2%–3%**) | Cao hơn cấy đặc |
| **Chi phí & An toàn sinh học** | Thấp hơn cấy lỏng; cần phòng ATSH, KTV chuyên sâu, điện liên tục | Chi phí cao hơn; ưu tiên theo BYT 2024 |

> [!LECTURER]
> **Chiến lược song hành AFB + Cấy MGIT ("backup") tại BV Phạm Ngọc Thạch** [Nguồn S05 · P1-T03]
> - Dù trả kết quả chậm (2–3 tuần) nên ít khi chờ cấy rồi mới điều trị, thực tế luôn chạy song song để "backup" những ca xét nghiệm nhanh âm tính, định danh protein **MPT64** phân biệt NTM và làm kháng sinh đồ hàng 1/hàng 2.
>
> <details>
> <summary>Xem nguyên văn lời giảng — <strong>GHI ÂM LAO P1 · P1-T03</strong></summary>
>
> <a id="med-tr-P1-T03"></a>
> "Và hiện tại trên thực tế bệnh viện Phạm Ngọc Thạch sử dụng phương pháp cấy là phương pháp cấy lỏng thì từ 2 tới 3 tuần thì kết quả sẽ trả về là có mọc lên vi khuẩn lao hay không hay là âm tính. Và khi mà mình cấy xong thì cái mẫu cấy đó có giá trị lắm. Mình có thể làm định danh coi con này là lao hay là không lao. Mình có thể làm kháng sinh đồ coi nó kháng thuốc hàng một hay hàng hai. Mình có thể làm xét nghiệm sinh học phân tử trên chính cái mẫu cấy đó luôn... Do vậy mẫu cấy nếu mọc lên thì nó có khá nhiều là giá trị. Tuy nhiên nó khá là chậm... Sau khi cấy xong thì mình sẽ định danh lao. Có nghĩa là mình sẽ phát hiện cái protein MPT64 do vi khuẩn lao tiết ra trong môi trường cấy lỏng." [Nguồn S05 · P1-T03]
>
> </details>

### 3.3. Test nhanh kháng nguyên nước tiểu LF-LAM (*Lateral Flow Lipoarabinomannan*)
Theo Giáo trình [Nguồn S01 · PDF p.039, p.041, p.210], Slide [Nguồn S02], QĐ 162/QĐ-BYT 2024 [Nguồn S04 · Phụ lục 2a] và lời giảng [Nguồn S05 · P1-T06]:
- **Nguyên lý:** Xét nghiệm *point-of-care* dạng que thử phát hiện kháng nguyên **lipoarabinomannan (LAM)** (thành phần vách Mycobacteria) bài tiết trong nước tiểu — dễ thu thập, giảm nguy cơ phơi nhiễm giọt bắn hơn lấy đờm.
- **2 bộ kit thương mại:** *Alere Determine TB LAM Ag* và *Fujifilm SILVAMP TB LAM (FujiLAM)*. *FujiLAM* đạt độ nhạy **70%**, đặc hiệu **93%** ở người lớn (trẻ em: nhạy **51%**, đặc hiệu **87%**) [Nguồn S01 · PDF p.039].
- **Chỉ định của BYT 2024 trên người nhiễm HIV (≥ 1 tiêu chí):** (1) Có dấu hiệu/triệu chứng nghi lao; (2) Bệnh nặng (NT > 30 l/p, T° > 39°C, mạch > 120 l/p, không tự đi lại được); (3) **CD4 < 200 tế bào/mm³** (nội trú) hoặc **CD4 < 100 tế bào/mm³** / giai đoạn lâm sàng 3–4 (ngoại trú) [Nguồn S01 · PDF p.210; S04 · Phụ lục 2a].
- **Không khuyến cáo chỉ định** khi: không có triệu chứng nghi lao và (không có kết quả CD4, hoặc CD4 > 200, hoặc CD4 100–200 [khuyến cáo có điều kiện]) [Nguồn S01 · PDF p.041].

> [!IMAGE_PENDING] IMG-001
> **Tên hình cần chèn:** Hình 2.1 (soi AFB ZN & huỳnh quang), Hình 2.2 (khuẩn lạc trên môi trường đặc LJ & ống cấy lỏng MGIT) và thang bậc ngưỡng phát hiện (LOD) `Log CFU/mL` so sánh AFB / TB-LAMP / LPA / Xpert / Cấy đặc / Cấy lỏng.
> **Nguồn gốc:** `BỆNH HỌC LAO PNT 2024.pdf` (PDF p.033, p.036, p.051) và `XÉT NGHIỆM VI CHẨN ĐOÁN LAO.pptx`.
> **Mục đích minh họa:** Trực quan hóa hình thái AFB, khuẩn lạc lao và trực giác so sánh độ nhạy qua ngưỡng phát hiện.

---

## 4. Các Kỹ thuật Sinh học Phân tử Chẩn đoán nhanh & Kháng sinh đồ

> [!LS]
> **Câu hỏi kích hoạt tư duy (Đọc trước khi học mục này)**
> - **Q06.** So sánh **Xpert MTB/RIF**, **Xpert MTB/RIF Ultra**, **Truenat**, **TB-LAMP**, **LPA hàng 1** và **LPA hàng 2** về gen đích, thuốc kháng phát hiện được, ngưỡng phát hiện, độ nhạy/đặc hiệu và yêu cầu an toàn sinh học? [Nguồn S01 · PDF p.037–p.051; S02; S05 · P1-T04, P1-T05]
> - **Q07.** Kết quả **Xpert Ultra MTB (+) mức "Vết" (Trace)** và kết quả **"RIF không xác định"** có ý nghĩa lâm sàng ra sao theo BYT 2024? [Nguồn S01 · PDF p.069, p.072; S04 · Mục 3.2.2]

### 4.1. Bảng so sánh toàn diện các kỹ thuật Sinh học phân tử (SHPT)
Tổng hợp từ Giáo trình [Nguồn S01 · PDF p.037–p.051], Slide [Nguồn S02], QĐ 162/QĐ-BYT 2024 [Nguồn S04 · Mục 2.1] và lời giảng [Nguồn S05 · P1-T04, P1-T05]:

| Kỹ thuật SHPT | Gen đích & Kháng thuốc phát hiện | Ngưỡng phát hiện (LOD) & Thời gian | Độ nhạy / Độ đặc hiệu chính | Ưu điểm, Bảo quản & Hạn chế |
|---|---|---|---|---|
| **Xpert MTB/RIF** | ***rpoB*** (5 probe) → **MTB + kháng R** | **~100–150 CFU/mL** · **~90 phút (< 2 giờ)** | Thay soi: **Se 88% (84–92), Sp 99% (98–99)** · Soi âm: **Se 68%, Sp 99%** · Kháng R: **Se 95%, Sp 98%** | Cartridge khép kín, tăng phát hiện **~30%** so với soi, ATSH như phòng soi, dùng được đờm (1–3 mL nhầy mủ) & dịch ngoài phổi. **Không bắt kháng H**; phòng đặt máy ≤ 30°C, cartridge < 28°C, HSD 22 tháng [Nguồn S01 · PDF p.047–p.051; S02] |
| **Xpert MTB/RIF Ultra** | ***rpoB*** (4 probe), **IS6110 & IS1081** (2 probe) → **MTB + kháng R** | Cao nhạy hơn Xpert thường · **< 2 giờ** | Se phát hiện MTB **cao hơn Xpert +5%**, Sp **thấp hơn 3,2%**; kháng R tương đương | Có mức bán định lượng **`Trace` (Vết)** rất giá trị ở **trẻ em, HIV (+), bệnh phẩm ngoài phổi**. HSD cartridge ngắn hơn Xpert thường; giá cao hơn [Nguồn S01 · PDF p.047, p.049–p.050; S02] |
| **Xpert MTB/XDR** | Kháng **H, FQ, thuốc tiêm hàng 2 (Am, Km, Cm), Ethionamide** | Nhanh · Hệ thống GeneXpert | Phát hiện nhanh tiền/siêu kháng | Chỉ chạy **sau khi đã chẩn đoán MTB** [Nguồn S02; S04 · Mục 2.1] |
| **Truenat** *(MTB / Plus / MTB-RIF Dx)* | - Chip thường: ***nrdB***<br>- Chip Plus: ***nrdZ + IS6110***<br>- RIF Dx: ***rpoB (RRDR)*** | - MTB thường: **100 CFU/mL**<br>- MTB Plus: **30 CFU/mL**<br>- ~**70 phút** (MTB) + **60 phút** (RIF) | Plus nhạy hơn bản thường ~**7%** (lời giảng) | Máy real-time PCR **nhỏ gọn, cầm tay**, phù hợp sàng lọc lưu động/địa phương; chip Plus trả thêm bán định lượng (*High/Med/Low/Very low*) [Nguồn S02; S05 · P1-T05] |
| **TB-LAMP** *(Eiken, Nhật Bản)* | Khuếch đại đẳng nhiệt DNA *MTBC* (**không phát hiện kháng thuốc**) | **100–1.000 CFU/mL** *(PDF p.051)* · **< 1 giờ** | Se **77,7%–80,3%** (ở AFB+: **95,2%–96,6%**), Sp **97,7%–98,1%** | Cao hơn soi ~**15%**, đọc bằng mắt thường dưới đèn UV, ATSH như phòng soi. **Không phân biệt kháng thuốc**; nhạy thấp hơn Xpert; thủ công (~10 bước) dễ sai sót [Nguồn S01 · PDF p.037–p.039] |
| **LPA hàng 1 (Đa kháng)** | ***rpoB*** (R); ***inhA*** (kháng H thấp) & ***katG*** (kháng H cao) | **100–1.000 CFU/mL** · **24–48 giờ** (48 mẫu/lần) | Kháng R: **95,3% / 99,5%** · Kháng H: **85,0% / 99,5%** · MDR: **86,6% / 99,6%** | Phát hiện đồng thời **kháng R và H** + phân biệt đột biến *inhA* vs *katG* (quyết định H liều cao). Đòi hỏi tuyến tỉnh/TW, máy móc & KTV chuyên sâu; chỉ làm trên **AFB (+)/chủng cấy (+)** [Nguồn S01 · PDF p.043–p.046; S02] |
| **LPA hàng 2 (Siêu kháng)** | ***gyrA, gyrB*** (FQ); ***16S rRNA / rrs*** (Am/Km/Cm); ***eis*** (Km) | **24–48 giờ** | Định hướng nhanh tiền/siêu kháng | Chạy được trên mẫu **AFB âm hoặc dương** và bệnh phẩm ngoài phổi. **Không thay thế KSĐ kiểu hình** (không đánh giá Bdq, Lzd, Cs, Cfz, Dlm, Pa) [Nguồn S01 · PDF p.045–p.046; S02] |

- **Quy tắc chung cho MỌI xét nghiệm SHPT:** **Không dùng để theo dõi đáp ứng điều trị** vì PCR phát hiện cả DNA của vi khuẩn đã chết [Nguồn S01 · PDF p.038, p.055; S05 · P1-T07].
- **Lưu trữ mẫu đờm chưa xử lý cho GeneXpert:** Tối đa **35°C trong 3 ngày** hoặc **2–8°C từ 4–10 ngày**; thể tích đờm **1–3 mL có chất nhầy mủ**; bệnh phẩm ngoài phổi (dịch não tủy, dịch màng phổi, dịch dạ dày, hạch…) thể tích càng nhiều càng tốt [Nguồn S01 · PDF p.047; S02].
- **Xử trí kết quả đặc biệt Xpert Ultra:** *"MTB (+), kháng R không xác định"* (nhất là ở tải lượng cao/trung bình) → cần cấy + KSĐ kiểu hình, giải trình tự gen hoặc XN SHPT khác để khẳng định/loại trừ kháng R [Nguồn S01 · PDF p.072].

> [!NEEDS_REVIEW] REV-03
> **Mức độ:** Thấp · **Nguồn:** `XÉT NGHIỆM VI CHẨN ĐOÁN LAO.pptx` (`S02`) & `Bệnh Học Lao` (`S01` PDF p.043, p.047, p.050).
> **Lỗi chính tả & ký tự OCR trong nguồn gốc:**
> 1. Slide `S02` và `S01` p.043 nhiều chỗ viết nhầm `"ropB"` thay vì tên gen chuẩn **`rpoB`** (đặc biệt lưu ý bẫy trắc nghiệm câu 4 PDF p.054 có cả `A. rpoB` và `B. ropB`!).
> 2. Slide `S02` bị mất ký hiệu độ `°` nên hiển thị `"300C"` và `"280C"` (đã đối chiếu với `S01` PDF p.050 xác nhận đúng là **30°C** và **28°C**).

> [!LECTURER]
> **So sánh thực tế giữa LPA, Xpert MTB/RIF, Xpert Ultra & Truenat tại BV Phạm Ngọc Thạch** [Nguồn S05 · P1-T04, P1-T05]
> - **Tại sao Xpert MTB/RIF được chọn nhiều nhất:** Kết quả trong ~90 phút, hệ thống khép kín đơn giản, hiện được tài trợ nên chi phí chỉ bằng **~1/3** so với LPA dù giá trị gần tương đương (điểm yếu duy nhất là không tìm được kháng H).
> - **Truenat** lợi thế ở máy nhỏ gọn cầm tay mang đi nghiên cứu thực địa; **Truenat Plus** (`nrdZ` + `IS6110`) chỉ cần **30 CFU/mL** (so với 100 CFU/mL bản thường) và rất hữu ích ở nhóm HIV nghi lao, tuy nhiên kit lúc có lúc không tại BV.
>
> <details>
> <summary>Xem nguyên văn lời giảng — <strong>GHI ÂM LAO P1 · P1-T04 & P1-T05</strong></summary>
>
> <a id="med-tr-P1-T04"></a>
> "Do vậy LPA ngoài chuyện chẩn đoán lao và phát hiện kháng RH... thì nó còn phát hiện thêm một vài loại kháng lao ở nhóm kháng lao hàng hai với cái LPA siêu kháng và ở bệnh viện Phạm Ngọc Thạch cũng có... Thì có một cái xét nghiệm nữa cũng là xét nghiệm sinh học phân tử cũng phát hiện kháng rifampicin và tuy nhiên giá tiền nó lại thấp hơn. Thì đó là xét nghiệm Xpert MTB rifampicin. Cái khuyết điểm duy nhất của nó là nó không tìm được kháng isoniazid... kết quả này rất nhanh trong vòng 90 phút... hiện tại là xét nghiệm này đang được tài trợ do vậy giá tiền của xét nghiệm này chỉ bằng 1/3 với xét nghiệm [LPA] mà giá trị của nó gần như là tương đương." [Nguồn S05 · P1-T04]
>
> <a id="med-tr-P1-T05"></a>
> "Còn khi mà mình lấy hai cái gen đích [Truenat Plus: nrdZ và IS6110] thì chỉ cần 30 cái CFU trên ml đàm thì mình đã phát hiện được vi khuẩn lao... Và cái plus chip á thì nó sẽ trả cho mình thêm cái mở ngoặc đây nè, có số lượng cao, trung bình hay là thấp hay là rất thấp... độ nhạy nó sẽ cao hơn tới 7%. Do vậy hiện tại Phạm Ngọc Thạch cũng có sử dụng phương pháp này dành cho những trường hợp bị nhiễm HIV và đang nghi lao. Dĩ nhiên cái kit của cái xét nghiệm này sẽ lúc có lúc không nha." [Nguồn S05 · P1-T05]
>
> </details>

### 4.2. Kháng sinh đồ (KSĐ) kiểu hình vs kiểu gen & Thang bán định lượng Xpert
- **Bảng bán định lượng Xpert MTB/RIF vs Xpert Ultra** [Nguồn S01 · PDF p.049; S02]:
  - Cả hai đều có 5 mức: `Not detected` (không phát hiện) · `Very low` · `Low` · `Med` · `High`.
  - **Chỉ Xpert Ultra có thêm mức thứ 6: `Trace` (Vết)** — có giá trị chẩn đoán lao ở **trẻ em, người nhiễm HIV/AIDS và bệnh phẩm ngoài phổi** [Nguồn S04 · Mục 3.2.2].
- **Phân biệt KSĐ trực tiếp vs gián tiếp, kiểu hình vs kiểu gen** [Nguồn S01 · PDF p.041; S02]:
  - **KSĐ kiểu hình (tiêu chuẩn vàng):** Thực hiện trên môi trường đặc (phương pháp tỷ lệ kháng) hoặc môi trường lỏng (**BACTEC MGIT 960 SIRE / PZA / thuốc hàng 2 / thuốc mới Bdq, Lzd, Cfz, Dlm, Pa**). Nguyên lý MGIT: so sánh đơn vị sinh trưởng **GU** khi ống chứng đạt **GU = 400** (ống có thuốc **GU < 100 → Nhạy**; **GU ≥ 100 → Kháng**). Thời gian trả kết quả: **SIRE & hàng 2: 4–13 ngày**; **PZA: 4–21 ngày** [Nguồn S02].
  - **KSĐ kiểu gen (SHPT):** Phát hiện đột biến trên gen đã biết; nếu không tương thích lâm sàng cần đối chiếu bằng **KSĐ kiểu hình chuẩn vàng** [Nguồn S01 · PDF p.041; S05 · P1-T07].
  - **Quy tắc chẩn đoán lao kháng thuốc mới:** Nếu chỉ dựa vào SHPT (kiểu gen) thì cần **≥ 2 xét nghiệm** (2 Xpert, hoặc 1 Xpert + 1 LPA) cùng xác định kháng R; còn **cấy + KSĐ kiểu hình** kháng ngay từ đầu là khẳng định luôn [Nguồn S05 · P1-T07].

> [!IMAGE_PENDING] IMG-002
> **Tên hình cần chèn:** Bảng kết quả bán định lượng Xpert MTB/RIF vs Ultra, sơ đồ chip Truenat (`nrdB` vs `nrdZ+IS6110`) và hình minh họa kết quả TB-LAMP dưới đèn UV.
> **Nguồn gốc:** `XÉT NGHIỆM VI CHẨN ĐOÁN LAO.pptx` và `BỆNH HỌC LAO PNT 2024.pdf` (PDF p.038, p.049).
> **Mục đích minh họa:** Phân biệt các mức bán định lượng và đọc kết quả TB-LAMP.

---

## 5. Chẩn đoán Lao tiềm ẩn (TST vs IGRA vs TBST)

> [!LS]
> **Câu hỏi kích hoạt tư duy (Đọc trước khi học mục này)**
> - **Q08.** So sánh 3 nhóm xét nghiệm lao tiềm ẩn (**TST**, **IGRA** và **TBST** mới theo WHO 2022) về bản chất, kháng nguyên, thời gian đọc và ảnh hưởng của BCG? Có 3 điều mà **cả 3 xét nghiệm đều KHÔNG làm được** là gì? [Nguồn S01 · PDF p.013, p.052–p.054, p.197; S02; S08]

- **So sánh Lao tiềm ẩn (nhiễm lao) vs Bệnh lao hoạt động** [Nguồn S01 · PDF p.197; S02]: Lao tiềm ẩn **không triệu chứng**, X-quang ngực bình thường/tổn thương cũ cố định, xét nghiệm vi sinh âm tính, **không lây truyền**; bệnh lao hoạt động có triệu chứng lâm sàng, X-quang bất thường tiến triển, vi sinh thường dương tính (âm không loại trừ) và có thể lây truyền.
- **3 giới hạn chung của TST, IGRA và TBST** [Nguồn S01 · PDF p.054]:
  1. Chỉ xác định **tình trạng nhiễm lao** (không có tiêu chuẩn vàng cho lao tiềm ẩn).
  2. **KHÔNG phân biệt được** lao tiềm ẩn (nhiễm lao) với bệnh lao hoạt động.
  3. **KHÔNG tiên lượng được** nguy cơ chuyển từ nhiễm lao sang mắc lao.
- **Điều kiện bắt buộc trước khi điều trị dự phòng lao tiềm ẩn:** Phải **loại trừ lao hoạt động**; tuy nhiên **KHÔNG bắt buộc phải có kết quả TST/IGRA dương tính** để bắt đầu điều trị dự phòng ở **người nhiễm HIV** hoặc **trẻ < 5 tuổi tiếp xúc hộ gia đình** với BN lao phổi [Nguồn S01 · PDF p.013, p.029].

| Tiêu chí | TST (Mantoux — PPD) | IGRA (*QFT-Plus / T-SPOT.TB*) | TBST (*Cy-Tb / Diaskintest / C-TST*) |
|---|---|---|---|
| **Mốc WHO khuyến cáo** | Truyền thống (1900s); WHO 2018 | WHO 2011, cập nhật 2018 | **WHO 2022** [Nguồn S01 · PDF p.052–p.053] |
| **Kỹ thuật & Kháng nguyên** | Tiêm **0,1 mL PPD** trong da cẳng tay (quá mẫn muộn) [Nguồn S03 · Slide 23] | Lấy mẫu máu toàn phần đo **IFN-γ** (QFT-Plus: ELISA; T-SPOT.TB: đếm tế bào đơn nhân) với **ESAT-6 & CFP-10** | Tiêm trong da kháng nguyên đặc hiệu ***ESAT-6 & CFP-10*** (quá mẫn muộn) [Nguồn S01 · PDF p.053] |
| **Số lần đến & Đọc kết quả** | 2–3 lần · Đọc sau **48–72 giờ** *(ngưỡng ≥ 10 mm; ≥ 5 mm ở suy giảm miễn dịch [Nguồn S08])* | **1 lần lấy máu** · Kết quả có thể sau **24 giờ** (khách quan) | 2 lần · Đọc nốt sần sau **48–72 giờ** |
| **Phản ứng chéo BCG / NTM** | **Bị dương tính giả do BCG** (nhất là tiêm sau tuổi nhũ nhi/nhắc lại) & NTM; có hiện tượng tăng cường | **KHÔNG bị ảnh hưởng bởi BCG** và hầu hết NTM *(trừ M. marinum, M. kansasii, M. szulgai, M. flavescens)* [Nguồn S01 · PDF p.013; S02] | **Đặc hiệu tương đương IGRA**, không chéo BCG; khuyến cáo cho **HIV, < 18 tuổi, người đã tiêm BCG** [Nguồn S01 · PDF p.054] |

> [!LECTURER]
> **Xpert/LPA vs AFB vs Cấy MGIT & LF-LAM: 2 quy tắc sống còn hay ra thi** [Nguồn S05 · P1-T06, P1-T07]
> - **Không dùng Xpert/LPA/TB-LAMP để theo dõi điều trị** (vì bắt cả mảnh DNA xác vi khuẩn đã chết).
> - **Theo dõi điều trị** chỉ dùng **Soi trực tiếp AFB** và **Nuôi cấy (MGIT/LJ)**.
>
> <details>
> <summary>Xem nguyên văn lời giảng — <strong>GHI ÂM LAO P1 · P1-T06 & P1-T07</strong></summary>
>
> <a id="med-tr-P1-T06"></a>
> "LF LAM có nghĩa là để phát hiện các kháng nguyên Mycobacterium tuberculosis... trong thành phần vách của tế bào của con vi khuẩn lao. Thì cái xét nghiệm này nó sẽ phát hiện cái kháng nguyên LAM trong nước tiểu của bệnh nhân... Mình xé một cái strip. Nó giống như cái test Covid vậy đó... độ đặc hiệu và độ nhạy... 70% tới 93%. Trẻ em thì độ nhạy và đặc hiệu thấp hơn... hiện tại Bộ Y tế đang khuyến cáo sử dụng ở những trường hợp nhiễm HIV và có CD4 dưới 200 tế bào." [Nguồn S05 · P1-T06]
>
> <a id="med-tr-P1-T07"></a>
> "Xpert nè, LPA còn được gọi là Hain test á là cái gì? Là lấy một cái đoạn gen của vi khuẩn lao. Thì hai cái đó đó mình không có biết được là vi khuẩn lao nó đã chết hay nó còn sống... Có nghĩa là một cái chân của con vi khuẩn lao chạy vô Xpert chạy vô LPA nó cũng ra được... Còn trong khi đó nuôi cấy và kháng sinh đồ lao đa kháng đó là một cái xét nghiệm kháng thuốc kiểu hình... vẫn công nhận là tiêu chuẩn vàng... Đối với một chẩn đoán lao kháng thuốc mới thì nếu muốn chẩn đoán xác định thì phải có ít nhất hai xét nghiệm [SHPT] cùng xác định kháng thuốc." [Nguồn S05 · P1-T07]
>
> </details>

---

## 6. Tiêu chuẩn Chẩn đoán Lao phổi (QĐ 162/QĐ-BYT 2024), Lao kháng thuốc & Lưu đồ

### 6.1. Thay đổi phân loại chẩn đoán lao phổi & Lưu đồ BYT 2024
Theo QĐ 162/QĐ-BYT 2024 [Nguồn S04 · Mục 3.2.2, Sơ đồ 1], Slide [Nguồn S03 · Slide 39–41, 48–53] và lời giảng [Nguồn S05 · P1-T08]:
- **Không còn phân loại đơn thuần theo "lao phổi AFB (+)" hay "lao phổi AFB (−)"** như trước 2021; hiện chia 2 nhóm:
  1. **Lao phổi có bằng chứng vi khuẩn học:** ≥ 1 mẫu dương tính với **soi AFB**, **SHPT nhanh** (Xpert/Ultra/Truenat/TB-LAMP/NAAT vừa — kể cả Ultra *Trace* ở trẻ em, HIV, ngoài phổi), **nuôi cấy**, **LF-LAM nước tiểu** (ở HIV), hoặc thấy trực khuẩn lao qua nhuộm ZN trên mô đúc nến. *(Giải phẫu bệnh có tổn thương lao điển hình không coi là tiêu chuẩn vàng tuyệt đối vì NTM cũng có thể gây u hạt tương tự [Nguồn S05 · P1-T08].)*
  2. **Lao phổi không có bằng chứng vi khuẩn/mô bệnh học:** Dựa vào tổng hợp lâm sàng, X-quang/CLVT nghi lao, loại trừ **CPA** (nấm phổi mạn do *Aspergillus*), **không đáp ứng kháng sinh phổ rộng ngoài lao (TRÁNH Fluoroquinolone!) trong 1–2 tuần** (đánh giá mỗi 5–7 ngày), tiếp xúc/TST/IGRA và hội chẩn ≥ 2 bác sĩ.

```
Người bệnh có triệu chứng nghi lao phổi (ho > 2 tuần, sốt nhẹ về chiều, sụt cân, ra mồ hôi đêm)
                                          │
                                          ▼
         Chụp X-quang ngực + XN vi sinh tìm MTB (ưu tiên SHPT nhanh / AFB 2 mẫu / cấy MGIT)
                    ┌─────────────────────┴─────────────────────┐
                    ▼                                           ▼
     CÓ bằng chứng vi khuẩn học                  KHÔNG có bằng chứng vi khuẩn học
   (AFB+ / Xpert+ / Cấy+ / LF-LAM+)                             │
                    │                        ┌──────────────────┴──────────────────┐
                    ▼                        ▼                                     ▼
   • Xác nhận MTB (tránh NTM nếu AFB+)  X-quang bất thường nghi lao (+)    X-quang không nghi lao (−)
   • Kiểm tra kháng R (± kháng H/FQ)     → Loại trừ CPA                             │
     qua Xpert/LPA/Xpert XDR/KSĐ         → KS phổ rộng ngoài lao 1–2 tuần           ▼
                                           (TRÁNH Fluoroquinolone!)         Tìm & trị nguyên nhân khác
                                         → Đánh giá lại mỗi 5–7 ngày        (không đỡ → chụp CLVT ngực)
                                         → XN vi sinh lần 2 + XQ + LS
                                           ├── VK (+) → Lao có bằng chứng VK
                                           ├── Cải thiện → Loại trừ lao
                                           └── Không đỡ → CLVT ngực / Nội soi PQ (rửa PQ) → Hội chẩn
```
*(Lưu đồ tổng hợp từ Sơ đồ 1 QĐ 162/QĐ-BYT 2024 [Nguồn S04 · Mục 3.2.2] và Slide `S03` Slide 40–41)*

### 6.2. Phân loại Lao kháng thuốc & 8 nhóm ưu tiên xét nghiệm kháng thuốc
Theo Slide *Chẩn đoán Lao phổi - 2026* [Nguồn S03 · Slide 48–53]:
- **Kháng đơn thuốc:** Kháng duy nhất 1 thuốc hàng 1 · **Kháng nhiều thuốc:** Kháng ≥ 2 thuốc hàng 1 nhưng **không** đồng thời R và H.
- **Hr-TB:** Kháng H, nhạy R · **RR-TB:** Kháng R (± thuốc khác) · **MDR-TB (Đa kháng):** Kháng đồng thời **≥ H và R**.
- **Pre-XDR-TB (Tiền siêu kháng):** RR/MDR-TB + kháng bất kỳ **Fluoroquinolone (`Lfx`/`Mfx`)**.
- **XDR-TB (Siêu kháng):** RR/MDR-TB + kháng bất kỳ **FQ** + kháng ≥ 1 thuốc **Nhóm A khác (`Bdq` hoặc `Lzd`)** *(định nghĩa mới KHÔNG còn dựa vào thuốc tiêm Am/Km/Cm)*.
- **Các nhóm ưu tiên XN chẩn đoán lao đa kháng:** Thất bại phác đồ không kháng R; tiếp xúc nguồn MDR; không âm hóa đờm sau 2–3 tháng; tái phát; điều trị lại sau bỏ trị (5a/5b); lao mới HIV (+); đã dùng thuốc lao > 1 tháng không rõ kết quả; **mọi người mắc lao phổi mới** (nếu điều kiện cho phép).

> [!IMAGE_PENDING] IMG-003
> **Tên hình cần chèn:** Sơ đồ 1 (lưu đồ chẩn đoán lao phổi không có bằng chứng vi khuẩn học) và Sơ đồ 9 (chẩn đoán bệnh phổi do NTM khi AFB+/Xpert−).
> **Nguồn gốc:** `Hướng dẫn chẩn đoán, điều trị, dự phòng _ Bộ Y Tế 2024_ Mới nhất.pdf` (Mục 3.2.2 Sơ đồ 1; Sơ đồ 9).
> **Mục đích minh họa:** Theo dõi chính xác từng nhánh quyết định lâm sàng.

> [!LECTURER]
> **Biện luận khi AFB (+) / Xpert (−) & Vai trò nội soi phế quản** [Nguồn S05 · P1-T08]
> - Nếu AFB (+) nhưng Xpert (−) → khả năng cao nhiễm **NTM** (phải cấy định danh MPT64/PCR NTM, không kết luận lao ngay). Ngược lại nếu CT ngực nghi lao mà AFB, Xpert, LPA đều âm → chỉ định **nội soi phế quản lấy dịch rửa phế quản** để tăng độ nhạy chẩn đoán.
>
> <details>
> <summary>Xem nguyên văn lời giảng — <strong>GHI ÂM LAO P1 · P1-T08</strong></summary>
>
> <a id="med-tr-P1-T08"></a>
> "Chẩn đoán lao phổi... chúng ta chia thành lao có bằng chứng vi khuẩn học và lao không có bằng chứng vi khuẩn học. Chúng ta không chia theo kiểu là lao phổi AFB dương và lao phổi AFB âm như trước đây nữa... Nếu chúng ta gặp trường hợp soi AFB dương tính mà Xpert âm tính thì chuyện gì xảy ra? Chưa chắc chắn nhưng khả năng cao ca này là nhiễm con NTM... Tại sao mà có bằng chứng giải phẫu bệnh không coi là tiêu chuẩn vàng? Tại vì giải phẫu bệnh của NTM nó cũng có thể biểu hiện giống MTB... Khi CT ngực nghi lao mà soi AFB, Xpert, LPA vẫn âm tính thì có chỉ định nội soi phế quản lấy dịch rửa phế quản." [Nguồn S05 · P1-T08]
>
> </details>

---

## 7. Bệnh án mẫu sinh viên (Đã khử định danh)

> [!VIGNETTE]
> **Bệnh án mẫu — Nam, 49 tuổi · Ho khạc đờm máu, sụt 20 kg/2 tháng · AFB huỳnh quang 2 mẫu (1+) & GeneXpert MTB/RIF dương tính (ADN mức Cao, không kháng R)** [Nguồn S06]
>
> <details>
> <summary>Mở xem bệnh án mẫu đã khử định danh & phân tích biện luận xét nghiệm (đóng mặc định)</summary>
>
> - **Hành chính (đã khử định danh hoàn toàn):** Nam, 49 tuổi, BMI 17,58 kg/m² (gầy độ I).
> - **Tiền căn:** Hút thuốc lá 35 gói-năm, Đái tháo đường type 2, Lao phổi AFB (+) tháng 1 (có phản ứng ngứa toàn thân sau 7 ngày uống thuốc, đã thử thuốc và xác định **dị ứng Rifampicin**).
> - **Bệnh sử & Khám:** Ho đờm vàng lẫn máu > 24 ngày, sốt nhẹ về chiều, đau ngực (P), sụt cân **20 kg/2 tháng** (~30,3% cân nặng), vã mồ hôi đêm. Khám ghi nhận **hội chứng đông đặc 1/3 trên phổi (P)** và ran nổ phổi (P).
> - **Xét nghiệm vi sinh & CTM:**
>   - **Soi trực tiếp AFB huỳnh quang:** Mẫu 1 **Dương tính 1+**, Mẫu 2 **Dương tính 1+**.
>   - **GeneXpert MTB/RIF đờm:** **Có *M. tuberculosis*, không kháng Rifampicin**, nồng độ ADN mức **Cao**.
>   - **CTM:** Thiếu máu hồng cầu nhỏ nhược sắc trung bình (Hb 9,2 g/dL).
> - **Chẩn đoán & Xử trí:** Lao phổi có bằng chứng vi khuẩn học (AFB+, Xpert+ không kháng R) – Viêm phổi cộng đồng – Ho ra máu lượng vừa đã ổn – ĐTĐ type 2 – Dị ứng Rifampicin → Ceftazidime 2 g × 3/ngày + phác đồ thay thế **`2 HZES / 10 HE`** [Nguồn S06].
> - **Bài học cốt lõi:** Soi AFB (+) chỉ khẳng định trực khuẩn kháng cồn–acid; luôn cần **Xpert MTB/RIF** đi kèm để khẳng định *M. tuberculosis* (loại NTM) và loại trừ kháng R trước khi xây dựng phác đồ thay thế.
>
> </details>

---

## 8. Tổng kết, Checklist lâm sàng & Ngân hàng Câu hỏi Vấn đáp

### 8.1. Checklist chỉ định xét nghiệm chẩn đoán lao tại giường (Y5)
- [ ] **Đủ 2 mẫu đờm đúng quy chuẩn:** Ngoại trú cách ≥ 2 giờ; nội trú 2 sáng sớm liên tiếp; đờm nhầy mủ 1–3 mL.
- [ ] **Ưu tiên SHPT nhanh (Xpert MTB/RIF / Ultra):** Vừa xác định *M. tuberculosis*, vừa tầm soát kháng R ngay từ đầu (nhớ mức `Trace` của Ultra có giá trị ở trẻ em, HIV, ngoài phổi).
- [ ] **Phối hợp cấy MGIT (tiêu chuẩn vàng):** Khẳng định vi khuẩn sống, định danh **MPT64** và làm KSĐ kiểu hình.
- [ ] **AFB (+) nhưng Xpert (−):** Nghi ngờ **NTM** → không kết luận lao vội, làm cấy định danh MPT64 / quy trình NTM (Sơ đồ 9).
- [ ] **AFB (−) nhưng vẫn nghi lao:** Đánh giá chất lượng mẫu, làm Xpert/cấy, thử kháng sinh ngoài lao 1–2 tuần (**TRÁNH Fluoroquinolone**), cân nhắc CLVT ngực và **nội soi phế quản lấy dịch rửa phế quản**.
- [ ] **Người nhiễm HIV (CD4 < 200 nội trú / < 100 ngoại trú / bệnh nặng):** Bổ sung test nhanh **LF-LAM nước tiểu** song song Xpert.
- [ ] **Theo dõi đáp ứng điều trị:** Chỉ định **soi AFB** và **nuôi cấy**; tuyệt đối không dùng Xpert/LPA/TB-LAMP để theo dõi.

### 8.2. Đáp án câu hỏi kích hoạt tư duy (`Q03–Q08`) & Ngân hàng câu hỏi lượng giá (`Q09–Q16`)
> [!ANSWER]
> **Q03.** Ngưỡng AFB ~5.000–10.000 vi khuẩn/mL, Se 50%–60%, Sp 98%–99%. 5 hạn chế: độ nhạy thấp (nhất là trẻ em/HIV/ngoài phổi), không phân biệt MTB vs NTM, không biết kháng thuốc, không biết sống/chết, khó kiểm chuẩn và kém hiệu quả ngoài đờm [Nguồn S01 · PDF p.035; S02]. Nếu **AFB (+) nhưng Xpert (−)** → nghi nhiều nhiễm **NTM** [Nguồn S05 · P1-T08; S07].
>
> **Q04.** Nuôi cấy là tiêu chuẩn vàng vì LOD thấp nhất (10–100 CFU/mL lỏng), phân biệt sống/chết, cung cấp chủng sống để định danh **MPT64** và làm **KSĐ kiểu hình** [Nguồn S01 · PDF p.035–p.037]. Cấy lỏng MGIT nhanh hơn (10–14 ngày vs 3–4 tuần) và nhạy hơn (~10%) so với LJ nhưng chi phí và ngoại nhiễm cao hơn [Nguồn S01 · PDF p.037].
>
> **Q05.** LF-LAM phát hiện kháng nguyên **lipoarabinomannan (LAM)** trong nước tiểu; chỉ định cho BN HIV có dấu hiệu nghi lao, bệnh nặng, hoặc **CD4 < 200/mm³** (nội trú) / **CD4 < 100/mm³** hoặc GĐLS 3–4 (ngoại trú) [Nguồn S01 · PDF p.039, p.210; S04 · Phụ lục 2a].
>
> **Q06.** Xem bảng §4.1: Xpert tìm *rpoB* (Ultra thêm *IS6110/IS1081*, Se +5%/Sp −3,2%); Truenat tìm *nrdB* (100 CFU/mL) hoặc *nrdZ+IS6110* (30 CFU/mL) + *rpoB*; TB-LAMP đẳng nhiệt < 1 giờ không tìm kháng thuốc; LPA 1 tìm *rpoB, inhA, katG* (chạy AFB+/cấy+); LPA 2 tìm *gyrA/B, rrs, eis* (chạy AFB±). Cả nhóm SHPT đều ATSH thấp hơn cấy và không dùng theo dõi điều trị [Nguồn S01 · PDF p.037–p.051; S02].
>
> **Q07.** Ultra **`Trace` (Vết)** có giá trị chẩn đoán lao ở **trẻ em, người nhiễm HIV/AIDS và bệnh phẩm ngoài phổi** [Nguồn S04 · Mục 3.2.2]. Kết quả *"RIF không xác định"* (đặc biệt tải lượng cao/trung bình trên Ultra) cần xác minh thêm bằng cấy + KSĐ kiểu hình, giải trình tự gen hoặc XN SHPT khác [Nguồn S01 · PDF p.072].
>
> **Q08.** TST (PPD, đọc 48–72h, chéo BCG/NTM), IGRA (máu, IFN-γ với ESAT-6/CFP-10, 24h, không chéo BCG) và TBST (da với ESAT-6/CFP-10, đọc 48–72h, WHO 2022, không chéo BCG). Cả 3 đều: (1) chỉ xác định nhiễm lao; (2) không phân biệt nhiễm lao vs mắc lao; (3) không tiên lượng nguy cơ chuyển thành bệnh lao [Nguồn S01 · PDF p.052–p.054].

> [!LS]
> **Câu hỏi lượng giá Giáo trình (`S01` PDF p.029, p.054–p.055) & Vấn đáp lâm sàng**
> - **Q09.** Thời gian nhân đôi của vi khuẩn lao là? (A. 2–4 giờ · B. 6–8 giờ · C. 16–20 giờ · D. 24–28 giờ) [Nguồn S01 · PDF p.029]
> - **Q10.** Các loại bệnh phẩm có thể làm xét nghiệm vi sinh chẩn đoán lao? (A. Đờm nhầy mủ 3–5 mL · B. Dịch dạ dày · C. Mẫu phân · D. A, B, C đều đúng) [Nguồn S01 · PDF p.054]
> - **Q11.** Ưu điểm của soi trực tiếp tìm AFB, **TRỪ MỘT**? (A. Đơn giản, nhanh, rẻ · B. Thực hiện được mọi cấp phòng XN kể cả ATSH cấp 1 · C. Có giá trị chẩn đoán và theo dõi điều trị · D. Phân biệt được vi khuẩn sống hay chết) [Nguồn S01 · PDF p.054]
> - **Q12.** Gen quy định kháng Rifampicin của vi khuẩn lao là? (A. *rpoB* · B. *ropB* · C. *katG* · D. *rpsL*) [Nguồn S01 · PDF p.054]
> - **Q13.** Nêu tên 01 xét nghiệm phát hiện được vi khuẩn **lao đa kháng thuốc** (R + H)? (A. Xpert MTB/RIF · B. LPA hàng 1 · C. TBSTs · D. Cấy) [Nguồn S01 · PDF p.055]
> - **Q14.** Các xét nghiệm chỉ định để **theo dõi đáp ứng điều trị lao** gồm? (A. Xpert MTB/RIF và cấy · B. Kháng sinh đồ và LPA · C. Cấy và soi trực tiếp · D. TST và LF-LAM) [Nguồn S01 · PDF p.055]
> - **Q15.** Về lao tiềm ẩn, câu nào **KHÔNG ĐÚNG**? (A. Có thể dùng TST hoặc IGRA · B. Không có tiêu chuẩn vàng · C. XN TST/IGRA là yêu cầu bắt buộc trước khi dự phòng ở HIV hoặc trẻ < 5 tuổi tiếp xúc hộ gia đình · D. Phải loại trừ lao hoạt động trước điều trị dự phòng) [Nguồn S01 · PDF p.028–p.029]
> - **Q16.** *(Vấn đáp thực hành)* Vì sao trên hệ thống BACTEC MGIT 960 đánh giá kháng thuốc khi ống chứng đạt `GU = 400`? Phân biệt *Pre-XDR-TB* và *XDR-TB* theo định nghĩa mới? [Nguồn S02; S03 · Slide 52–53]

> [!ANSWER]
> **Q09.** **C (16–20 giờ)** [Nguồn S01 · PDF p.029].
>
> **Q10.** **D (A, B, C đều đúng)** [Nguồn S01 · PDF p.054].
>
> **Q11.** **D** — Soi trực tiếp không phân biệt được vi khuẩn sống hay chết [Nguồn S01 · PDF p.054].
>
> **Q12.** **A (*rpoB*)** — chú ý bẫy chính tả *ropB* [Nguồn S01 · PDF p.054].
>
> **Q13.** **B (LPA hàng 1)** — phát hiện cả *rpoB* (R) và *inhA/katG* (H) [Nguồn S01 · PDF p.055].
>
> **Q14.** **C (Cấy và soi trực tiếp)** [Nguồn S01 · PDF p.055; S05 · P1-T07].
>
> **Q15.** **C** — Không bắt buộc TST/IGRA trước khi dự phòng ở người nhiễm HIV và trẻ < 5 tuổi tiếp xúc hộ gia đình [Nguồn S01 · PDF p.013, p.029].
>
> **Q16.** Trong MGIT 960, khi ống chứng đạt **GU = 400**: ống có thuốc **GU < 100 là Nhạy cảm**, **GU ≥ 100 là Kháng thuốc** [Nguồn S02]. Theo định nghĩa mới: **Pre-XDR-TB** = RR/MDR-TB + kháng FQ; **XDR-TB** = RR/MDR-TB + kháng FQ + kháng ≥ 1 thuốc Nhóm A khác (`Bdq` hoặc `Lzd`), không còn phụ thuộc thuốc tiêm [Nguồn S03 · Slide 52–53].
