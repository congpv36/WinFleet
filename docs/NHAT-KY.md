# Nhật ký phiên làm việc

Thêm mục mới **ở đầu** file sau mỗi phiên: làm gì, kết quả, quyết định mới, việc dở dang.


## 2026-12-31: SpeedWin sign-in and quit task

- New task `app.speedwin.login_quit` (user's request): open SpeedWin-Internal, sign in, wait for the main screen, quit through the app's own ✕ button.
- The PlayWin code was split into shared `electron-*.js` files plus one small file per app.
- If SpeedWin is already signed in the job quits it too, even if someone is using it (user's decision). The result does not claim the job's account.
- Checked with a fake SpeedWin on real Electron: closed, wrong password, open at the sign-in screen. Closed → sign in → quit also ran on the real app through the Master.
- Added `app.speedwin_public.login_quit` for SpeedWin (1.5.9), built from the same `createLoginQuitTask`. Its bundle has the same control port, sign-in and quit code as SpeedWin-Internal. Attaching to a signed-in SpeedWin and quitting ran on the real app.
- Added `app.playwin_public.login_quit`; it ran on the real PlayWin (closed → sign in → quit). The same task for PlayWin-Internal was added and then removed at the user's request. PlayWin 1.6.5 has no control port, so an already open app gave `needs_human`; 1.6.6 has it, and quitting an already signed-in app ran for real.
- Agents page: the amber "2 PlayWin copies" badge is now one plain line per edition (the user took it for an error).
- PlayWin-Internal is no longer located, reported or shown (user's request). All PlayWin tasks use PlayWin only, with one setting `playwinExe`.
- Removed the Capabilities column from the Agents page (user's request). Agents still report capabilities; the Master needs them to check jobs.
- The dispatch page now offers only `app.playwin_public.login_quit` (`DISPATCH_TASKS`, user's request). The other tasks keep their code and still run from the API, old templates and schedules.

## 2026-12-31: attach to a running PlayWin and read its settings

- The user builds PlayWin and gave access to its repository. PlayWin-Internal now opens a random control port on 127.0.0.1 at start (commit `a10b74b`, branch `agent-control` of that repository).
- Agent 0.6.0 (branch `app-sessions`): finds PlayWin-Internal, attaches to an app opened by a person, leaves it running, locks jobs by app, new task `app.playwin.settings.read`. Details in `07-app-sessions.md`.
- Checked with a fake PlayWin on real Electron: closed, open, opened by hand, old build without a port, wrong password, agent process tree killed.
- Not checked: a signed-in PlayWin, an installed build with the new port, agent 0.6.0 as a package.
- Next: the user installs the new PlayWin build and runs the read task; then compare with the sheet and write settings.

## 2026-12-30: Google Sheets data sources (step 1)

- The customer wants PlayWin settings applied from a planned Google Sheet. Chosen approach: the Master reads the sheet, keeps a copy, a person approves it, then agents apply it. Agents never read the sheet. Work goes step by step; step 1 is the connection only.
- Added the **Data sources** page, the `sources` module, the `data_sources` table and the approved dependency `@googleapis/sheets`. Setup and behavior in `06-google-sheets.md`. Branch `google-sheet-source`.
- The key file is uploaded or replaced from the same page (user's request).
- Checked with a fake Google (tests and headless Edge).
- Verified with real Google: the user created the service account and added and synced a real sheet (3 rows).
- Test cleanup now retries when a PostgreSQL system process is connected to the test database (one full run failed on this).
- Open questions for the customer: meaning of `9/1/2025`, `800Đ No bet`, `x` in "Don't Bet when Game Commission", `x 10` in "Credit member", and whether sharing outside the organization is allowed.
- `npm install -w @opshub/master` crashes in npm 11.21 with the nested workspace; edit `package.json` and run `npm install` at the root instead.

## 2026-12-30: backend auto restart

- Added `npm run dev:server` (`apps/master/scripts/dev.js`), built on `tsc --watch` and `node --watch`; no new dependency. Details in `05-backend.md`, "Development mode".
- Checked with a temporary database on port 8099: an edit restarts the backend in about 2 seconds, a type error keeps the previous build running, and fixing it recovers.
- Fixed: `npm test` stopped a running `dev:server` because both used `dist/`; dev mode now builds to `dist-dev/`.

## 2026-12-30 (tiếp): đăng nhập và phân quyền

- Người dùng duyệt kế hoạch, bỏ phần xác thực 2 lớp. Bỏ hẳn `ADMIN_TOKEN`; mỗi người một tài khoản, 3 vai trò. Chi tiết ở `05-backend.md` mục "Đăng nhập và phân quyền". Không thêm thư viện. Nhánh `dang-nhap-phan-quyen`.
- Giao diện: trang đăng nhập mới, bắt đổi mật khẩu tạm, trang Người dùng, đổi mật khẩu ở Cài đặt, ẩn mục và nút không có quyền, hiện người giao job, người tạo lịch.
- Cần Node 24.7 trở lên.
- Kiểm: `npm test` 170/170 (thêm `test/auth.test.js`, có ma trận vai trò trên mọi API); chạy thử Edge ẩn đủ 3 vai trò với agent thật và `net.mac.read`, bản điện thoại, tiếng Anh, chế độ dev, Master khởi động lại.
- **Chưa kiểm chứng:** chạy sau HTTPS/proxy thật (`COOKIE_SECURE`, `TRUST_PROXY`).
- Lưu ý khi làm: `npm run build:web` ghi vào `apps/master/web/dist`, là thư mục Master đang chạy đọc trực tiếp; muốn thử giao diện mới khi Master của người dùng còn chạy thì build ra thư mục khác (`vite build --outDir`).

## 2026-12-30: chuyển BE sang NestJS + TypeORM + PostgreSQL

- Người dùng cho toàn quyền: tham khảo cấu trúc hệ thống thật (n8n, Immich, Twenty), viết lại BE, bắt đầu với dữ liệu sạch. Chi tiết ở `05-backend.md`. Nhánh `nestjs-postgresql`.
- Cài PostgreSQL 18.7 (bộ cài EnterpriseDB, đã kiểm chữ ký) trên máy này, chỉ nghe localhost; tài khoản `winfleet` và `winfleet_test`, mật khẩu ở `.env`; mật khẩu `postgres` ở `%APPDATA%\postgresql\pgpass.conf`.
- API, giao thức, agent và giao diện không đổi (chỉ thêm 2 câu lỗi). Thêm `npm run db:reset`.
- Lỗi thấy khi làm và đã sửa: "Thử lại" cập nhật trả trạng thái sau khi agent đã phản hồi; gửi nội dung quá lớn làm yêu cầu kế tiếp bị treo.
- Kiểm: toàn bộ test đạt trên PostgreSQL (thêm `test/postgres.test.js`: giao trùng, đua lịch, enroll trùng, rớt kết nối database); chạy thật Master + agent bằng `net.mac.read`, lịch hẹn, khởi động lại, 8 trang giao diện không lỗi console.
- **Chưa kiểm chứng:** PlayWin/Viva88/RunningWin2 qua BE mới (chỉ agent giả); Master trên Linux/VPS; chạy lâu ngày.

## 2026-12-28 (tiếp): lịch hẹn

- Người dùng yêu cầu đặt lịch giao việc; duyệt kế hoạch: một lần/hằng ngày/theo thứ, một agent mỗi lịch, mật khẩu lưu mã hóa trên Master, chờ mặc định 15 phút.
- Master: bảng `schedules`, cột `batches.schedule_id`, `schedules.js` (tính giờ, mã hóa), API, bộ hẹn giờ 1 giây. Giao diện: chọn Giao ngay/Đặt lịch ở Giao việc, trang Lịch hẹn, cảnh báo ở Tổng quan, biểu tượng lịch ở Lịch sử job.
- `npm test` 139/139 (thêm `test/schedules.test.js` 13 test). Giao diện kiểm bằng Edge ẩn trên Master tạm + agent giả: tạo, sửa giữ mật khẩu, tự chạy đến giờ, bị lỡ, bản điện thoại. Chưa chạy lịch với RunningWin2/PlayWin/Viva88 thật.
- Sửa múi giờ: bản đầu cố định giờ Việt Nam, nhưng máy Master đặt UTC+8 nên lịch người dùng hẹn bị trễ 1 giờ. Người dùng chọn theo giờ máy Master. Lúc khởi động Master tính lại lịch đã lưu (`realignSchedules`); giao diện hiện giờ máy Master. `npm test` 141/141.
- Tổng quan có thêm khung "Lịch hẹn" (tối đa 5 lịch, lịch đang bật và cần kiểm tra lên trước).
- Chưa có: một lịch cho nhiều agent, thứ tự bắt buộc giữa các việc, báo Telegram khi lỡ.

## 2026-12-28: tác vụ RunningWin2 (bản 0.5.0)

- Người dùng yêu cầu việc mới: đăng nhập RunningWin2 và lấy thông tin tài khoản. Tác vụ `app.runningwin2.account` trả mã tài khoản, ngày hết hạn, số ngày còn lại, phiên bản app.
- Khảo sát thật: `AppLauncher.exe` (đăng nhập, tự cập nhật) mở `RunningWin2.exe`; thông tin nằm ở tiêu đề cửa sổ chính và hộp Account Info (có nút Renew, không đụng). Ô mật khẩu trả chữ rõ khi đọc qua Windows, nên bridge không đọc ô bị che.
- Chạy thật đạt trên máy này (chạy thử + đăng nhập thật bằng tài khoản người dùng đưa, gọi thẳng handler): khoảng 30 giây, đóng sạch. Chưa chạy qua Master → agent; chưa thấy thật câu lỗi sai mật khẩu.
- `npm test` 126/126 (thêm `test/runningwin2-account.test.js` 11 test). Bản 0.5.0 chưa đóng gói/đẩy.

## 2026-12-24 (tiếp): bỏ comment trong code

- Người dùng không muốn có comment trong code. Đã xóa toàn bộ 465 comment trong 79 file JS/JSX (dùng bộ phân tích cú pháp oxc có sẵn trong rolldown để không đụng vào chuỗi/regex), 2 comment trong `index.css`, 3 dòng `rem` trong `Run-Agent.bat`.
- Quy tắc ghi vào CLAUDE.md: code mới không thêm comment.
- `npm test` 115/115 qua, `npm run build:web` thành công.

## 2026-12-24 (tiếp): agent tự kiểm sức khỏe máy (bản 0.4.0)

- Người dùng: các máy server cấu hình ngẫu nhiên, cần nhìn tổng quan các trường hợp ẩn, có vấn đề thì báo lỗi để người vào kiểm. Đã đề xuất 6 mục, người dùng duyệt kế hoạch chi tiết.
- **Lỗi nghiêm trọng phát hiện khi khảo sát**: agent gặp lỗi không bắt được thì Node thoát mã 1, bộ giám sát coi mã 1 là lỗi cấu hình nên **không chạy lại**: agent chết hẳn. Sửa: bắt `uncaughtException`/`unhandledRejection`, ghi `last-crash.json`, thoát **mã 4**. Bộ giám sát cũ (không tự cập nhật) cũng chạy lại mã 4, nên máy đã cài được sửa khi lên 0.4.0.
- `apps/agent/src/health.js`: đồng hồ, ổ đĩa, quyền ghi, `state.json`, phiên Windows (tasklist: số phiên + LogonUI cùng phiên), RAM, Windows, PlayWin/trình duyệt, sập gần đây. Gửi tin `health` khi kết quả đổi. `crash.js`: ghi/đọc/đánh dấu đã gửi lý do sập.
- Kiểm trước job (`preflight`): đĩa < 300 MB, không ghi được, việc `needsDesktop` ở phiên dịch vụ → `needs_human`. **Khác kế hoạch**: màn hình khóa chỉ cảnh báo, không chặn (CDP thường vẫn chạy khi khóa; chặn thì hỏng các server RDP đã ngắt kết nối). Ghi vào `docs/03-quyet-dinh.md` để đổi nếu thấy thật việc lỗi khi khóa.
- Lệch giờ: hạn job so theo giờ Master. `state.json` hỏng: giữ thành `state.corrupt-*.json`, báo Lỗi; ghi lỗi không làm sập agent.
- Bộ giám sát: ghi lý do thay khi agent treo/thoát mã lạ (agent báo thư mục danh tính qua IPC `data-dir`); sập 5 lần/10 phút thì nghỉ 5 phút. `Run-Agent.bat`: gợi ý theo mã thoát (không dùng `goto` vì file đuôi LF).
- Master: cột `health`, `last_crash`, `offline_alert`; tin `health`, `crash`; nhật ký `agent.health_error`/`health_ok`/`crash`/`offline_long` (chỉ khi chuyển trạng thái). Giao diện: `components/health.jsx` (nhãn "N lỗi máy"/"N cảnh báo", hộp thoại chi tiết, "chưa từng kết nối", "mất kết nối lâu"), thẻ Tổng quan "Máy cần kiểm tra", cảnh báo đỏ ở Giao việc; Nhật ký hiện tên agent thay vì `agent:<mã>`.
- `AGENT_VERSION` 0.4.0. `npm test` 115/115 (thêm `test/health.test.js` 17 test, 1 test bộ giám sát).
- Kiểm thật: Master tạm 8099 + 4 agent `run`: bình thường (không nhãn), lệch giờ +2 giờ bằng biến test (báo "nhanh 2.0 giờ", `net.mac.read` vẫn ok), `state.json` hỏng (giữ file, Lỗi đỏ), giả sập (thoát mã 4, lần chạy sau báo Master), 1 agent không chạy ("chưa từng kết nối"). Giao diện kiểm bằng Edge ẩn, không giao việc thật. Đã tắt và xóa hết.
- Chưa làm: đóng gói/đẩy 0.4.0; cảnh báo ra ngoài (Telegram); chỉnh ngưỡng trên giao diện.

## 2026-12-24: agent tự tìm trình duyệt (bản 0.3.2)

- Người dùng hỏi: giao PlayWin cho máy chưa cài PlayWin, hay giao Viva88 cho máy chưa có trình duyệt thì sao. PlayWin đã xử lý (0.3.1). Trình duyệt: thử thật thì agent không treo, nhưng trả `fail` với câu lỗi tiếng Anh của playwright, Master không biết trước, không thử Chrome. Người dùng chọn làm như PlayWin.
- `apps/agent/src/tasks/browser-locate.js`: cấu hình tay → Edge → Chrome, đúng các thư mục playwright-core tìm; phiên bản từ tên thư mục con (lấy số lớn nhất, Edge có thể có 2 thư mục khi chờ cập nhật).
- `web.viva88.credit`: không có trình duyệt thì `needs_human` (câu tiếng Việt), không mở gì; kết quả có `browser`, `browserVersion`.
- Master: `apps.browser` làm sạch (`cleanBrowserInfo`), **gộp** với dữ liệu cũ (`saveApps`) để tin chỉ có trình duyệt không xóa PlayWin. Giao diện: `components/apps.jsx` (đổi tên từ `playwin.jsx`), dòng trình duyệt ở trang Agent, cảnh báo ở Giao việc.
- `AGENT_VERSION` 0.3.2. `npm test` 97/97 (thêm `test/browser-locate.test.js`, test Viva88, test Master).
- Kiểm thật: máy này có Edge 159.0.4402.78 + Chrome 159; cấu hình `firefox` → `needs_human` ngay, không mở trình duyệt; Master tạm 8099 + 2 agent `run`: giao diện đúng (Edge ẩn, chặn giao việc thật).
- Git: người dùng xóa .git cũ; đã `git init` lại (nhánh `main`), 7 commit theo từng phần, remote `https://github.com/congpv36/WinFleet.git`. Push đầu bị 403 (thông tin đăng nhập không có quyền ghi), người dùng tự xử lý rồi đẩy được. Repo lúc tạo là công khai: đã khuyên chuyển Private.

## 2026-12-23 (tiếp 3): đổi tên hiển thị thành WinFleet

- Người dùng hỏi tên dự án nếu đặt lại; chọn **WinFleet** (đội máy Windows chạy PlayWin/RunningWin) và chỉ đổi tên hiển thị, giữ đường dẫn danh tính.
- Đổi: tiêu đề và sidebar giao diện ("WinFleet Master"), trang báo chưa build, tiêu đề cửa sổ agent và bộ giám sát ("WinFleet Agent | ..."), `Run-Agent.bat`, `HUONG-DAN.txt`, README, CLAUDE.md.
- Giữ: `%LOCALAPPDATA%\OpsHub\agent`, `@opshub/*`, `OPSHUB_*`, tên file zip/.update, thư mục `opshub-agent`, thư mục repo.
- Bộ giám sát (`launcher.mjs`) và `Run-Agent.bat` không tự cập nhật: máy đã cài vẫn thấy "OpsHub Agent" lúc agent chưa chạy; tiêu đề lúc agent chạy đổi theo bản agent mới.

## 2026-12-23 (tiếp 2): agent tự tìm PlayWin (bản 0.3.1)

- Người dùng muốn bỏ việc sửa `agent.config.json` khi PlayWin cài chỗ khác; duyệt kế hoạch (nhiều bản thì theo Registry + cảnh báo Master).
- Khảo sát PlayWin 1.6.2 trên máy: Registry gỡ cài đặt (`DisplayIcon`), shortcut Desktop/Start Menu, `ProductName` "PlayWin", không có chữ ký số.
- `apps/agent/src/tasks/playwin-locate.js`: cấu hình tay → Registry → shortcut → đang chạy → thư mục thường gặp; một lần PowerShell (script cố định, đường dẫn thêm qua biến môi trường). Lỗi gặp khi thử thật: PowerShell 5.1 không tìm được với đường dẫn có `*` kèm `-Recurse`, đã sửa bằng mở rộng thư mục trước.
- `app.playwin.login`: không thấy thì `needs_human`; kết quả có `exePath`, `exeSource`. Bỏ `DEFAULT_PLAYWIN_EXE`.
- Báo Master: khác kế hoạch một chút: không chặn `hello` (Master chỉ chờ 10 giây), tìm ở nền sau `welcome` rồi gửi tin `apps`; `hello` mang kết quả lần trước. Master: cột `agents.apps`, `cleanApps`, `agentView.playwin`. Giao diện: dòng PlayWin ở cột Máy, nhãn "Có N bản" / "Không thấy", cảnh báo ở Giao việc.
- `AGENT_VERSION` 0.3.1. `npm test` 89/89 (thêm `test/playwin-locate.test.js`, test Master + PlayWin; sửa test đầu-cuối tự cập nhật đọc `current.json` quá sớm).
- Kiểm thật: tìm ra `C:\PlayWin\PlayWin.exe` (registry, 1.6.2.0); bản chép tạm + shortcut tạm → 2 bản (đã xóa); Master tạm 8099 + 2 agent `run` thật: giao diện đúng (Edge ẩn); giao PlayWin dry-run tài khoản giả cho agent cấu hình sai → `needs_human`, không mở app.
- Chưa làm: đóng gói 0.3.1 và đẩy cho agent của người dùng.

## 2026-12-23 (tiếp): tên agent do Master đặt

- Người dùng muốn Master đặt tên agent; máy khách chỉ nhập mã enroll và dùng tên Master đã đặt.
- Master: `POST /api/enroll-tokens` bắt buộc `name` (400 `invalid_agent_name`), lưu vào `enroll_tokens.label`; trùng tên agent chưa thu hồi (không phân biệt hoa thường) thì 409 `agent_name_taken`. Lúc enroll: kiểm mã còn hiệu lực trước (401), rồi kiểm trùng tên (409, mã không bị dùng mất), tên trên mã thắng tên agent gửi lên; trả `name` cho agent.
- Agent: `start` (bản zip) chỉ hỏi mã enroll, in "Đã đăng ký với tên ... do Master đặt"; `enroll` bỏ `--name` khỏi hướng dẫn (vẫn gửi tên máy Windows cho Master cũ).
- Giao diện: Thêm agent có 2 bước: nhập tên → Tạo mã → hiện mã + hướng dẫn bản zip. Lệnh npm không còn `--name`.
- `npm test` 77/77 (thêm test tên bắt buộc/trùng/không đổi được; sửa test start + bộ giám sát không còn hỏi tên). Kiểm giao diện bằng Edge ẩn với Master tạm cổng 8099.
- Bản zip 0.2.0 đã tạo trước đó vẫn hỏi tên máy nhưng Master bỏ qua tên đó; cần đóng gói lại để agent không hỏi tên.

## 2026-12-23: hộp thoại "Thêm agent" hợp với bản zip

- Người dùng tự làm tay theo hướng dẫn (đóng gói, chạy Master, chạy bản zip) và không tìm thấy mã enroll: hộp thoại cũ chỉ hiện mã lẫn trong lệnh `npm run agent -- enroll …`.
- Sửa `EnrollDialog.jsx`: mã enroll hiện riêng một ô, có nút Sao chép và giờ hết hạn; 4 bước cho bản zip (giải nén, bấm đúp `Run-Agent.bat`, dán mã + nhập tên máy, thấy Online); lệnh `npm` thu vào mục "Cách khác: chạy từ thư mục dự án" (đóng sẵn). Thêm khóa `enroll.*` vào cả `vi.js` và `en.js`.
- `npm test` 76/76. Kiểm bằng Edge ẩn với Master tạm (cổng 8099, dữ liệu tạm): mã hiện riêng, lệnh npm dùng cùng mã, bản điện thoại không tràn.
- Người dùng đã thử bản zip (agent CONG-TEST-01), rồi yêu cầu **xóa sạch, xóa hẳn không sao lưu** để mô phỏng lại từ đầu: đã xóa `release/`, `data/` (khóa Master, 6 agent gồm SRV-01, 18 job, mẫu, nhật ký), `agent-data/` (SRV-01), `Desktop\opshub-agent`, `%LOCALAPPDATA%\OpsHub`. Lần chạy Master tới sẽ sinh khóa mới, không có agent nào.

## 2026-12-22 (tiếp 3): dòng trạng thái trên cửa sổ agent

- Người dùng hỏi agent có giao diện không (không: chỉ cửa sổ terminal, mọi theo dõi ở giao diện Master) và chọn làm **dòng trạng thái tóm tắt**.
- Đặt ở **thanh tiêu đề cửa sổ**, không ghim trong vùng log (ghim dễ vỡ khi log cuộn, đổi cỡ cửa sổ, lúc hỏi mã enroll). Nội dung: tên máy trên Master, kết nối (đang nối / đã nối / mất kết nối, đang nối lại lần N / bị thu hồi / sai danh tính / trùng danh tính), việc đang chạy (+ số chờ) hoặc trạng thái cập nhật, việc cuối + kết quả + giờ, phiên bản.
- Code: `apps/agent/src/status.js`; `createAgent` có `onStatus`; Master gửi thêm `name` trong `welcome` (agent cũ bỏ qua); bộ giám sát đặt tiêu đề khi chạy lại/quay lui/dừng.
- `npm test` 76/76 (thêm `test/agent-status.test.js`). Thử thật: gói 0.2.9 (thư mục tạm), agent thử TT-TEST trong cửa sổ `Run-Agent.bat` thật: tiêu đề "OpsHub Agent | TT-TEST | Đã nối Master | Rảnh | v0.2.9", giao `net.mac.read` thì thêm "Việc cuối: net.mac.read xong lúc …", thu hồi thì "BỊ THU HỒI: cần đăng ký lại". Đã đóng cửa sổ, TT-TEST đã thu hồi. SRV-01 không bị đụng.

## 2026-12-22 (tiếp 2): ghi chú bản phát hành, tự dọn bản cũ trên Master

- Người dùng hỏi file cập nhật tải lên Master lưu ở đâu, và tải nhiều bản trong ngày thì có giữ hết không. Trước đây: giữ hết, chỉ xóa tay. Tư vấn 4 cách (giữ hết / giữ N bản / xóa theo ngày / chỉ giữ bản mới nhất); người dùng chọn **giữ N bản** và thêm **ghi chú bản phát hành**.
- Code mới:
  - Master: mỗi lần tải bản mới, tự xóa bản cũ, trừ `RELEASE_KEEP` (mặc định 5) bản mới nhất và bản mà agent chưa thu hồi còn dùng (đang chạy, kể cả offline; hoặc là đích cập nhật chưa xong, kể cả lỗi chờ Thử lại). Ghi nhật ký `release.prune` (người làm: system). Cột `releases.note`; `POST /api/releases?note=` (ưu tiên) hoặc ghi chú trong dòng mô tả của file; `PUT /api/releases/:v/note` để sửa (nhật ký `release.note`). Ghi chú không nằm trong phần được ký.
  - Đóng gói: `npm run pack:agent -- --note "..."` (tối đa 500 ký tự).
  - Giao diện trang Cập nhật: ô ghi chú (tự điền từ `--note` khi chọn file), ghi chú hiện dưới số phiên bản, nút bút chì để sửa, hộp xác nhận cập nhật hiện ghi chú, dòng "Master tự giữ N bản…".
- `npm test` 74/74. Kiểm giao diện bằng Edge ẩn với bản giả 0.0.1 (tải lên, tự điền ghi chú, sửa ghi chú, điện thoại không tràn, không lỗi console); đã xóa bản giả.

## 2026-12-22 (tiếp): tự cập nhật agent

- Người dùng hỏi cách triển khai bản agent mới cho các server rải rác, và agent treo thì sao. Kế hoạch đã duyệt; chốt: **ký bằng khóa của Master**, **quản trị viên chọn agent trên giao diện**, **agent có job thì ngừng nhận job mới, chờ xong rồi mới cập nhật**.
- Code mới:
  - shared: `signRelease`/`verifyRelease` (tách miền), `compareVersions`, trạng thái cập nhật, `EXIT_UPDATE = 10`.
  - Master: bảng `releases`, cột cập nhật ở `agents`; API tải lên/chỉ định/hủy/thử lại/xóa bản, cho agent tải bản (xác thực bằng secret, chỉ bản đích). Agent đang cập nhật bị coi là bận. Đã thất bại thì giữ lý do lỗi đầu tiên.
  - Agent: `updater.js`, `launcher/launcher.mjs` (bộ giám sát: đổi bản, chạy thử, quay lui, canh treo, chạy lại có giãn cách). Nhịp "còn sống" gửi từ lúc khởi động (kể cả lúc chờ nhập mã enroll).
  - Đóng gói theo bố cục mới (`launcher/`, `versions/<v>/`, `current.json`), thêm file `.update`, tham số `--version`. `AGENT_VERSION` lên 0.2.0.
  - Giao diện: trang **Cập nhật** (tải lên, danh sách bản, chọn agent, hủy/thử lại), trang Agent có nhãn "Bản cũ: cập nhật" và trạng thái "Đang cập nhật". Sửa lỗi cũ: bảng có chữ `sr-only` làm trang Agent tràn ngang trên điện thoại.
- `npm test` 73/73 (thêm `test/update.test.js`: 16 test, có bộ giám sát với tiến trình con giả và đầu-cuối gói thật 3.0.0 tự lên 3.0.1).
- Thử thật trên máy này (agent thử UPD-TEST, danh tính ở thư mục tạm): gói 0.2.0 có `node.exe`, chạy `Run-Agent.bat`, đăng ký; tải 0.2.1 lên **qua giao diện** (Edge ẩn), chọn UPD-TEST, cập nhật: chờ việc → tải → đã lên 0.2.1 trong khoảng 1 giây, cửa sổ tự chạy bản mới; `net.mac.read` ok. Bản 0.2.2 cố ý lỗi (chỉ trong thư mục tạm): chết 3 lần → quay về 0.2.1, ghi `bad-versions.json`, Master hiện lỗi. SRV-01 (lệnh `run`, 0.1.0) bị bỏ qua với lý do "chạy bằng lệnh run", vẫn chạy bình thường. Đã dừng và thu hồi UPD-TEST.
- Agent 0.1.0 đang cài phải cài tay bản 0.2.0 một lần (chưa có bộ giám sát). Chưa thử trên server khác.

## 2026-12-22: đóng gói agent thành zip, bấm đúp Run-Agent.bat là chạy

- Trao đổi với người dùng: cấu trúc dự án, công nghệ, chưa dùng AI, Master có backend, vì sao SQLite (giai đoạn thử, sau PostgreSQL). Các server chạy PlayWin **nằm rải rác nhiều nơi** nên Master sau này cần VPS (địa chỉ công khai 24/7) và phải làm TLS + siết đăng nhập trước khi mở ra Internet. Máy này: có IP công khai, tường lửa chưa mở cổng 8080, ProtonVPN đang bật (có thể làm lệch đường trả về); chưa mở tường lửa, chờ người dùng đưa IP server kia.
- Người dùng muốn tách agent thành gói riêng, bấm một file là chạy. Chốt (kế hoạch đã duyệt): vẫn một repo, đóng gói bằng `npm run pack:agent`; kèm `node.exe`; tên file `Run-Agent.bat`.
- Code mới: `scripts/pack-agent.js` (chép theo whitelist, chặn file danh tính/dữ liệu, nén bằng tar.exe của Windows), `apps/agent/pack/` (Run-Agent.bat, HUONG-DAN.txt), lệnh `start` (`apps/agent/src/start.js`: đọc agent.config.json, lần đầu hỏi mã enroll + tên, sai mã hỏi lại tối đa 3 lần), khóa chống chạy hai agent (`lock.js`, áp dụng cả `run`), câu giải thích khi bị thu hồi/sai/trùng danh tính. Master: mã enroll ngắn/sai định dạng báo "Mã enroll sai (thiếu hoặc quá ngắn)" thay vì "Thiếu token".
- `npm test` 56/56 (thêm 8 test trong `test/agent-pack.test.js`, có test giải nén zip rồi chạy `start` thật với Master trong test).
- Thử thật trên máy này: gói đầy đủ 40,4 MB; giải nén, chạy `Run-Agent.bat` → hỏi mã, đăng ký PACK-TEST, nối Master; giao `net.mac.read` → ok; bấm lần hai → "Agent đang chạy rồi"; thu hồi PACK-TEST → agent in câu hướng dẫn đăng ký lại; đã dừng. SRV-01 không bị ảnh hưởng.
- Chưa thử trên server khác (cần mở tường lửa cổng 8080 cho IP server đó, chờ người dùng).
- Theo yêu cầu: địa chỉ Master ghi sẵn trong `pack.config.json` (gitignore; mẫu `pack.config.example.json`), giờ chỉ cần `npm run pack:agent`; `--master` vẫn ưu tiên; còn `IP_MASTER` thì báo lỗi. `npm test` 57/57.

## 2026-12-21 (tối): làm rõ nút Thu hồi agent

- Người dùng bấm **Thu hồi** (tưởng là ngắt tạm) nên SRV-01 không nối lại được (mã 4007). Đã enroll lại máy này thành SRV-01 mới (`2db97452…`); dòng SRV-01 cũ (`edc776d4…`) giữ trạng thái đã thu hồi.
- Giải thích: thu hồi để loại vĩnh viễn một máy (bỏ máy, cài lại, nghi lộ `agent.json`, vì file đó đủ để nhận job kèm mật khẩu); MAC/IP đổi hằng ngày nên không chặn theo IP được.
- Sửa giao diện: Thu hồi chuyển vào menu ⋯ của từng dòng (kèm Sao chép mã agent); hộp xác nhận ghi rõ "không hoàn tác được" và cách tạm ngắt (Ctrl+C); hộp xác nhận nguy hiểm focus sẵn ở **Hủy** (Enter không thực hiện); agent đã thu hồi mặc định ẩn, có ô "Hiện agent đã thu hồi (n)". Component mới `components/ui/Menu.jsx` (tự viết: Esc, bấm ngoài, ↑ ↓).
- `npm test` 48/48; kiểm Edge ẩn 14/14 (chặn mọi yêu cầu thu hồi, chỉ bấm Hủy).
- Trang Giao việc 3 bước làm trước đó trong phiên **đã bị bỏ khỏi thư mục làm việc** (khôi phục về bản commit lúc 18:08, không phải do Claude); chờ người dùng quyết định có làm lại không.

## 2026-12-21 (tối): bỏ ô Chạy thử, thêm tiếng Anh cho giao diện

- Người dùng yêu cầu bỏ phần "Chạy thử (chỉ mở app, không đăng nhập)" và thêm tiếng Anh/tiếng Việt cho Master.
- Bỏ ô Chạy thử khỏi giao diện (thẻ việc, mẫu, tham số gửi đi). Agent và API **vẫn giữ** `dryRun` vì nguyên tắc 6; job cũ có dryRun vẫn hiển thị đúng.
- Đa ngôn ngữ tự viết (không thêm thư viện): `src/i18n` (vi.js, en.js, I18nProvider/useI18n), nút VI | EN ở sidebar và trang đăng nhập, nhớ trong localStorage, đổi `<html lang>`. Ngày giờ/số theo ngôn ngữ (vi-VN / en-GB). Tên tác vụ, trạng thái, nhật ký audit đều dịch; lỗi API tiếng Anh dịch theo mã lỗi.
- Test thêm 2 (hai từ điển đủ khóa như nhau, cùng biến chèn; mọi khóa dùng trong code có trong từ điển); `npm test` 48/48.
- Người dùng quên cách đăng nhập Master: chỉ có ô admin token (giá trị `ADMIN_TOKEN` lúc chạy Master), không có tên đăng nhập.
- Người dùng không thấy chỗ đổi ngôn ngữ (nút VI | EN nhỏ ở cuối sidebar): thêm trang **Cài đặt** trong menu, chọn ngôn ngữ (Tiếng Việt / English) và giao diện (Sáng / Tối / Theo hệ điều hành), lưu trên trình duyệt. Kiểm Edge ẩn 7/7.
- Theo yêu cầu: tắt rồi bật lại Master (chế độ dev) và agent SRV-01. Commit `3769902`.
- Kiểm Edge ẩn: không còn ô Chạy thử; giao PlayWin/Viva88 bị **chặn trong trình duyệt** để kiểm nội dung gửi đi (không có dryRun) mà không đăng nhập thật; giao thật chỉ `net.mac.read` (thành công); chuyển EN đủ 5 trang, nhớ sau khi tải lại, chuyển về VI; không lỗi console.

## 2026-12-21 (tối): làm lại giao diện Master bằng React + Vite + Tailwind

- Người dùng yêu cầu thiết kế lại giao diện theo chuẩn UI/UX hiện đại bằng React, Vite, Tailwind. Chốt: sidebar nhiều trang, sáng + tối, thêm `lucide-react`; không router, không UI kit.
- Workspace mới `apps/master/web` (React 19, Vite 8, Tailwind 4): trang Tổng quan, Agent (hộp Thêm agent có lệnh enroll + nút sao chép), Giao việc (thẻ việc, chọn agent dạng danh sách, lỗi ngay trên ô), Lịch sử job (lọc, tìm, ngăn chi tiết, Làm mới có hộp xác nhận), Nhật ký (audit). Toast, hộp xác nhận, khung xương khi tải, băng mất kết nối, Esc đóng hộp, bản điện thoại có menu ngăn kéo. Bỏ `apps/master/public`.
- Master phục vụ `apps/master/web/dist` (tùy chọn `webDir`), đường dẫn trang lạ trả `index.html`, file trong `assets/` cache lâu dài, chưa build thì trả trang hướng dẫn 503. CSP giữ nguyên. `npm run master` tự build (`premaster`).
- Test mới `test/web-ui.test.js` (6 test: phục vụ file, CSP, SPA, chặn đọc ngoài thư mục, chưa build, cấm innerHTML); `npm test` 46/46.
- Kiểm bằng Edge ẩn: chụp 5 trang sáng/tối/điện thoại (không lỗi console); kiểm chức năng 19/19 (giao đợt chạy thử PlayWin + Viva88 tài khoản giả trên SRV-01, Bận rồi Rảnh, chi tiết job ẩn mật khẩu, Làm mới chỉ mở hộp xác nhận rồi Hủy, không xóa lịch sử của người dùng). Bắt được và sửa lỗi trang trắng khi đổi sáng/tối (effect trả về boolean).
- Commit `10d9284`. Còn lại: chờ người dùng dùng thử giao diện mới và góp ý.

## 2026-12-21 (tối): giao việc theo đợt cho agent rảnh, chạy song song, nút Làm mới

- Người dùng yêu cầu: thay vì nút tác vụ giống nhau trên từng agent, soạn trình tự công việc rồi chọn một agent online đang rảnh để giao; việc chạy song song (ví dụ mở app và vào web cùng lúc); bảng lịch sử có nút làm mới. Chốt: mọi việc trong đợt song song (cùng loại thì lần lượt), mẫu lưu trên Master không kèm mật khẩu, "Làm mới" xóa hẳn job đã kết thúc.
- Master: bảng `workflows`, `batches`, cột `jobs.batch_id` (tự thêm vào DB cũ); agent có `idle`/`activeJobs`; API mẫu công việc, `POST /api/batches`, `POST /api/jobs/clear` (ghi audit).
- Agent: bỏ hàng đợi lần lượt, thay bằng bộ lập lịch song song (tối đa 4, cùng loại không chồng nhau).
- Giao diện: khu "Giao việc" (mẫu, danh sách việc, chọn agent rảnh), bảng agent hiện Rảnh/Bận (n việc) và chỉ còn nút Thu hồi, bảng job có cột Đợt và nút Làm mới. Bỏ form đăng nhập riêng.
- Test mới `test/batch.test.js` (6 test); `npm test` 40/40. Commit `92fc1cf`.
- Chạy thật trên máy này, giao đợt **chạy thử** (tài khoản giả) PlayWin + Viva88 cho SRV-01 qua giao diện (Edge ẩn): hai việc chạy chồng thời gian, SRV-01 Bận (2 việc) rồi về Rảnh, lúc bận API trả 409, Làm mới xóa sạch lịch sử, có audit `jobs.clear`. Không còn PlayWin/Edge sót. Lưu ý: lịch sử job cũ trên Master máy này đã bị xóa khi thử nút Làm mới.
- Chưa làm: giao một đợt cho nhiều agent cùng lúc (canary), việc có thứ tự bắt buộc (việc sau chờ việc trước). Làm khi người dùng yêu cầu.

## 2026-12-21 (tối): tác vụ Viva88 lấy credit (`web.viva88.credit`)

- Người dùng yêu cầu: vào https://www.viva88.net/, đăng nhập tài khoản được cung cấp (không ghi vào repo), lấy credit, đăng xuất.
- Khảo sát bằng Edge (playwright-core, hồ sơ tạm): popup "Cảnh giác" và cookie; nút "Đăng nhập" trên thanh mở hộp `#username`/`#password` + nút gửi rộng ~350px; đăng nhập xong sang `d.viva88.net`, khối `.c-side-account__row` có "Hạn mức còn lại" và "Số dư"; nút `.c-btn` "Đăng Xuất" đưa về `www.viva88.net/b/vn?fromMode=3`. Không có captcha lúc khảo sát. Đã đóng Edge, xóa ảnh và hồ sơ tạm.
- Thêm `web.viva88.credit` (handler `viva88-credit.js` + driver `viva88-driver.js`), tách `validateLoginParams` dùng chung, giao diện dùng chung form đăng nhập cho PlayWin/Viva88 (lưu username/password riêng từng tác vụ). Test trang giả `test/viva88-credit.test.js`; `npm test` 34/34.
- Lần chạy thật đầu bị lỗi: ô `#username` luôn "hiển thị" dù hộp đăng nhập chưa mở nên không bấm mở hộp, nút gửi bị che. Sửa: luôn mở hộp và kiểm nút gửi nằm trên cùng (`elementFromPoint`). Thông báo lỗi giờ chỉ giữ dòng đầu (bỏ nhật ký Playwright).
- Chạy thật qua Master sau khi sửa: dry-run `ok`; chạy thật `ok` (~15 giây): hạn mức còn lại UT 1,000, số dư UT 0, đã xác minh đăng xuất; không còn Edge sót; mật khẩu không có trong DB Master và `state.json`.
- Người dùng yêu cầu đổi trang sang **`https://www.viva88.net/b/en`** (tiếng Anh). Khảo sát chỉ-đọc: cùng cấu trúc, nút "Login", popup "OK". Driver nhận nhãn cả hai thứ tiếng (bảng `LABEL`). Chạy thật qua Master: `ok` (~12 giây), "Bet Credit" UT 1,000, "Cash Balance" UT 0, đăng xuất đã xác minh.
- **Chưa kiểm chứng:** câu báo lỗi khi sai mật khẩu, captcha, chạy ẩn (headless).
- Commit `bd1cab2`. Cuối phiên: Master chạy chế độ dev (cổng 8080), agent SRV-01 chạy bằng terminal với bản có `web.viva88.credit`; cả hai là tiến trình nền của phiên Claude (tắt theo phiên).
- Việc dở dang: PlayWin vẫn chờ tài khoản đăng nhập được để chỉnh nhánh thành công; Viva88 chưa thấy thật nhánh sai mật khẩu/captcha.

## 2026-12-21 (cuối chiều): tự đăng nhập Master, lưu mật khẩu trên form, đóng PlayWin sau khi đăng nhập

Commit: `5fbde79` (tác vụ PlayWin + chế độ dev), `2d50b5d` (ô lưu username/password). `npm test` 24/24 qua.
Cuối phiên: Master chạy với `OPSHUB_DEV_AUTOLOGIN=1` (admin token dev tạm), `PORT=8080`, agent SRV-01 chạy bằng terminal, cả hai là tiến trình nền của phiên Claude (tắt theo phiên).

- Người dùng muốn mở giao diện là vào luôn. Thêm `OPSHUB_DEV_AUTOLOGIN=1` (mặc định tắt): `GET /api/dev-login` trả admin token chỉ khi kết nối từ loopback và Host là localhost/127.0.0.1 (chặn DNS rebinding); giao diện tự gọi khi chưa có token. Test `test/dev-login.test.js`; `npm test` 24/24. Đã kiểm: localhost vào được, gọi qua IP ngoài bị 403.
- Đổi token/tắt chế độ dev khi dùng thật: người dùng nói "tính sau".
- Form "Đăng nhập PlayWin" có ô **Lưu username/password**: lưu ở `localStorage` trình duyệt (không lưu trên Master), tự điền lần sau, bỏ tích là xóa. Đã kiểm bằng Edge headless (8/8 điểm đạt, gửi ở chế độ chạy thử với tài khoản giả).
- `app.playwin.login`: theo yêu cầu người dùng, đăng nhập thành công thì chờ giao diện chính (tối đa 10 giây) rồi **đóng app** (trước đây để mở). Cổng debug vì vậy không còn mở sau tác vụ.

## 2026-12-21 (chiều): tác vụ mở và đăng nhập PlayWin (`app.playwin.login`)

- Khảo sát PlayWin 1.6.2 (`C:\PlayWin\PlayWin.exe`): là app **Electron** (Chromium 120); nhận `--remote-debugging-port`. Màn hình đăng nhập `index.html#login`: `input[type=text]` (Username), `input[type=password]` (Password), nút "Login", "Remember me" đang bật và điền sẵn tài khoản đã lưu.
- **Sự cố khảo sát:** script khảo sát đầu tiên đọc cả giá trị ô mật khẩu đã lưu (một tài khoản khác đã lưu sẵn). Không ghi lại ở đâu; đã báo người dùng, các script sau không đọc giá trị ô mật khẩu. Khi cổng debug mở, chương trình khác trên máy cũng đọc được.
- Đăng nhập thử (người dùng cho phép) với tài khoản thử người dùng đưa: cả mật khẩu sai lẫn mật khẩu người dùng đưa đều bị báo `Invalid credentials.` → biết dấu hiệu thất bại; **chưa thấy màn hình thành công**. "Remember me" bật nên ô lưu sẵn có thể đã đổi thành tài khoản thử đó.
- Thêm tác vụ `app.playwin.login` (người dùng yêu cầu viết ngay, chỉnh sau khi có tài khoản đúng): `TASK_CATALOG` + `secretParams`/`splitSecretParams`; handler `playwin-login.js` + driver `playwin-driver.js` (playwright-core 1.66.1, khóa bản); Master giữ mật khẩu trong bộ nhớ, DB chỉ `***`; giao diện có nút "Đăng nhập PlayWin" và form. Test PlayWin giả `test/playwin-login.test.js`. `npm test` 22/22 qua.
- Chạy thật qua Master trên SRV-01: dry-run `ok` (thấy form, đóng app); đăng nhập bằng tài khoản thử → `fail` "Đăng nhập thất bại: Invalid credentials." (~7 giây), app được đóng; không tìm thấy mật khẩu trong DB Master và `state.json` agent.
- **Chưa kiểm chứng:** nhánh thành công (đang phỏng đoán: rời `#login`, trang đăng nhập đóng, hoặc có cửa sổ mới). Đóng app hiện mất ~5 giây (đóng nhẹ chưa ăn, phải đóng cưỡng bức) — xem lại khi rảnh.
- Việc tiếp theo: người dùng đưa tài khoản PlayWin đúng → chạy thử, chỉnh nhận biết thành công.

## 2026-12-21 (chiều): thử Windows Service rồi bỏ

- Đã làm và thử agent chạy như Windows Service (WinSW, LocalSystem): cài, dừng/chạy, tự chạy lại, gỡ đều được.
- **Người dùng không muốn**: agent chỉ chạy khi có lệnh `npm run agent -- run`. Đã gỡ service, xóa `C:\ProgramData\OpsHub`, bỏ script và thay đổi code/tài liệu liên quan (về lại commit `66d75ea`). Trạng thái agent (`state.json`, có kết quả job chạy lúc dùng service) đã chép về `agent-data` trong dự án, giữ nguyên agentId SRV-01. `npm test` 11/11 qua.
- **Quyết định mới**: không chạy agent như service; hoãn tính năng đổi MAC cho tới khi người dùng yêu cầu. Ghi vào `03-quyet-dinh.md`, `04-lo-trinh.md`, CLAUDE.md.

## 2026-12-21: chạy lần đầu trên Windows (Claude Code)

- Máy: Windows Server 2022 Standard (10.0.20348), Node.js 26.15.1. `npm install` rồi `npm test`: 11/11 qua.
- Chạy Master (cổng 8080, admin token dev) và Agent **trên cùng một máy**. Tạo mã enroll qua `POST /api/enroll-tokens`, enroll agent `SRV-01` (agentId `edc776d4-…`), `run` kết nối được, agent hiện online.
- Gửi job `net.mac.read` cho SRV-01: trạng thái `ok`, đọc đúng card "Ethernet 2" (MAC, 2 IPv4). `os.networkInterfaces()` chạy tốt trên Windows.
- Đánh giá thư viện [agent-desktop](https://github.com/vercel-labs/agent-desktop) (vercel-labs): chỉ hợp cho phần UI Automation của RunningWin/PlayWin (nếu cấu hình không nằm trong file/registry), không dùng cho web nhà cái. Ghi thành ứng viên cùng FlaUI trong `03-quyet-dinh.md`, kèm ràng buộc (bọc trong handler cố định, không để AI điều khiển, khóa phiên bản). Chưa cài, chưa thêm phụ thuộc.
- **Chưa kiểm chứng:** Master và Agent trên hai máy khác nhau qua mạng thật; Windows Service; khởi động lại máy; đổi MAC thật.
- Việc tiếp theo: bước 2 trong `04-lo-trinh.md` (chạy agent như Windows Service). Nên thử thêm Master và Agent ở hai máy khác nhau.

## 2026-12-18: phân tích và giai đoạn 0 (làm trên claude.ai)

- Phân tích file Excel "CHI TIẾT TÁC VỤ" (17 sheet, 14 tác vụ SRS). Kết quả ở `01-phan-tich-tac-vu.md`.
- Thiết kế kiến trúc Master – Agent (`02-kien-truc.md`), quyết định mặc định (`03-quyet-dinh.md`), lộ trình (`04-lo-trinh.md`). Bản gốc là tài liệu "Giải pháp kiến trúc Master – Agent" trên claude.ai.
- Hiện thực giai đoạn 0 bằng Node.js: giao thức, ký job Ed25519, enroll bằng mã dùng một lần, WebSocket, hàng đợi job, store-and-forward, giao diện web, tác vụ `net.mac.read`.
- Kiểm chứng: `npm test` 11/11 qua; chạy thật Master và Agent bằng hai tiến trình riêng trên Linux; Master khởi động lại thì agent tự nối lại; giao diện kiểm tra bằng Chrome.
- **Chưa kiểm chứng:** Windows, Windows Service, đổi MAC thật, RunningWin/PlayWin, web nhà cái.
- Việc tiếp theo: xem "Việc tiếp theo" trong `04-lo-trinh.md`, bước 1.
