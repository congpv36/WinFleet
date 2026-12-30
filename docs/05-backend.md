# Backend của Master (NestJS + TypeORM + PostgreSQL)

Áp dụng từ 2026-12-30, thay cho `server.js` + `node:sqlite`. API, giao thức agent và giao diện giữ nguyên.

## Tham khảo từ hệ thống thật

| Dự án | Cách họ làm | Áp dụng ở đây |
| --- | --- | --- |
| [n8n](https://raw.githubusercontent.com/n8n-io/n8n/master/scripts/backend-module/backend-module-guide.md) | Mỗi tính năng một module: entity, repository, service, controller. Controller chỉ nhận/trả yêu cầu; service gọi database qua repository; migration gom một chỗ | Cùng khuôn module; migration ở `src/database/migrations` |
| [Immich](https://docs.immich.app/developer/architecture/) | Tách `services` (nghiệp vụ) khỏi `repositories` (công nghệ cụ thể) | Câu truy vấn nằm ở `*.repository.ts` (module nhỏ thì nằm trong service) |
| [Twenty](https://docs.twenty.com/developers/contribute/capabilities/backend-development/folder-architecture-server.md) | Tách phần nền khỏi tính năng nghiệp vụ, TypeORM + PostgreSQL | `common/`, `config/`, `database/` tách khỏi `modules/` |

Immich và Twenty có tiến trình worker riêng. WinFleet chưa cần: việc nặng chạy ở agent.

## Cấu trúc `apps/master/src`

```
main.ts        đọc biến môi trường, khởi động
master.ts      startMaster(): khóa một Master, dựng NestJS, mở cổng, chạy việc nền (test cũng gọi hàm này)
reset.ts       npm run db:reset
config/        cấu hình
common/        lỗi, xác thực, đọc body, làm sạch chữ, sự kiện nội bộ
database/      kiểu cột, khóa một Master, danh sách entity, migrations/
modules/
  agents/      enroll, danh tính, kết nối đang mở, thu hồi
  gateway/     WebSocket với agent
  jobs/        job, đợt việc, trạng thái rảnh/bận, mật khẩu giữ trong bộ nhớ
  workflows/   mẫu công việc, giao đợt
  schedules/   lịch hẹn, mã hóa mật khẩu
  releases/    bản cập nhật agent
  keys/ audit/ state/ system/
```

## Quy tắc

1. Controller chỉ nhận yêu cầu và gọi service. Nghiệp vụ nằm ở service để web, lịch hẹn và bot Telegram sau này dùng chung.
2. Mọi API mặc định phải đăng nhập (`AuthGuard`); API mở phải ghi rõ `@Public()`. Người thao tác lấy bằng `@Actor()` rồi truyền xuống service để ghi nhật ký.
3. Đổi bảng: sửa entity **và** thêm migration mới, không sửa migration đã phát hành. `synchronize` luôn tắt. Test báo lỗi nếu entity lệch migration. Migration tự chạy khi Master khởi động.
4. Kiểm tra rồi mới ghi thì phải khóa dòng trong transaction (`lock`) hoặc cập nhật có điều kiện. Thứ tự khóa: agent trước, lịch sau.
5. Gửi job cho agent **sau khi** transaction đã commit.
6. Lỗi trả cho người dùng dùng `AppError(status, mã, câu tiếng Việt)`; mã mới thêm vào `errors` của cả `vi.js` và `en.js`.

## Điểm cần biết

- **Chỉ một Master trên một database** (khóa của PostgreSQL), vì kết nối agent và mật khẩu job giao ngay nằm trong bộ nhớ. Mất PostgreSQL thì Master tự nối lại; quá khoảng 30 lần thử không được thì dừng.
- Tin của từng agent xử lý lần lượt theo thứ tự nhận. Kết quả job chỉ được báo "đã nhận" sau khi lưu xong; lưu lỗi thì đóng kết nối để agent gửi lại.
- **Sao lưu cần cả hai**: database (`pg_dump`) và thư mục `data/` (`schedule.key` để giải mã mật khẩu lịch, `releases/`). Khóa ký job nằm trong bảng `meta`.

## Thêm tính năng sau này

- **Đăng nhập, phân quyền**: thêm module `users`, `auth`; đổi `AuthGuard` sang tra phiên, thêm `@RequirePermission()` cạnh `@Actor()`.
- **Duyệt 1–2 người**: module `approvals`, chặn trước khi gọi `JobsService`.
- **Telegram**: module `telegram` gọi cùng service với web; thêm sự kiện vào `common/domain-events.ts` để nhận cảnh báo.
