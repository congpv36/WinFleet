# Kiến trúc Master – Agent

## Tổng quan

```
Người dùng (KTV, Quản lý, Admin) ──► MASTER (máy chủ trung tâm)
                                       ├─ Giao diện web (8 màn hình, 2FA)
                                       ├─ Lịch + Workflow + Rule engine (so cấu hình, PASS/FAIL)
                                       ├─ Dữ liệu + Két bí mật (tài khoản, mật khẩu, proxy)
                                       └─ Gateway: WebSocket + mTLS, job ký số
                                              ▲  ▲  agent kết nối RA, TLS 443; job xuống, kết quả lên
              ┌───────────────────────────────┘  └────────────────────────────┐
   Agent trên từng server (N máy)                                    Agent back-office (1–2 máy, IP cố định)
   net.mac, app.config, app.accounts,                                web.job: Playwright + tool nội bộ
   app.watch, host.install, UI helper                                (localhost:7000, TOOL OAP, Viva88-All)
                                                                              │
                                                                     Hệ thống ngoài: PMKT, trang quản lý nhà cái
```

Master giữ lịch, luật, dữ liệu. Agent chỉ thực thi và đo. Luật nghiệp vụ (cấu hình chuẩn, tuần nào dùng Cấu hình 2) chỉ nằm ở Master.

## Module của Agent

| Module | Việc làm | Phục vụ |
| --- | --- | --- |
| `net.mac` | Đặt MAC cho 2 card, khởi động lại card, chờ Internet, đọc lại MAC để xác nhận | SRS-01 |
| `app.config` | Đọc cấu hình thực tế RunningWin/PlayWin (7 nhóm) trả về JSON; việc so với chuẩn do Master làm | SRS-02 |
| `app.accounts` | Xóa list cũ, nạp Login ID, Password, 4 trường proxy (ProxyScope = Full), đọc lại để xác minh | SRS-03 |
| `app.watch` | Theo dõi phần mềm đang chạy, lần vào mã gần nhất, AutoLogin; chụp màn hình khi bất thường | SRS-07, 12 |
| `host.install` | Cài .NET, RunningWin, Chrome, đổi mật khẩu admin Windows | SRS-13, 14 |
| `web.job` | Chỉ trên agent back-office: kịch bản trình duyệt cho PMKT và trang nhà cái, gọi tool nội bộ | SRS-05, 06, 08–11 |

Hiện trong code mới có `net.mac.read` (chỉ đọc). Các module còn lại chưa làm.

## Quy tắc thực thi của Agent

- Chỉ chạy loại tác vụ đã đăng ký; job ký số Ed25519; không có lệnh shell tùy ý.
- Ghi xong phải đọc lại để xác minh. Kết quả: `ok` | `fail` | `needs_human`, kèm log và ảnh chụp.
- Mỗi job có `jobId`, timeout, hạn dùng; chạy tuần tự từng job trên một agent.
- Kết nối chủ động ra Master, heartbeat, tự nối lại có backoff; kết quả lưu bền và gửi bù (store-and-forward).
- Định danh bằng UUID cấp lúc enroll (mã dùng một lần), không dùng MAC/IP.
- Hạn job so theo **giờ Master** (độ lệch đo bằng `serverTime` trong `welcome`), nên máy chỉnh sai giờ vẫn nhận đúng job.
- Tự kiểm sức khỏe máy (từ 0.4.0, `health.js`): gửi tin `health` `{ at, checks: [{ id, level, value, msg }] }` khi kết quả đổi; kiểm nhanh trước mỗi job (đĩa, quyền ghi, phiên có màn hình) và trả `needs_human` nếu thiếu. Agent sập thì ghi lý do, thoát mã 4, lần nối sau gửi tin `crash`. Chi tiết: README mục "Sức khỏe máy agent".
- (Chưa làm) Giữ kế hoạch ngày cục bộ để vẫn chạy đúng 11:00 khi Master tạm mất; tự cập nhật có ký số.
- **Windows Service không thao tác được giao diện** (chạy ở Session 0). Nếu RunningWin/PlayWin phải điều khiển qua UI thì cần thêm "UI helper" chạy trong phiên desktop đang đăng nhập, nói chuyện với service qua named pipe. Nếu cấu hình nằm trong file/registry thì không cần.

## Master

Thành phần: Gateway (WebSocket), Scheduler + Workflow engine, Rule engine, cơ sở dữ liệu, két bí mật, Connector (Google Sheets, Telegram).

Mô hình dữ liệu tối thiểu:

| Bảng | Thay cho | Trường chính |
| --- | --- | --- |
| `server`, `agent`, `software_instance` | File quản lý Server, 2.1.4.1 | mã server, phần mềm, mã máy, trạng thái Test, phiên bản agent |
| `mac_pool` | Sheet địa chỉ MAC | MAC, server khớp, card (1/2), trạng thái, ngày dùng, khóa cấp phát |
| `account`, `proxy_pool` | 2.1.4 DSTK | hệ thống, cấp, cha, loại (Today/Running), tuần, trạng thái, proxy sống/chết |
| `config_standard`, `week_calendar` | CẤU HÌNH 1 & 2 | tham số 7 nhóm theo máy; bảng tuần => Cấu hình 1/2 (người sửa được) |
| `wl_daily`, `target_weekly` | TK TO & WL VB 2026 | Super, ngày, tuần, WL, mục tiêu, mốc cảnh báo |
| `workflow_run`, `job`, `alert`, `audit_log` | (chưa có) | ai/cái gì chạy lúc nào, kết quả, bằng chứng, người duyệt |

Hiện code có các bảng: `meta`, `agents`, `enroll_tokens`, `jobs`, `audit`, `batches`, `workflows`, `schedules`, `releases` (PostgreSQL, xem `05-backend.md`). Chuyển dần dữ liệu: (1) Master chỉ đọc Google Sheet; (2) Master ghi DB và đồng bộ ngược ra Sheet; (3) DB là nguồn gốc, Sheet chỉ là bản xuất.

## Workflow mẫu 11:00 mỗi ngày

0. 10:50 preflight: mọi agent online, đủ MAC trống, đủ proxy sống, đọc được Google Sheet. Thiếu gì báo ngay.
1. `net.mac` → chờ mạng lên và xác minh MAC đọc lại đúng.
2. `app.accounts` (trộn thứ tự, gán lại proxy, lọc proxy chết) → xác minh 100% dòng ProxyScope = Full.
3. Mở phần mềm, chờ AutoLogin xanh.
4. `app.config` → Master so với cấu hình kỳ vọng → PASS/FAIL gửi Telegram.
5. FAIL hoặc bước hết giờ => `needs_human`, hiện ở màn hình Duyệt.

Chạy theo đợt (canary): đợt đầu 2 server (hoặc 10%, lấy số lớn hơn), chờ 3 phút xác minh, các đợt sau mỗi 25%; dừng cả chuỗi nếu hơn 20% máy trong một đợt lỗi.

## Giao diện Master (8 màn hình)

Tổng quan đội máy (lưới server × trạng thái) · Lịch và workflow · Audit cấu hình (chuẩn ↔ thực tế) · Kho (tồn tài khoản, MAC, proxy) · WL và mục tiêu tuần · Duyệt và cảnh báo (`needs_human`, captcha) · Vòng đời tài khoản (tạo/rút/đóng/đổi pass theo lô) · Quản trị (agent, vai trò, nhật ký audit, Emergency Lock).
Vai trò: KTV (xem, chạy lại trong phạm vi ca), Quản lý (duyệt lệnh không hoàn tác, sửa cấu hình chuẩn), Admin (agent, người dùng).
Giao diện hiện tại (trong code) mới có: danh sách agent, nút "Đọc MAC", danh sách job và kết quả, thêm/thu hồi agent.

## Bảo mật

- mTLS giữa Agent và Master, chứng chỉ riêng từng agent, thu hồi được. Enroll bằng mã dùng một lần hết hạn nhanh. (Code hiện chỉ có token + secret; chưa có TLS.)
- Job ký số + whitelist loại tác vụ. Kẻ chiếm Master cũng không tự do chạy mã trên server.
- Két bí mật thay Google Sheet: mật khẩu PMKT, Sub Super, proxy, Windows admin mã hóa khi lưu, giao cho agent đúng lúc chạy job, không ghi xuống đĩa, log che mật khẩu.
- Quyền tối thiểu theo vai trò, 2FA, chỉ mở giao diện qua VPN/danh sách IP.
- Nhật ký audit không sửa được cho mọi thao tác. Dry-run cho thao tác có tác động. Kill switch dừng mọi job đang chạy.
- Sao lưu Master hàng ngày; agent giữ kế hoạch ngày cục bộ.

## Công nghệ

Đã chọn **Node.js** cho cả hai phía (khác với bản đề xuất ban đầu là .NET). Master: NestJS + `ws` + TypeORM + PostgreSQL (từ 2026-12-30, xem `05-backend.md`). Giao diện: React + Vite + Tailwind (`apps/master/web`), Master phục vụ bản build. Lịch: sẽ thêm (Quartz/Hangfire tương đương trong Node, ví dụ `node-cron` hoặc bảng job tự viết). Web automation: Playwright. UI Automation Windows nếu cần: cân nhắc FlaUI qua tiến trình phụ hoặc công cụ tương đương.
