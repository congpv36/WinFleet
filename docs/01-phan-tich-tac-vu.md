# Phân tích file "CHI TIẾT TÁC VỤ"

Nguồn: file Excel gồm 17 sheet. Ba sheet tổng hợp (Mục Lục, TASK, Lộ trình), một SOP cấu hình chi tiết cho RunningWin, còn lại là SOP thao tác kèm khoảng 100 ảnh chụp màn hình. Sheet PlayWin chỉ có ảnh, không có chữ; ảnh chưa được xem nên **PlayWin chưa được phân tích**.

## 14 tác vụ SRS và nơi chạy

| SRS | Tác vụ | Chạy ở | Module / cách làm | Cổng duyệt |
| --- | --- | --- | --- | --- |
| 01 | Đổi 2 MAC (2 card Intel I350) | Agent server | `net.mac`: Master cấp MAC có khóa theo server; agent đổi, khởi động lại card, chờ mạng, đọc lại MAC. Master chỉ đánh dấu ĐANG SỬ DỤNG sau khi agent xác nhận | Không; card lỗi => `needs_human` |
| 02 | Audit cấu hình RunningWin/PlayWin (7 nhóm tham số) | Agent đo, Master so | `app.config`: Master dựng cấu hình kỳ vọng theo tuần/thứ/chế độ Test, so với cấu hình agent đo => PASS/FAIL | Không; "áp lại cấu hình" là bước sau, cần duyệt |
| 03 | Trộn và nạp tài khoản + proxy | Agent server | `app.accounts`: Master lọc proxy chết, trộn thứ tự máy, gán lại proxy, cấp tài khoản theo thứ; agent nạp 6 trường và xác minh ProxyScope = Full | Không; proxy chết hàng loạt thì dừng chuỗi |
| 04 | Cảnh báo tồn kho tài khoản | Master | Đếm tài khoản khả dụng; dưới 20 Master hoặc dưới 600 Member thì báo | Quản lý duyệt lệnh tạo mới (SRS-08) |
| 05 | Quét VIP, gạch mã, trùng IP | Agent back-office | `web.job`: đăng nhập Super/Sub Super từng hệ thống, quét Cancelled Bets, ghi sheet, đẩy log lên Drive | Có cho lệnh tắt bet Super/Master và đổi đuôi IP 3in1Bet |
| 06 | Thống kê WL 12h | Agent back-office | Export CSV từ PMKT vào bảng `wl_daily`; sáng Thứ 2 quét tuần trước; quét lại account lỗi tối đa 2 lần | Không; lỗi sau 2 lần => `needs_human` |
| 07 | Cảnh báo WL, treo phần mềm | Master + `app.watch` | Cảnh báo khi 30 phút không vào mã (giờ nhiều bóng), WL chạm mốc Tím, đạt mục tiêu tuần | Quyết định ngừng bet, đổi tổng, giảm 50% điểm là của người |
| 08 | Tạo tài khoản đa cấp | Agent back-office | Theo từng hệ thống: tạo Master → Agent → Member, đổi pass/code lần đầu, chạy tool kích hoạt | Captcha khó => `needs_human`; duyệt lô trước khi chạy |
| 09 | Rút điểm, đóng máy, đổi mật khẩu | Agent back-office | Đối chiếu DSTK máy không còn chạy; rút Member → Agent → Master về 0 rồi Closed; đổi pass 3 cấp | Bắt buộc duyệt theo lô (không hoàn tác) |
| 10 | Tạo/gia hạn 2Fastbet | Agent back-office | Điền form Add member hoặc Renew member | Bắt buộc người bấm xác nhận cuối (không hồi điểm được) |
| 11 | Kiểm tra khấu giá trang lẻ | Agent back-office | Đăng nhập Viva88 và PS3838, lọc giải bóng cỏ, so chênh lệch giá, cảnh báo kèm ảnh | Quản lý quyết định tạm dừng cặp trang |
| 12 | Theo dõi hệ thống Test | Master | Tính điểm gạch mã / tổng điểm Win lũy kế tuần (dữ liệu từ SRS-05, 06). Ngày 1 vượt 10% hoặc ngày 2 vẫn bị gạch thì báo dừng Test | Người đánh giá và đổi chiến thuật |
| 13 | Cài server mới | Agent server | `host.install`: gói cài chạy một lần (cài agent, enroll); sau đó Master giao job cài .NET → RunningWin → Chrome → đổi pass admin | Người cấp IP và nghiệm thu |
| 14 | Khóa khẩn cấp (Emergency Lock) | Master điều phối, agent thực thi | Đổi mật khẩu hàng loạt PMKT, Sub Super, server, phần mềm theo đợt có checkpoint; xuất danh sách Master đang mở cho Vsup | Bắt buộc 2 người duyệt; Vsup tự Close |

## Lịch chạy chuẩn (theo bảng TASK)

- **11:00** chuỗi đầu ngày: đổi MAC → chờ mạng → nạp tài khoản/proxy → mở phần mềm → audit cấu hình.
- **11:30** quét rủi ro (SRS-05).
- **12:10** thống kê WL (SRS-06); Wbet chốt ngày sau 12:00.
- Sáng Thứ 2: quét WL tuần trước.

## Cấu hình 1 / Cấu hình 2 theo tuần

- Cấu hình 2: T01, T07–T09, T19–T34, T51–T53. Còn lại là Cấu hình 1.
- T25–T29 nằm trong Cấu hình 2 nhưng được "bổ sung" vào Cấu hình 1 khi có World Cup/Euro.
- Cấu hình áp dụng còn phụ thuộc thứ trong tuần (khác nhau giữa Thứ 2–5 và Thứ 6–CN) và chế độ Test.
- Cách đánh số tuần (ISO hay lịch riêng) file không nói. Mặc định chọn ISO-8601, xem `03-quyet-dinh.md`.
- Bảng CẤU HÌNH 1 & 2 (Google Sheet) **không nằm trong file Excel**; cần người dùng cung cấp để mã hóa luật SRS-02.

## Mức tự động hóa theo file

Trung bình đơn giản 14 tác vụ = **87,1%**, thấp hơn mục tiêu >90%. P1 (5 tác vụ) 94,0%; P2 (3 tác vụ) 91,7%; P3 (6 tác vụ) 79,2%. Thấp nhất: SRS-14 (60%), SRS-11 (70%), SRS-12 (80%).
Đề xuất nâng SRS-12 lên 90%, SRS-11 lên 85%, SRS-14 lên 75% thì trung bình đạt 90,0% (ước lượng, chưa trọng số theo khối lượng việc).

## Điểm lệch trong file nguồn cần thống nhất

1. **Mã SRS không khớp**: phần ca làm việc ghi 2Fastbet là SRS-12 và Test là SRS-14; bảng 14 đầu mục ghi 2Fastbet = SRS-10, Test = SRS-12, SRS-14 = khóa khẩn cấp. **Lấy bảng 14 đầu mục làm chuẩn.** Sheet Lộ trình chỉ nêu 9 đầu mục, Mục Lục chỉ nêu 5 phân hệ.
2. **Giờ chạy thống kê lệch**: Mục Lục ghi khung 11:00–12:00, bảng TASK ghi 12:10. Lấy 12:10.
3. **Tuần Cấu hình 1/2 chồng lấn** (T25–T29), xem trên.
4. **Mật khẩu nằm trong Google Sheet** (tài khoản PMKT, Sub Super, proxy). Phải chuyển vào kho bí mật.
5. **Cấp phát MAC thủ công dễ trùng**: KTV tự chọn dòng "chưa dùng". Master phải cấp bằng khóa (lease).
6. **SRS-01 làm mất mạng vài giây** khi khởi động lại card. Agent phải chịu được và không nhận diện máy bằng MAC/IP.
