# WinFleet (tên cũ OpsHub): hướng dẫn cho Claude

Trả lời người dùng bằng **tiếng Việt**. Những gì làm trong dự án dùng **tiếng Anh** (2026-12-30, người dùng yêu cầu): tên nhánh, commit message, PR, tên file, tên trong code, tên test, tài liệu viết mới. Không tự dịch lại phần cũ. Giao diện giữ hai ngôn ngữ VI/EN.

**Không viết comment trong code** (2026-12-24, người dùng yêu cầu; đã xóa hết comment cũ trong JS/JSX/CSS/.bat). Code mới cũng không thêm comment; giải thích đặt trong tài liệu `docs/` hoặc câu trả lời.

## Dự án là gì

Nền tảng **Master – Agent** bằng Node.js để tự động hóa vận hành một đội server Windows chạy phần mềm RunningWin/PlayWin cho nhiều hệ thống nhà cái.
- **Master**: máy chủ trung tâm có giao diện web, giữ lịch, luật, dữ liệu, điều phối.
- **Agent**: dịch vụ nhỏ cài trên từng máy khách, chủ động nối ra Master, chỉ chạy các tác vụ trong whitelist.
- Nguồn yêu cầu là file Excel "CHI TIẾT TÁC VỤ" gồm 14 tác vụ SRS-01 đến SRS-14. Đã phân tích xong, xem `docs/01-phan-tich-tac-vu.md`.

## Trạng thái hiện tại (cập nhật mục này sau mỗi giai đoạn)

- **Tên hiển thị là WinFleet** (2026-12-23, người dùng chọn): giao diện "WinFleet Master", cửa sổ agent "WinFleet Agent | ...". **Không đổi** tên kỹ thuật: `%LOCALAPPDATA%\OpsHub\agent` (đổi là agent đã cài mất danh tính), `@opshub/*`, `OPSHUB_*`, tên file zip/.update, thư mục `opshub-agent`. Chữ mới trên giao diện/tài liệu dùng "WinFleet".

- **Giai đoạn 0 đã xong**: khung Master/Agent/giao diện + tác vụ chỉ-đọc `net.mac.read`. `npm test` có 11 test, đều qua.
- **Đã chạy trên Windows Server 2022** (2026-12-21): Master và Agent cùng một máy, enroll `SRV-01`, `net.mac.read` trả kết quả đúng. Chưa thử Master và Agent ở hai máy khác nhau.
- **Agent chỉ chạy khi có lệnh `npm run agent -- run` trên terminal.** Người dùng không muốn chạy agent như Windows Service (đã thử rồi bỏ, 2026-12-21). Không đề xuất lại nếu người dùng không hỏi. Bản zip cho máy khách cũng vậy: bấm đúp `Run-Agent.bat`, cửa sổ mở thì chạy, đóng thì dừng.
- **Chưa làm tính năng đổi MAC** (`net.mac.set`, cấp phát MAC). Người dùng sẽ báo khi cần; không tự làm hay đề xuất làm trước.
- **Tác vụ `app.playwin.login`** (mở + đăng nhập PlayWin; PlayWin là app Electron, điều khiển qua CDP bằng playwright-core): dry-run và nhánh thất bại đã chạy thật trên máy này; nhánh thành công là **phỏng đoán**, chờ người dùng đưa tài khoản đúng để chỉnh. Thành công thì chờ giao diện chính rồi **đóng app** (người dùng yêu cầu); mọi trường hợp agent đều đóng app nó mở. Mật khẩu là tham số bí mật (`secretParams`): Master chỉ giữ trong bộ nhớ. Form trên giao diện có ô "Lưu username/password" (lưu ở `localStorage` trình duyệt, không lưu trên Master).
- **Tác vụ `web.viva88.credit`** (đăng nhập https://www.viva88.net/b/en bằng Edge qua playwright-core, đọc "Bet Credit"/"Cash Balance" (bản tiếng Việt: "Hạn mức còn lại"/"Số dư"), đăng xuất có xác minh, đóng trình duyệt): đã chạy thật đạt trên máy này. Nhánh sai mật khẩu/captcha chưa thấy thật. Ô nhập username/password của các tác vụ đăng nhập trên khu Giao việc cấu hình ở `LOGIN_TASKS` trong `apps/master/web/src/lib/tasks.js`.
- **Chế độ dev `OPSHUB_DEV_AUTOLOGIN=1`**: mở giao diện trên chính máy Master là tự đăng nhập (mặc định tắt). Vào bằng tài khoản quản trị đầu tiên. Tắt khi dùng thật: người dùng nói "tính sau".
- **Giao việc theo đợt** (2026-12-21): khu "Giao việc" trên giao diện soạn danh sách việc, lưu được thành mẫu trên Master (không lưu mật khẩu), giao cho **một agent rảnh** (`POST /api/batches`, agent bận/offline trả 409). Agent chạy song song tối đa 4 job, cùng loại thì lần lượt (`apps/agent/src/agent.js`). Nút "Làm mới" xóa hẳn job đã kết thúc (`POST /api/jobs/clear`). Đã kiểm thật bằng chạy thử PlayWin + Viva88 trên SRV-01.
- **Giao diện Master làm lại bằng React + Vite + Tailwind** (2026-12-21): nguồn `apps/master/web/`, 7 trang sidebar (Tổng quan, Agent, Giao việc, Lịch sử job, Cập nhật, Nhật ký, Cài đặt), sáng/tối, bản điện thoại. `npm run master` tự build (`premaster`); `dist/` không commit. Đã kiểm bằng Edge ẩn (chạy thử, tài khoản giả).
- **Giao diện có tiếng Việt / English** (2026-12-21), chọn ở trang **Cài đặt** (cùng Sáng/Tối/Theo hệ điều hành) hoặc nút VI | EN ở sidebar: từ điển `apps/master/web/src/i18n/vi.js` và `en.js`, dùng `useI18n()` (`t`, `fmt`, `taskTitle`, `errMsg`). Thêm chữ mới trên giao diện phải thêm khóa vào **cả hai** file (test kiểm). **Đã bỏ ô "Chạy thử" khỏi giao diện** theo yêu cầu người dùng: giao từ giao diện là chạy thật; agent/API vẫn giữ `dryRun`. Vì vậy khi tự kiểm giao diện, **không giao PlayWin/Viva88 thật**: chặn yêu cầu trong trình duyệt hoặc chỉ giao `net.mac.read`.
- **Thu hồi agent** là loại vĩnh viễn, nằm trong menu ⋯ trang Agent (người dùng từng bấm nhầm, tưởng ngắt tạm). **Dữ liệu đã xóa sạch (2026-12-23)** theo yêu cầu người dùng để mô phỏng lại từ đầu: `data/` (Master: khóa, agent, job, mẫu, nhật ký), `agent-data/` (SRV-01), `release/`, bản zip đã giải nén và `%LOCALAPPDATA%\OpsHub`. Hiện **không có agent nào**, kể cả SRV-01; người dùng tự làm tay: chạy Master, đóng gói, cài zip agent.
- **Đóng gói agent** (2026-12-22): `npm run pack:agent` (địa chỉ Master trong `pack.config.json` ở thư mục gốc, file này không commit; máy này đang để IP công khai của chính máy này) tạo `release/opshub-agent-v<phiên bản>.zip` (khoảng 40 MB, kèm `node.exe`); máy khách giải nén, bấm đúp `Run-Agent.bat` (lệnh `start`: lần đầu chỉ hỏi mã enroll). Danh tính bản zip ở `%LOCALAPPDATA%\OpsHub\agent`; một danh tính chỉ một agent chạy (`agent.lock`). Gói có bộ giám sát `launcher/launcher.mjs` + `versions/<v>/` + `current.json`; lệnh đóng gói tạo thêm `release/opshub-agent-<v>.update`. Đã thử thật trên máy này (PACK-TEST, đã thu hồi); **chưa thử trên server khác**.
- **Tự cập nhật agent** (2026-12-22, từ bản 0.2.0; `AGENT_VERSION` hiện là 0.5.0): tải file `.update` lên trang **Cập nhật**, Master ký bằng khóa Ed25519 của Master, quản trị viên chọn agent; agent ngừng nhận job, chờ xong (tối đa 15 phút), tải, kiểm, thoát mã 10; bộ giám sát chạy thử bản mới 2 phút, lỗi thì quay về bản trước; agent treo quá 60 giây thì bị tắt và chạy lại. Đã thử thật (UPD-TEST 0.2.0 → 0.2.1 qua giao diện, bản 0.2.2 cố ý lỗi tự quay về; đã thu hồi). Agent chạy bằng `run` không tự cập nhật. Agent 0.1.0 cài bằng zip phải cài tay bản 0.2.0 một lần. Muốn phát hành bản mới: tăng `apps/agent/src/version.js` rồi `npm run pack:agent -- --note "..."`. **Ghi chú bản phát hành + tự dọn** (2026-12-22, người dùng chọn phương án "giữ N bản"): Master giữ `RELEASE_KEEP` (mặc định 5) bản mới nhất + bản agent chưa thu hồi còn chạy/đang là đích chưa xong, bản cũ hơn tự xóa khi tải bản mới; ghi chú nhập/sửa trên trang Cập nhật (`PUT /api/releases/:v/note`).
- Các server PlayWin **nằm rải rác nhiều nơi**: Master sau này cần VPS; trước khi mở ra Internet phải làm TLS, bỏ chế độ dev, token mạnh. Máy này có IP công khai nhưng tường lửa chưa mở cổng 8080 và ProtonVPN đang bật; chờ người dùng đưa IP server kia để mở tường lửa riêng cho IP đó.
- **Dòng trạng thái cửa sổ agent** (2026-12-22): thanh tiêu đề cửa sổ hiện tên máy, kết nối, việc đang chạy/cập nhật, việc cuối, phiên bản (`apps/agent/src/status.js`, `createAgent({ onStatus })`; Master gửi `name` trong `welcome`). Đã thử thật bằng `Run-Agent.bat` (TT-TEST, đã thu hồi). Agent không có giao diện riêng; người dùng chưa cần.
- **Tên agent do Master đặt** (2026-12-23, người dùng yêu cầu): hộp thoại Thêm agent bắt nhập tên rồi mới bấm "Tạo mã"; mã enroll gắn tên (`enroll_tokens.label`), `POST /api/enroll-tokens` bắt buộc `name` (400 `invalid_agent_name`), trùng tên agent chưa thu hồi thì 409 `agent_name_taken` (lúc tạo mã và lúc enroll, không làm mất mã). Agent không hỏi tên máy nữa; tên agent gửi lên bị bỏ qua (chỉ dùng cho mã cũ chưa có tên). Master trả `name` khi enroll. Chưa có nút đổi tên agent sau khi tạo.
- **Agent tự tìm PlayWin** (2026-12-23, bản 0.3.1, `apps/agent/src/tasks/electron-locate.js`): cấu hình tay (`playwinExe`; sai thì báo lỗi, không tìm tiếp) → Registry gỡ cài đặt → shortcut → PlayWin đang mở → thư mục thường gặp; một lần gọi PowerShell (script cố định, ~0,5–1 giây), kiểm tên + `ProductName`. Nhiều bản: theo thứ tự ưu tiên, bản khác vào `others`. Không thấy: job `needs_human`, không mở gì. Agent gửi kết quả ở nền sau `welcome` (tin `apps`; `hello` mang kết quả lần trước vì Master chỉ chờ hello 10 giây) và sau mỗi việc PlayWin; Master lưu `agents.apps` (làm sạch), trang Agent hiện đường dẫn / "Có N bản" / "Không thấy PlayWin", Giao việc cảnh báo. Đã kiểm thật trên máy này (Registry; bản chép + shortcut tạm ra 2 bản; cấu hình sai → needs_human, không mở app). Bản 0.3.1 chưa đóng gói/đẩy lên Master; Master đang có bản thử 0.3.0 (xóa sau khi đẩy 0.3.1).
- **Agent tự tìm trình duyệt** (2026-12-24, bản 0.3.2, `apps/agent/src/tasks/browser-locate.js`): `browserChannel`/`OPSHUB_BROWSER_CHANNEL` cấu hình tay (chỉ `msedge`/`chrome`; không có trên máy thì báo lỗi, không đổi trình duyệt) → Edge → Chrome, tìm đúng các thư mục playwright-core dùng (Program Files (x86), Program Files, %LOCALAPPDATA%), phiên bản lấy từ tên thư mục con, không gọi PowerShell. Không có: `web.viva88.credit` trả `needs_human`, không mở gì; kết quả job có `browser`, `browserVersion`. Báo Master như PlayWin (`apps.browser`, Master **gộp** với dữ liệu cũ); trang Agent hiện "Edge 159…" / "Không có trình duyệt", Giao việc cảnh báo. Component chung `apps/master/web/src/components/apps.jsx` (tên cũ `playwin.jsx`). Đã kiểm thật trên máy này (Edge 159 + Chrome; cấu hình sai → needs_human). Bản 0.3.2 chưa đóng gói/đẩy.
- **Agent tự kiểm sức khỏe máy** (2026-12-24, bản 0.4.0, `apps/agent/src/health.js`, `crash.js`): giờ (so Master), ổ đĩa, quyền ghi, `state.json`, phiên Windows, RAM, Windows, PlayWin/trình duyệt, sập gần đây; gửi tin `health` khi đổi; kiểm trước job (đĩa < 300 MB, không ghi được, phiên dịch vụ cho việc `needsDesktop`) → `needs_human`; màn hình khóa chỉ cảnh báo (người dùng chưa xác nhận, đổi nếu thấy việc lỗi khi khóa). Hạn job so theo giờ Master. `state.json` hỏng thì giữ file + báo Lỗi. **Agent sập thoát mã 4** (trước đây mã 1 làm bộ giám sát không chạy lại), ghi `last-crash.json`, lần nối sau báo Master; sập 5 lần/10 phút thì nghỉ 5 phút. Master: nhãn "N lỗi máy" trang Agent, thẻ "Máy cần kiểm tra" ở Tổng quan, nhật ký `agent.health_error`/`crash`/`offline_long` (> 30 phút). Đã kiểm thật trên máy này (Master tạm + 4 agent `run`). Bản 0.4.0 chưa đóng gói/đẩy.
- **Tác vụ `app.runningwin2.account`** (2026-12-28, bản 0.5.0; `runningwin2-account.js`, `runningwin2-driver.js`, `runningwin2-locate.js`, `win32-bridge.js` trong `apps/agent/src/tasks/`): mở `AppLauncher.exe`, đăng nhập, đọc mã tài khoản + ngày hết hạn từ tiêu đề cửa sổ chính, đóng app. App .NET WinForms, điều khiển bằng thông điệp Win32 qua PowerShell script cố định. Đã chạy thật đạt trên máy này khi gọi thẳng handler; chưa chạy qua Master → agent; nhánh sai mật khẩu chưa thấy thật. Trang Agent chưa hiện đường dẫn RunningWin2. Bản 0.5.0 chưa đóng gói/đẩy.
- **Lịch hẹn** (2026-12-28, chỉ phần Master): đặt lịch một lần/hằng ngày/theo thứ (**giờ của máy chạy Master**, người dùng yêu cầu 2026-12-28; máy này đang đặt UTC+8, không phải giờ Việt Nam) ở trang Giao việc, quản lý ở trang Lịch hẹn; code `apps/master/src/modules/schedules/`. Mỗi lịch một agent; agent chưa sẵn sàng thì chờ tối đa 15 phút (chỉnh được) rồi ghi bị lỡ, không chạy bù. **Mật khẩu của lịch lưu mã hóa trên Master** (người dùng chọn; khóa `data/schedule.key`), khác job giao ngay chỉ giữ trong bộ nhớ. Đã kiểm bằng agent giả, chưa chạy với app thật.
- **BE viết lại bằng NestJS + TypeORM + PostgreSQL** (2026-12-30, người dùng chọn; nhánh `nestjs-postgresql`): cấu trúc, quy tắc module/migration/khóa ở `docs/05-backend.md`, đọc trước khi sửa BE. API và agent không đổi. PostgreSQL 18 cài trên máy này (localhost), cấu hình ở `.env` (không commit). Database mới trống, agent `May_01` cũ phải enroll lại. Bước kế tiếp đã bàn: VPS + HTTPS, rồi bot Telegram.
- **Đăng nhập và phân quyền** (2026-12-30, nhánh `dang-nhap-phan-quyen`): bỏ `ADMIN_TOKEN`; tài khoản + mật khẩu, 3 vai trò `admin`/`operator`/`viewer`, trang Người dùng. Người dùng chưa cần xác thực 2 lớp và chưa giới hạn theo server. API mới phải khai báo quyền và thêm vào `ROUTES` trong `test/auth.test.js`; giao diện ẩn nút bằng `useAuth().can(...)`. Chi tiết ở `docs/05-backend.md`.
- **Google Sheets data sources** (2026-12-30, branch `google-sheet-source`): step 1 of applying PlayWin settings from the customer's sheet. Page "Nguồn dữ liệu", module `sources`, setup in `docs/06-google-sheets.md`. Works with a real sheet (key in `data/google-service-account.json`). Next: new sheet template, validation and approval, then reading and writing settings in PlayWin.
- **PlayWin sessions** (2026-12-31, agent 0.6.0, branch `app-sessions`): both PlayWin tasks attach to a running app, even one opened by a person, and leave it running (this replaces "đóng app" above). New task `app.playwin.settings.read`. PlayWin-Internal opens its own control port (repo `../../playwin-desktop-app-internal`, branch `agent-control`). Jobs lock by app. Checked with a fake Electron app only, not with a signed-in PlayWin. Never start the PlayWin repo build without a separate `USERPROFILE` and `--user-data-dir`: it wipes the live local database at start.
- **SpeedWin task** (2026-12-31, same branch): `app.speedwin.login_quit` opens SpeedWin-Internal, signs in, waits for the main screen and quits through the app. Shared code is in `electron-*.js`, one `*-app.js` per app. Already signed in: quits it anyway (user's decision). Closed → sign in → quit has run on the real app. `app.speedwin_public.login_quit` does the same for SpeedWin (also run for real). `app.playwin_public.login_quit` does it for PlayWin (also run for real, closed and already signed in; PlayWin 1.6.6 has the control port, older builds give `needs_human` when already open). The PlayWin-Internal version was removed at the user's request; do not add it back unasked.
- **PlayWin-Internal is not used any more** (2026-12-31, user's request): the agent looks for, reports and controls only PlayWin. The settings task has not run on the real PlayWin yet.
- **Dispatch page offers only `app.playwin_public.login_quit`** (2026-12-31, user's request): list in `DISPATCH_TASKS` (`apps/master/web/src/lib/tasks.js`). Other tasks keep their code; do not offer them again unasked.
- `npm test` có 199 test, đều qua (chạy khoảng 60 giây, cần PostgreSQL đang chạy và `TEST_DATABASE_URL` trong `.env`).
- Đăng nhập Master bằng tên + mật khẩu; quên mật khẩu quản trị thì `npm run user:reset -- <tên>` trên máy Master. Người dùng hay bảo "tắt"/"bật" = dừng/chạy lại Master (chế độ dev) (agent SRV-01 đã bị xóa cùng dữ liệu ngày 2026-12-23; chỉ bật agent nếu đã có).
- Chưa đọc cấu hình RunningWin/PlayWin. Công cụ UI Automation (FlaUI hoặc agent-desktop) chưa chọn, xem `docs/03-quyet-dinh.md`.
- Bước kế tiếp: khi có tài khoản PlayWin đúng, chạy thử và chỉnh nhận biết thành công trong `apps/agent/src/tasks/electron-driver.js`; Viva88 còn chờ thấy thật câu lỗi sai mật khẩu/captcha (không tự thử sai mật khẩu trên tài khoản thật); giao diện mới chưa có người dùng thử thật (hỏi góp ý); tự cập nhật chưa thử trên server khác; đợt việc hiện chỉ giao cho một agent, chưa có thứ tự bắt buộc giữa các việc (chờ người dùng yêu cầu nếu cần); ngoài ra hỏi người dùng muốn làm gì; lộ trình ở `docs/04-lo-trinh.md` (bước 2 bỏ, bước 3–4 hoãn).

## Lệnh thường dùng

```bash
npm install
npm test                                      # build BE rồi chạy test, ~50 giây, cần PostgreSQL + .env
npm run user:create -- <tên>                  # tạo tài khoản quản trị đầu tiên, in mật khẩu tạm (user:reset để đặt lại)
PORT=8080 npm run master                      # build giao diện rồi chạy Master, giao diện ở http://localhost:8080
npm run build:server                          # chỉ build BE (apps/master/dist)
npm run db:reset -- --yes                     # XÓA HẾT dữ liệu Master (phải tắt Master trước)
npm run build:web                             # chỉ build giao diện (apps/master/web/dist)
npm run dev:web                               # sửa giao diện có hot reload ở :5173, gọi API qua Master :8080
npm run dev:server                            # run the backend with auto restart on code changes (stop `npm run master` first)
OPSHUB_DEV_AUTOLOGIN=1 PORT=8080 npm run master   # chế độ dev: mở trên chính máy Master là tự đăng nhập
npm run agent -- enroll --master http://localhost:8080 --token <MÃ>   # tên agent đặt trên Master lúc tạo mã
npm run agent -- run
npm run pack:agent                            # đóng gói agent thành zip + file .update (release/); địa chỉ Master lấy từ pack.config.json (không commit, mẫu: pack.config.example.json); --version x.y.z để thử, --note "..." ghi chú bản phát hành
```

Yêu cầu Node.js >= 24.7 và PostgreSQL. Phụ thuộc ngoài: Master dùng `@googleapis/sheets`, `@nestjs/*` 12, `typeorm` 1, `pg`, `reflect-metadata`, `rxjs`, `typescript` 7 (dev); `ws`, `playwright-core` (agent, khóa bản 1.66.1, điều khiển PlayWin); giao diện (devDependencies của `apps/master/web`): `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `lucide-react`. Hỏi người dùng trước khi thêm phụ thuộc mới.

## Cấu trúc

```
packages/shared   giao thức, TASK_CATALOG (danh mục + kiểm tra tham số), ký/kiểm chữ ký Ed25519
apps/master       src/ BE NestJS (TypeScript, build ra dist/): modules/ theo tính năng, database/migrations, xem docs/05-backend.md
apps/master/web   giao diện React: src/pages (10 trang), src/components/ui (component tự viết), src/lib, src/hooks
apps/agent        src/agent.js (kết nối, nhận job), src/state.js (hộp thư đi bền), src/tasks/ (handler whitelist),
                  src/start.js + src/lock.js (lệnh start của bản zip, khóa một agent/danh tính), src/updater.js (tự cập nhật), src/status.js (dòng trạng thái trên tiêu đề cửa sổ), src/health.js (tự kiểm sức khỏe máy, kiểm trước job), src/crash.js (ghi/báo lý do sập),
                  launcher/launcher.mjs (bộ giám sát của bản zip, chỉ dùng thư viện có sẵn của Node), pack/ (Run-Agent.bat, HUONG-DAN.txt)
scripts/          pack-agent.js (đóng gói agent thành zip)
test/helpers      tạo Master thử với database riêng cho từng test
test/e2e.test.js  test đầu-cuối, dùng card mạng giả để chạy ổn định mọi hệ điều hành; test/update.test.js tự cập nhật
```

## Nguyên tắc thiết kế (không phá vỡ nếu chưa hỏi người dùng)

1. **Agent luôn là bên nối ra Master.** Máy khách không mở cổng nào.
2. **Không có đường chạy lệnh tùy ý.** Một loại tác vụ chỉ chạy được nếu có trong `TASK_CATALOG` (shared) VÀ trong `apps/agent/src/tasks/index.js`. Master và Agent đều kiểm tra. **Ngoại lệ có chủ ý** (người dùng chấp nhận 2026-12-22): tự cập nhật agent chạy code mới do khóa Master ký, nên Master bị chiếm là chạy được code tùy ý trên agent. Không mở thêm đường nào khác; về sau tách khóa phát hành riêng (`docs/03-quyet-dinh.md`).
3. **Job do Master ký (Ed25519)**, Agent kiểm chữ ký, đúng `agentId`, chưa hết hạn trước khi chạy.
4. **Idempotent**: mỗi job có `jobId`; Agent lưu kết quả bền và không chạy lại job đã chạy, chỉ gửi lại kết quả (store-and-forward).
5. **Định danh agent bằng UUID**, không bao giờ dùng MAC hay IP vì cả hai đổi mỗi ngày (SRS-01).
6. **Tác vụ có tác động phải: chạy thử (dry-run) được, ghi xong phải đọc lại để xác minh, và trả `needs_human` khi gặp tình huống cần người** (captcha, dữ liệu bất thường).
7. **Thao tác không hoàn tác được** (rút điểm/đóng máy SRS-09, 2Fastbet SRS-10, Emergency Lock SRS-14) bắt buộc có bước người duyệt; Emergency Lock cần 2 người.
8. **Chạy theo đợt (canary)** khi áp dụng cho nhiều server; tự dừng nếu tỉ lệ lỗi vượt ngưỡng.
9. Mọi dữ liệu từ agent hiển thị lên giao diện qua React (tự thoát chuỗi), không dùng `innerHTML`/`dangerouslySetInnerHTML` (chống XSS). Giữ CSP không có `unsafe-inline`.

## Quy tắc làm việc

- **Prefer existing standards** (2026-12-30, user's rule): when a problem already has a standard, a mature library or a proven approach, use it instead of designing a new one, and say which one is followed. Write custom code only when nothing fits, and give the reason. New dependencies still need the user's approval.
- **Không chạy tác vụ có tác động lên máy hay tài khoản thật.** Chỉ dùng dữ liệu giả hoặc máy thử mà người dùng chỉ định.
- **Không đưa mật khẩu, token, proxy, tài khoản thật vào repo**, kể cả trong test, README hay file Excel nguồn. Dùng giá trị giả.
- Thêm tác vụ mới theo 4 bước trong `README.md` mục "Thêm một tác vụ mới" và **viết test cho nó** trong `test/`.
- Sau khi sửa code: chạy `npm test`. Không báo "xong" nếu test chưa chạy.
- Việc lớn (một giai đoạn mới, đổi giao thức): dùng chế độ plan, đưa kế hoạch cho người dùng duyệt trước khi sửa.
- Cuối mỗi phiên làm việc: thêm một mục vào `docs/NHAT-KY.md` và cập nhật mục "Trạng thái hiện tại" ở trên.

## Thuật ngữ (hiểu theo file nguồn; hỏi lại người dùng nếu nghi ngờ)

- **Super / Master / Agent / Member**: các cấp tài khoản trong hệ thống nhà cái (Super trên cùng).
- **WL**: thắng/thua theo ngày, theo Super. **Mốc Tím (Mốc 3)**: mức WL cần cảnh báo.
- **Gạch mã**: các lệnh bị nhà cái hủy (Cancelled Bets). **Test**: hệ thống chạy thử trước khi chạy thật.
- **DSTK**: danh sách tài khoản. **PMKT**: hệ thống quản lý/thống kê nội bộ. **Vsup**: người phụ trách đóng (Close) Master khi khóa khẩn cấp.
- **Cấu hình 1 / Cấu hình 2**: hai bộ thông số của phần mềm, chọn theo tuần và thứ trong tuần; Cấu hình 2 dùng một nửa Fixed Amount (trừ Test).
- Nhà cái/hệ thống có trong file: Viva88, Sbobet, 3in1Bet, Wbet, 2Fastbet.

## Tài liệu chi tiết (đọc khi cần, không cần đọc hết mỗi phiên)

- `docs/01-phan-tich-tac-vu.md`: 14 tác vụ SRS, lịch chạy, ngưỡng, điểm lệch trong file nguồn.
- `docs/02-kien-truc.md`: kiến trúc đầy đủ, module agent, mô hình dữ liệu, workflow 11:00, bảo mật.
- `docs/03-quyet-dinh.md`: các quyết định mặc định đã chọn và câu hỏi còn mở.
- `docs/04-lo-trinh.md`: lộ trình, cổng giữa các giai đoạn, việc tiếp theo.
- `docs/05-backend.md`: cấu trúc và quy tắc BE.
- `docs/06-google-sheets.md`: Google Sheets setup and behavior.
- `docs/07-app-sessions.md`: design for apps that keep running after a job (all apps, not only PlayWin); read before writing settings tasks.
- `docs/NHAT-KY.md`: nhật ký các phiên làm việc.
