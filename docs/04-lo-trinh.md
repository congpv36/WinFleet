# Lộ trình

Nền tảng đi trước, tác vụ vận hành theo sau. Số tuần là ước lượng của tôi; cột Timeline trong file Excel gốc còn để trống cho IT điền. Mỗi giai đoạn chỉ mở khi qua cổng của giai đoạn trước.

| Giai đoạn | Thời gian (ước lượng) | Nội dung | Cổng để sang giai đoạn sau |
| --- | --- | --- | --- |
| 0. Nền tảng | Tuần 1–3 | Khung Master/Agent, enroll, heartbeat, giao diện tổng quan, Telegram, khảo sát RunningWin | 3 server chạy ổn định |
| 1. Hạ tầng | Tuần 3–5 | SRS-01 đổi MAC, SRS-02 audit cấu hình, SRS-04 cảnh báo tồn kho | Chạy canary 2 server |
| 2. Vận hành ca | Tuần 5–8 | SRS-03 nạp tài khoản/proxy, SRS-05 quét gạch mã/VIP, SRS-06 thống kê WL, SRS-07 cảnh báo | Chạy 1 tuần ổn |
| 3. Vòng đời tài khoản | Tuần 9+ | SRS-08, 09 tạo/đóng; SRS-10, 11, 12 phụ trợ; SRS-13 cài server mới; SRS-14 khóa khẩn cấp | Duyệt từng lô |

## Đã làm

- **Giai đoạn 0 (một phần)**: khung Master/Agent/giao diện, `net.mac.read`, 11 test. Còn thiếu của giai đoạn 0: Telegram, thử trên Windows thật, khảo sát RunningWin.

## Việc tiếp theo (theo thứ tự)

1. ✅ *Đã xong 2026-12-21 (Master và Agent cùng máy, xem NHAT-KY.md); còn nên thử hai máy khác nhau.* **Chạy `net.mac.read` trên một server Windows thật**: cài Node.js, giải nén dự án, `npm install`, Master ở một máy, `enroll` rồi `run` trên server. Ghi kết quả vào `NHAT-KY.md`. Đây là kiểm chứng khả thi quan trọng nhất còn lại.
2. ⛔ *Bỏ theo quyết định người dùng 2026-12-21: agent chỉ chạy khi có lệnh `npm run agent -- run` trên terminal, không chạy như service.* ~~**Chạy agent như Windows Service**, thử khởi động lại máy.~~
3. ⏸ *Hoãn theo quyết định người dùng 2026-12-21: chưa làm tính năng đổi MAC, chờ người dùng yêu cầu.* **`net.mac.set` ở chế độ chạy thử (dry-run)**: nhận MAC từ Master, kiểm tra hợp lệ, chỉ in ra lệnh PowerShell sẽ chạy (`Set-NetAdapterAdvancedProperty -RegistryKeyword NetworkAddress`), không thực thi. Sau đó chạy thật trên máy thử, theo sau là `net.mac.read` với `expect` để xác minh. Agent phải chịu được mạng rớt khi khởi động lại card.
4. **Cấp phát MAC có khóa** (bảng `mac_pool`, lease) và nhập MAC từ sheet.
5. **Khảo sát RunningWin** bằng Process Monitor, rồi làm `app.config` (SRS-02) và bảng `week_calendar` + rule engine.
6. **Scheduler + workflow có thứ tự + canary** cho chuỗi 11:00, preflight 10:50; cảnh báo Telegram.
7. Nâng cấp an toàn trước khi dùng thật: TLS/mTLS, secret của agent bằng DPAPI, tài khoản người dùng + vai trò + 2FA cho giao diện, giới hạn tốc độ enroll/đăng nhập, PostgreSQL, tự cập nhật agent có ký số.

## Gợi ý câu lệnh mở đầu phiên làm việc với Claude Code

- "Đọc CLAUDE.md và docs/04-lo-trinh.md, rồi lập kế hoạch (plan) cho việc tiếp theo số 3: `net.mac.set` chạy thử. Chưa sửa code."
- "Đọc docs/01 và docs/02, rồi thiết kế bảng `mac_pool` và API cấp phát MAC có khóa. Viết test trước."
- "Thêm Telegram cảnh báo khi job `fail` hoặc agent offline quá 90 giây. Token đọc từ biến môi trường."
