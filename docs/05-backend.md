# Backend của Master (NestJS + TypeORM + PostgreSQL)

Áp dụng từ 2026-12-30, thay cho `server.js` + `node:sqlite`. Giao thức agent giữ nguyên.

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
users-cli.ts   npm run user:create, user:reset
config/        cấu hình
common/        lỗi, bảng quyền (permissions.ts), decorator xác thực, chặn yêu cầu từ trang khác, đọc body, làm sạch chữ, sự kiện nội bộ
database/      kiểu cột, khóa một Master, danh sách entity, migrations/
modules/
  auth/        đăng nhập, phiên, chống dò mật khẩu, AuthGuard, kiểm API quên khai báo quyền
  users/       người dùng, vai trò, băm mật khẩu
  agents/      enroll, danh tính, kết nối đang mở, thu hồi
  gateway/     WebSocket với agent
  jobs/        job, đợt việc, trạng thái rảnh/bận, mật khẩu giữ trong bộ nhớ
  workflows/   mẫu công việc, giao đợt
  schedules/   lịch hẹn, mã hóa mật khẩu
  releases/    bản cập nhật agent
  sources/     Google Sheets data sources, see 06-google-sheets.md
  keys/ audit/ state/ system/
```

## Quy tắc

1. Controller chỉ nhận yêu cầu và gọi service. Nghiệp vụ nằm ở service để web, lịch hẹn và bot Telegram sau này dùng chung.
2. Mỗi API phải ghi `@RequirePermission('...')`, `@SignedIn()` hoặc `@Public()`; quên là Master không khởi động. API mới thêm vào bảng `ROUTES` trong `test/auth.test.js`. Người thao tác lấy bằng `@Actor()` rồi truyền xuống service để ghi nhật ký.
3. Đổi bảng: sửa entity **và** thêm migration mới, không sửa migration đã phát hành. `synchronize` luôn tắt. Test báo lỗi nếu entity lệch migration. Migration tự chạy khi Master khởi động.
4. Kiểm tra rồi mới ghi thì phải khóa dòng trong transaction (`lock`) hoặc cập nhật có điều kiện. Thứ tự khóa: agent trước, lịch sau.
5. Gửi job cho agent **sau khi** transaction đã commit.
6. Lỗi trả cho người dùng dùng `AppError(status, mã, câu tiếng Việt)`; mã mới thêm vào `errors` của cả `vi.js` và `en.js`.

## Development mode

`npm run dev:server` runs `apps/master/scripts/dev.js`, which combines two built-in watchers: `tsc --watch` compiles `src/` to `dist-dev/`, and `node --watch` restarts the Master when a loaded file changes. No extra dependency such as `@nestjs/cli` is needed.

- Stop `npm run master` first: both use the same port and the same database lock.
- The output folder is separate from `dist/`, because `npm test` and the other build commands delete and rebuild `dist/`; sharing it stopped the running dev server.
- On a type error nothing is emitted (`--noEmitOnError`), so the previous build keeps running until the error is fixed.
- A restart drops agent connections (they reconnect) and any job password held only in memory. Do not use this mode while real jobs are running.
- It does not build the web UI. Run `npm run dev:web` in a second terminal and open http://localhost:5173.

## Đăng nhập và phân quyền

- Ba vai trò (`admin`, `operator`, `viewer`), mỗi vai trò là một danh sách quyền ở `common/permissions.ts`. Giao diện nhận danh sách quyền từ `/api/auth/session` và ẩn nút; Master vẫn là nơi quyết định.
- Mật khẩu: tối thiểu 12 ký tự, băm Argon2id bằng `node:crypto`. Mật khẩu tạm do hệ thống sinh, bắt đổi ở lần đầu.
- Phiên: cookie `winfleet_session` (HttpOnly, SameSite=Strict); database chỉ giữ mã băm. Hết hạn sau 12 giờ không thao tác, tối đa 7 ngày. `GET /api/state` giao diện hỏi liên tục nên không gia hạn phiên.
- Mỗi yêu cầu tra lại người dùng nên khóa hoặc đổi vai trò có hiệu lực ngay. Đổi hoặc đặt lại mật khẩu thì xóa các phiên khác.
- Nhập sai quá nhiều thì phải chờ lâu dần, đếm trong bộ nhớ theo tên + IP, theo IP và theo tên; Master khởi động lại thì đếm lại từ đầu.
- Yêu cầu ghi từ trang web khác bị chặn theo `Sec-Fetch-Site` và `Origin`.
- Luôn còn ít nhất một quản trị: không ai tự khóa hay hạ quyền chính mình.
- `TRUST_PROXY=1` chỉ tin proxy trên cùng máy (loopback).

## Điểm cần biết

- **Chỉ một Master trên một database** (khóa của PostgreSQL), vì kết nối agent và mật khẩu job giao ngay nằm trong bộ nhớ. Mất PostgreSQL thì Master tự nối lại; quá khoảng 30 lần thử không được thì dừng.
- Tin của từng agent xử lý lần lượt theo thứ tự nhận. Kết quả job chỉ được báo "đã nhận" sau khi lưu xong; lưu lỗi thì đóng kết nối để agent gửi lại.
- **Sao lưu cần cả hai**: database (`pg_dump`) và thư mục `data/` (`schedule.key` để giải mã mật khẩu lịch, `releases/`). Khóa ký job nằm trong bảng `meta`.

## Thêm tính năng sau này

- **Xác thực 2 lớp**: người dùng chưa cần (2026-12-30); xem lại trước khi mở Master ra Internet.
- **Giới hạn theo server/nhà cái**: kiểm ở service, cạnh chỗ lấy agent.
- **Duyệt 1–2 người**: module `approvals`, chặn trước khi gọi `JobsService`.
- **Telegram**: module `telegram` gọi cùng service với web; thêm sự kiện vào `common/domain-events.ts` để nhận cảnh báo.
