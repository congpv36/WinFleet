# WinFleet (giai đoạn 0)

> Tên cũ: **OpsHub**. Từ 2026-12-23 chỉ đổi **tên hiển thị** (giao diện, cửa sổ agent, tài liệu). Giữ nguyên tên kỹ thuật để không làm hỏng máy đã cài: thư mục danh tính `%LOCALAPPDATA%\OpsHub\agent`, gói `@opshub/*`, biến môi trường `OPSHUB_*`, file `opshub-agent-…zip` / `.update`, thư mục giải nén `opshub-agent`, thư mục repo.

Khung **Master – Agent** bằng Node.js để quản lý nhiều server khách từ một giao diện trung tâm.
Giai đoạn này chỉ làm **khung** và **một tác vụ chỉ-đọc** (`net.mac.read`) để kiểm chứng tính khả thi
trước khi làm các tác vụ có tác động (đổi MAC, nạp tài khoản...).

Bối cảnh và thiết kế nằm trong `CLAUDE.md` và thư mục `docs/` (phân tích tác vụ, kiến trúc, quyết định, lộ trình, nhật ký).

## Đã chứng minh được gì

Mọi mục dưới đây có test tự động (`npm test`, 11 test) hoặc đã chạy thật bằng hai tiến trình riêng:

| Năng lực | Cách kiểm chứng |
| --- | --- |
| Agent **chủ động nối ra** Master (outbound), không mở cổng ở máy khách | chạy master và agent riêng, agent tự nối qua WebSocket |
| Đăng ký bằng **mã dùng một lần**; định danh bằng UUID, không dùng MAC/IP | test enroll, test mã dùng lại bị từ chối |
| Job **ký số Ed25519**; sửa tham số, đổi agent hoặc sai khóa đều bị phát hiện | test chữ ký |
| **Whitelist** tác vụ: loại lạ (`shell.exec`) bị từ chối ở cả Master lẫn Agent | test API |
| Agent offline: job **xếp hàng**, chạy khi agent nối lại | test hàng đợi |
| **Store-and-forward**: kết quả lưu bền, gửi lại sau khi mất mạng, không chạy lặp job | test store-and-forward |
| Job **hết hạn**, agent bị **thu hồi**, sai secret bị đóng kết nối | các test tương ứng |
| Master khởi động lại, agent **tự nối lại** | chạy thật, xem log |
| Giao diện web xem agent, bấm "Đọc MAC", xem kết quả | chạy trình duyệt thật |

## Chưa kiểm chứng (cần môi trường thật)

- Đã chạy trên Windows Server 2022 (Master và Agent cùng máy); chưa thử hai máy khác nhau.
- `web.viva88.credit`: đã chạy thật (đăng nhập, lấy credit, đăng xuất đã xác minh); nhánh sai mật khẩu và captcha chưa thấy thật.
- `app.playwin.login`: nhánh **thất bại** đã thử trên PlayWin 1.6.2 thật; nhánh **thành công** chưa thấy (chưa có tài khoản đúng), cách nhận biết đang là phỏng đoán.
- Chưa đổi MAC thật (hoãn theo quyết định người dùng), chưa đọc cấu hình RunningWin/PlayWin, chưa tự động hóa web nhà cái.

## Yêu cầu

- Node.js **24.7 trở lên** (Master băm mật khẩu bằng Argon2 có sẵn của Node).
- **PostgreSQL** (đã chạy với bản 18) trên máy Master, xem "Chuẩn bị PostgreSQL".
- Agent cần Node.js, thư viện `ws` và `playwright-core` (điều khiển PlayWin; không tải trình duyệt nào).

## Chuẩn bị PostgreSQL

Máy chạy Master hiện tại đã cài sẵn và có file `.env`; mục này dành cho máy mới. Chạy bằng `psql` với tài khoản `postgres`:

```sql
CREATE ROLE winfleet LOGIN PASSWORD 'MAT_KHAU';
CREATE DATABASE winfleet OWNER winfleet TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER builtin BUILTIN_LOCALE 'C.UTF-8' LOCALE 'C';
-- chỉ cần khi chạy npm test:
CREATE ROLE winfleet_test LOGIN CREATEDB PASSWORD 'MAT_KHAU';
CREATE DATABASE winfleet_test OWNER winfleet_test;
```

Chép `.env.example` thành `.env` (không commit) rồi điền `DATABASE_URL`, `TEST_DATABASE_URL`; có thể đặt luôn `PORT` ở đó. Bảng tự tạo khi Master khởi động.
Xóa sạch dữ liệu để làm lại từ đầu: tắt Master rồi `npm run db:reset -- --yes`.

## Chạy thử trên một máy

```bash
npm install

# 1) Tạo tài khoản quản trị đầu tiên; lệnh in mật khẩu tạm một lần
npm run user:create -- admin

# 2) Chạy Master (tự build giao diện trước)
PORT=8080 npm run master

# 3) Mở http://localhost:8080 , đăng nhập, đổi mật khẩu tạm, vào Agent bấm "Thêm agent", đặt tên (vd SRV-01), bấm "Tạo mã" và copy lệnh enroll
#    Tên agent do Master đặt lúc tạo mã; agent không tự đặt tên.
npm run agent -- enroll --master http://localhost:8080 --token <MÃ>

# 4) Chạy Agent
npm run agent -- run
```

**Chế độ dev (tự đăng nhập):** thêm `OPSHUB_DEV_AUTOLOGIN=1` khi chạy Master. Mở giao diện **trên chính máy Master**
(`http://localhost:8080`) sẽ vào luôn bằng tài khoản quản trị đầu tiên; truy cập từ máy khác hoặc qua proxy vẫn phải đăng nhập. Mặc định tắt.
Lưu ý: khi bật, mọi chương trình trên máy Master đều vào được với quyền quản trị. Không bật khi dùng thật.

## Người dùng và quyền

| Vai trò | Được làm |
| --- | --- |
| Quản trị (`admin`) | Toàn quyền: người dùng, agent, bản cập nhật, nhật ký, xóa lịch sử job |
| Vận hành (`operator`) | Xem (trừ nhật ký), giao việc, quản lý lịch hẹn và mẫu |
| Chỉ xem (`viewer`) | Xem agent, job, lịch hẹn |

Quản trị thêm, khóa, đổi vai trò, đặt lại mật khẩu ở trang **Người dùng**. Quên mật khẩu quản trị thì chạy trên máy Master:

```bash
npm run user:reset -- <tên đăng nhập>
```

Khi đưa Master ra Internet sau HTTPS (reverse proxy trên cùng máy): đặt `COOKIE_SECURE=1` và `TRUST_PROXY=1` trong `.env`.

Trên giao diện, agent hiện **Rảnh** ở trang **Agent**; sang trang **Giao việc** thêm việc rồi giao.

The **Giao việc** page offers only the tasks listed in `DISPATCH_TASKS` (`apps/master/web/src/lib/tasks.js`), currently only "PlayWin: đăng nhập, vào màn hình chính, thoát app". The other tasks described below still exist in the Master and the agent; add their type to that list to offer them again.

## Giao diện Master (React + Vite + Tailwind)

Nguồn ở `apps/master/web/` (workspace `@opshub/master-web`), bản build ở `apps/master/web/dist/` (không commit).
Master phục vụ thư mục `dist`; đường dẫn trang lạ trả `index.html`, CSP chỉ cho script/style từ file.

```bash
npm run build:web     # build giao diện (npm run master tự chạy bước này)
npm run dev:web       # sửa giao diện có hot reload ở http://localhost:5173 (cần Master đang chạy ở cổng 8080)
npm run dev:server    # run the backend and restart it on code changes (stop `npm run master` first)
```

Trang: **Tổng quan** (số liệu, agent, job mới), **Agent** (thêm bằng mã enroll; menu ⋯ có Sao chép mã, Thu hồi), **Giao việc** (soạn đợt, mẫu, chọn agent rảnh),
**Lịch sử job** (lọc theo trạng thái/agent/đợt, tìm kiếm, ngăn chi tiết, Làm mới), **Nhật ký** (audit). Có giao diện sáng/tối, bản điện thoại,
**tiếng Việt / English** (trang **Cài đặt** chọn ngôn ngữ và Sáng/Tối/Theo hệ điều hành; nút nhanh VI | EN ở sidebar và trang đăng nhập; từ điển `apps/master/web/src/i18n/vi.js`, `en.js`, thêm chữ mới phải thêm vào cả hai file).
**Thu hồi** agent là loại vĩnh viễn (bỏ hẳn máy, cài lại máy, nghi lộ `agent-data/agent.json`): Master từ chối mọi lần nối sau đó, muốn dùng lại máy phải enroll lại thành agent mới.
Chỉ muốn tạm ngắt thì dừng agent (Ctrl+C). Agent đã thu hồi mặc định ẩn trên trang Agent (ô "Hiện agent đã thu hồi").
Không dùng `innerHTML`/`dangerouslySetInnerHTML` (test `test/web-ui.test.js` kiểm).

Tạo job bằng API:

```bash
curl -c cookie.txt -X POST http://localhost:8080/api/auth/login \
  -d '{"username":"<tên>","password":"<mật khẩu>"}'
curl -X POST http://localhost:8080/api/jobs \
  -b cookie.txt \
  -d '{"agentId":"<id>","type":"net.mac.read","params":{"expect":["AA-BB-CC-DD-EE-FF"]}}'
```

Tham số của `net.mac.read` (tất cả tùy chọn): `nameFilter` (regex lọc tên card), `includeInternal`,
`expect` (mảng MAC mong đợi, nhận mọi dạng `AA-BB-..`, `aa:bb:..`, `aabb..`). Có `expect` thì trả `PASS`
hoặc `FAIL` (FAIL => job `fail`), đây chính là bước "đọc lại để xác minh" của SRS-01.

## SpeedWin tasks: `app.speedwin.login_quit` (SpeedWin-Internal) and `app.speedwin_public.login_quit` (SpeedWin)

Each opens its app, signs in, waits for the main screen, clicks ✕ and Yes in the app, then waits until the process has closed. Needs agent 0.6.0 and a build with a control port (SpeedWin-Internal 1.1.0 and SpeedWin 1.5.9 have it). The two apps keep separate data and have separate locks, so both jobs can run at the same time.

| Situation | Result |
| --- | --- |
| Closed, or open at the sign-in screen | Full run, `appClosed: true` |
| Already signed in, whoever opened it | Quits without signing in, even if the app is in use. The account is not checked: `alreadySignedIn: true`, `username: null` |
| Wrong password, or no main screen | `fail` |
| Still open 30 seconds after quitting | `needs_human`. The app is never killed |

The agent finds the app by itself; to force a path use `speedwinExe` / `OPSHUB_SPEEDWIN_EXE` for SpeedWin-Internal and `speedwinPublicExe` / `OPSHUB_SPEEDWIN_PUBLIC_EXE` for SpeedWin.

`app.playwin_public.login_quit` does the same for PlayWin, never PlayWin-Internal (`playwinPublicExe`). It shares one lock with the other PlayWin tasks, so PlayWin jobs run one after another. A build without a control port works only when the app is closed at the start; if it is already open the job returns `needs_human`.

For another app with the same screens: add its spec (like `speedwin-app.js`) and one `createLoginQuitTask(type, spec)` line.

## PlayWin tasks: `app.playwin.login` and `app.playwin.settings.read`

Add them on the **Giao việc** page. Both use the same session (`electron-session.js`, agent 0.6.0 or later) and leave the app running. `app.playwin.settings.read` also reads the settings in use; the result never contains the proxy address, account or password.

| PlayWin when the job arrives | What the agent does |
| --- | --- |
| Closed | Opens it, signs in, works, leaves it running |
| Open and signed in, whoever opened it | Attaches, works, leaves it running. The job's account is not used |
| Open at the sign-in screen | Attaches, signs in, works |
| Open without a control port (older build) | `needs_human`: update PlayWin and reopen it |

The agent closes PlayWin only if it opened the app itself and the password was rejected, the screen was unknown, or it was a dry run.

- Tham số: `username`, `password`, `dryRun` (chỉ mở app và tìm form, không điền, không bấm). Giao diện không có ô chạy thử (người dùng bỏ); `dryRun` chỉ dùng qua API.
- Ô **Lưu username/password trên trình duyệt này**: lưu vào `localStorage` của trình duyệt (dạng chữ thường, không lưu trên Master),
  lần sau mở form tự điền; bỏ tích rồi Giao việc là xóa. Chỉ dùng trên máy tin cậy.
- **Mật khẩu không lưu trên Master**: DB, API và giao diện chỉ thấy `***`; bản thật giữ trong bộ nhớ Master tới khi job xong.
  Master khởi động lại khi job còn chờ thì job báo `fail` và phải giao lại. Agent không ghi mật khẩu ra log hay `state.json`.
- **Agent tự tìm PlayWin** trên máy (không nhận đường dẫn từ job; `apps/agent/src/tasks/electron-locate.js`), theo thứ tự:
  cấu hình tay (`playwinExe` trong `agent.config.json` / `OPSHUB_PLAYWIN_EXE`; có cấu hình mà sai thì báo lỗi, không tự tìm tiếp) →
  Registry gỡ cài đặt (`DisplayName` "PlayWin…") → shortcut `PlayWin*.lnk` (Desktop, Start Menu mọi user) → PlayWin đang mở →
  thư mục thường gặp (`X:\PlayWin` trên mọi ổ, Program Files, `%LOCALAPPDATA%\Programs`; không quét cả ổ).
  File phải là `PlayWin-Internal.exe` hoặc `PlayWin.exe` với `ProductName` tương ứng; có cả hai thì dùng PlayWin-Internal. Nhiều bản thì dùng bản ưu tiên cao nhất, bản khác báo lên Master.
  Không thấy thì job trả `needs_human`. Agent báo kết quả tìm khi nối Master và sau mỗi việc PlayWin: trang Agent hiện
  "PlayWin 1.6.2.0 · đường dẫn" (mỗi bản một dòng, bản được dùng ở trên) hoặc "Không thấy PlayWin"; trang Giao việc cảnh báo (không chặn).
- PlayWin listens on a random port on 127.0.0.1 while it runs. The agent finds it from the running process. Other programs on the same machine can also use this port. See `docs/07-app-sessions.md`.
- Agent phải chạy trong phiên Windows đang đăng nhập (terminal trên desktop/RDP) để mở được cửa sổ app.

## Lịch hẹn

Trang **Giao việc** chọn **Đặt lịch** (một lần, hằng ngày, theo thứ; **giờ của máy chạy Master**, theo múi giờ Windows của máy đó), quản lý ở trang **Lịch hẹn**. Code: `apps/master/src/schedules.js` và phần lịch trong `server.js`.

- Master kiểm lịch mỗi giây, đến giờ thì tạo đợt việc như giao tay; agent không cần cập nhật. Đẩy lịch sang lượt sau và tạo job nằm trong một giao dịch SQLite, nên một lượt không bị giao hai lần.
- Agent bận/offline/đang cập nhật hoặc Master vừa bật lại: chờ tối đa `graceMin` phút (1-240, mặc định 15). Quá hạn: ghi "bị lỡ" kèm lý do, cảnh báo ở Tổng quan, không chạy bù.
- Hai lịch cùng giờ cùng agent chạy lần lượt; lịch sau vẫn tính thời gian chờ từ giờ hẹn của nó.
- Mật khẩu mã hóa AES-256-GCM trong bảng `schedules`, khóa ở `data/schedule.key`. **Sao lưu `data/` phải kèm file này**; mất khóa thì lịch tự dừng và phải nhập lại mật khẩu. Ai lấy được cả thư mục `data/` thì giải mã được.
- Múi giờ của máy agent không ảnh hưởng lịch. Đổi múi giờ Windows của máy Master thì phải chạy lại Master; lúc khởi động Master tính lại các lịch theo giờ mới, lịch một lần đã qua giờ thì ghi bị lỡ, không chạy.
- Thu hồi agent thì lịch của agent đó tự dừng.
- API: `POST /api/schedules`, `PUT`/`DELETE /api/schedules/:id`, `POST /api/schedules/:id/pause|resume|run`.

## Tác vụ `app.runningwin2.account`: đăng nhập RunningWin2, lấy thông tin tài khoản

Ở khu **Giao việc** thêm việc "RunningWin2: đăng nhập, lấy thông tin tài khoản", nhập Username/Password, chọn agent rảnh (agent bản 0.5.0 trở lên).

- Trình tự: mở `AppLauncher.exe` → điền ID/Password → Login → chờ tiêu đề cửa sổ chính → đọc → đóng app (đóng cửa sổ quảng cáo, bấm Yes ở "Quit this program?"). Lần chạy thật mất khoảng 30 giây.
- Kết quả: `accountId`, `expiredAt` (giờ do app hiện, không kèm múi giờ), `daysLeft` (tính theo giờ máy agent), `appVersion`, `closedClean` (false = phải tắt cưỡng bức).
- RunningWin2 là app .NET WinForms, điều khiển bằng thông điệp cửa sổ Windows qua một tiến trình PowerShell chạy script cố định (`win32-bridge.js`), không thêm phụ thuộc. Không bấm nút nào ngoài Login và Yes khi thoát.
- App đang mở sẵn: `needs_human`, không đụng vào. Hộp thoại có câu lỗi: `fail`; hộp thoại lạ: `needs_human` kèm nội dung. Nhánh sai mật khẩu **chưa thấy thật**.
- Tìm app: `runningwin2Exe` trong `agent.config.json` (/ `OPSHUB_RUNNINGWIN2_EXE`) → Registry → `X:\RunningWin2`.
- Ô "Save Login" của launcher giữ nguyên như trên máy: nếu đang bật, RunningWin2 tự lưu tài khoản vừa đăng nhập vào `Data\User.xml` của nó.

## Tác vụ `web.viva88.credit`: đăng nhập Viva88, lấy credit, đăng xuất

Trên giao diện, ở khu **Giao việc** thêm việc "Viva88: đăng nhập, lấy credit, đăng xuất", nhập Username/Password, chọn agent rảnh, bấm **Giao việc**. Agent mở trình duyệt có sẵn
trên máy (**tự tìm**: Microsoft Edge, không có thì Google Chrome; ép bằng `browserChannel` trong `agent.config.json` hoặc `OPSHUB_BROWSER_CHANNEL`,
chỉ nhận `msedge`/`chrome`; máy không có trình duyệt thì job trả `needs_human`, không mở gì; trang Agent hiện "Edge 159…" hoặc
"Không có trình duyệt", trang Giao việc cảnh báo), ngữ cảnh mới cho mỗi job (không giữ cookie), vào `https://www.viva88.net/b/en`
(trang tiếng Anh, địa chỉ cố định trong code; nhãn nhận cả tiếng Anh lẫn tiếng Việt), đăng nhập, đọc khối tài khoản rồi **đăng xuất và đọc lại để xác minh**, cuối cùng đóng trình duyệt.

| Kết quả | Khi nào |
| --- | --- |
| `ok` | Đọc được credit (`creditRemaining` = "Bet Credit"/"Hạn mức còn lại", `balance` = "Cash Balance"/"Số dư", `currency`) **và** đã xác minh đăng xuất |
| `fail` | Trang báo lỗi đăng nhập (chưa thấy thật, nhận biết theo câu lỗi trong hộp đăng nhập), không mở được trang, hết thời gian, hoặc đăng nhập được mà không đọc được credit |
| `needs_human` | Gặp captcha/mã xác minh, hoặc lấy được credit nhưng **không xác minh được đã đăng xuất** |

- Tham số giống `app.playwin.login`: `username`, `password` (bí mật, Master chỉ thấy `***`), `dryRun` (chỉ mở trang, tìm form).
- `OPSHUB_BROWSER_HEADLESS=1` để chạy trình duyệt ẩn (chưa thử với Viva88; mặc định hiện cửa sổ).

## Giao việc theo đợt

Khu **Giao việc** trên giao diện:
- Soạn danh sách việc (**+ Thêm việc**, đổi thứ tự ↑ ↓, bỏ ✕). Việc đăng nhập có ô Username/Password (giao từ giao diện là chạy thật, không có ô chạy thử).
- **Lưu mẫu** để dùng lại (lưu trên Master, **không lưu mật khẩu**); chọn mẫu ở ô "Mẫu" để tải lại, **Xóa mẫu** để bỏ.
- Chọn **agent rảnh** (chỉ hiện agent online, không có job đang dở và hỗ trợ đủ các loại việc), bấm **Giao việc**.
- Agent chạy **song song** các việc khác loại (tối đa 4 một lúc), việc cùng loại chạy lần lượt. Bảng Agent hiện **Rảnh** / **Bận (n việc)**.
- Bảng Job có cột **Đợt**; nút **Làm mới** xóa khỏi Master các job đã kết thúc (giữ job đang chờ/chạy).

API: `GET/POST /api/workflows`, `PUT/DELETE /api/workflows/:id`, `POST /api/batches {agentId, name?, workflowId?, steps:[{type, params}]}` (409 nếu agent offline, bận, đã thu hồi hoặc thiếu năng lực), `POST /api/jobs/clear`. `POST /api/jobs` (giao một job lẻ) vẫn giữ.

## Chạy agent trên Windows

Agent **chỉ chạy khi có lệnh trên terminal**, không cài thành Windows Service (quyết định của người dùng, xem `docs/03-quyet-dinh.md`).
Copy thư mục dự án sang máy khách, `npm install`, chạy `enroll` một lần, sau đó mỗi lần cần thì chạy `npm run agent -- run`.
Đóng terminal là agent dừng.

Thư mục `agent-data` chứa secret của agent: chỉ cho người dùng chạy agent và Administrators đọc.

Agent không chạy hai bản cùng danh tính: bản thứ hai báo "Agent đang chạy rồi" và thoát (file khóa `agent.lock` trong thư mục danh tính).
Khi Master đóng kết nối vì agent bị **thu hồi** (mã 4007), sai danh tính (4004) hoặc trùng danh tính (4005), agent in thêm câu giải thích cần làm gì.

## Cài agent cho máy khách (zip, bấm đúp là chạy)

Đóng gói trên máy phát triển (cần `npm install` trước):

```bash
copy pack.config.example.json pack.config.json            # một lần: sửa "masterUrl" thành địa chỉ Master thật
npm run pack:agent                                        # tạo release/opshub-agent-v<phiên bản>.zip (khoảng 40 MB)
npm run pack:agent -- --master http://IP_KHAC:8080        # hoặc chỉ định địa chỉ khác (ưu tiên hơn file cấu hình)
```

- `pack.config.json` (không đưa vào git, vì chứa địa chỉ server): `masterUrl` (bắt buộc), tùy chọn `dataDir`, `out`. Còn để `IP_MASTER` của file mẫu thì lệnh báo lỗi.

- Gói chỉ có phần agent: `launcher/launcher.mjs` (bộ giám sát), `versions/<phiên bản>/agent` + `versions/<phiên bản>/node_modules` (`@opshub/shared`, `ws`, `playwright-core`), `current.json`, **`node/node.exe`** (chép từ Node đang chạy lệnh đóng gói, máy khách không cần cài Node), `Run-Agent.bat`, `HUONG-DAN.txt`, `agent.config.json`.
- Lệnh tạo thêm **`release/opshub-agent-<phiên bản>.update`** (khoảng 3 MB, không kèm `node.exe`): bản cập nhật để tải lên Master, xem mục "Cập nhật agent".
- `agent.config.json`: `masterUrl` (ghi lúc đóng gói), `dataDir` (mặc định `%LOCALAPPDATA%\OpsHub\agent`), tùy chọn `playwinExe`, `speedwinExe`, `speedwinPublicExe`, `playwinPublicExe`, `browserChannel`.
- Script chép theo danh sách cho phép và **từ chối đóng gói** nếu thấy `agent.json`, `state.json`, `agent.lock`, `.env`, `*.db`, thư mục `agent-data`/`data`. Tham số khác: `--out THƯ_MỤC`, `--data-dir ĐƯỜNG_DẪN`, `--no-node`, `--version x.y.z` (ghi đè phiên bản trong gói, không sửa `version.js` trong repo; dùng để thử), `--note "..."` (ghi chú bản phát hành, tối đa 500 ký tự, đi kèm file `.update`).
- Dùng `--master http://localhost...` thì có cảnh báo (máy khác không nối được).

Người dùng trên máy khách: Unblock file zip (Properties), giải nén, bấm đúp **`Run-Agent.bat`**. Lần đầu chỉ nhập mã enroll (trang Agent → Thêm agent: quản trị viên đặt tên agent rồi tạo mã; agent dùng đúng tên đó, không hỏi tên máy);
các lần sau bấm là chạy. Tên agent không được trùng agent đang có (không phân biệt hoa thường); agent đã thu hồi thì tên được dùng lại. Giữ cửa sổ mở để agent chạy, đóng là dừng. Lệnh bên trong: `node launcher/launcher.mjs --config agent.config.json`; bộ giám sát chạy `versions/<bản hiện tại>/agent/src/index.js start`.

- Danh tính nằm ở `%LOCALAPPDATA%\OpsHub\agent`, ngoài thư mục giải nén: cập nhật bản mới = xóa folder cũ, giải nén zip mới, **không phải enroll lại**.
- Bị thu hồi: xóa thư mục danh tính rồi chạy lại `Run-Agent.bat` với mã enroll mới. Không chép thư mục danh tính sang máy khác.

## Cập nhật agent (tự cập nhật từ Master)

Agent cài bằng zip từ bản **0.2.0** tự cập nhật được. Các bước:

1. Tăng `AGENT_VERSION` trong `apps/agent/src/version.js` (phải lớn hơn bản đang chạy), chạy `npm test`, rồi `npm run pack:agent -- --note "Bản này thay đổi gì"`.
2. Trên giao diện Master, trang **Cập nhật**: tải file `release/opshub-agent-<phiên bản>.update` lên. Ô **Ghi chú bản phát hành** tự điền từ `--note`; sửa được trước khi tải lên và sau đó (nút bút chì). Master kiểm phiên bản (phải lớn hơn mọi bản đã tải lên), tính sha256 và **ký bằng khóa Ed25519 của Master** (khóa đang dùng ký job).
3. Chọn bản, đánh dấu các agent, bấm **Cập nhật các máy đã chọn**. Nên thử vài máy trước rồi mới làm các máy còn lại. Máy offline sẽ cập nhật khi nối lại.
4. Mỗi agent: ngừng nhận việc mới (Master coi là bận, giao đợt trả 409 `agent_updating`), chờ việc đang chạy xong (tối đa 15 phút), tải bản về (xác thực bằng secret của agent, chỉ tải được đúng bản đích của mình), kiểm chữ ký + kích thước + sha256 + phiên bản trong code, giải nén vào `versions/<phiên bản>`, thoát mã 10.
5. Bộ giám sát (`apps/agent/launcher/launcher.mjs`) chạy bản mới **thử**: phải nối được Master trong 2 phút. Nối được thì Master hiện "Đã lên …". Không nối được, hoặc chết 3 lần liên tiếp, thì quay về bản trước, ghi bản lỗi vào `bad-versions.json` (không cập nhật lên bản đó nữa) và Master hiện lỗi; bấm **Thử lại** hoặc tải bản sửa lỗi mới hơn.

Bộ giám sát còn canh treo: agent không báo "còn sống" quá 60 giây thì bị tắt cả cây tiến trình (kể cả trình duyệt/PlayWin nó mở) rồi chạy lại. Agent dừng vì lỗi khác thì chạy lại sau 2, 4, … tối đa 60 giây; sập 5 lần trong 10 phút thì nghỉ 5 phút rồi mới chạy lại. Agent sập vì lỗi không lường trước (từ 0.4.0) thoát **mã 4** (trước đây Node thoát mã 1, bộ giám sát tưởng lỗi cấu hình nên không chạy lại). Ctrl+C/đóng cửa sổ, lỗi cấu hình, lỗi đăng ký, "đã có agent chạy" thì dừng hẳn. Giữ 2 bản trong `versions/` (bản hiện tại và bản trước).

Không tự cập nhật: agent chạy bằng `npm run agent -- run` (giao diện ghi "chạy bằng lệnh run"), `node.exe` và chính bộ giám sát (đổi thì gửi zip cài lại).

**Lưu bản trên Master và tự dọn**: file nằm ở `<DATA_DIR>/releases/<phiên bản>.zip` (mặc định `data/releases/`), thông tin + ghi chú trong bảng `releases`. Mỗi lần tải bản mới lên, Master tự xóa bản cũ, trừ **`RELEASE_KEEP` bản mới nhất** (mặc định 5) và mọi bản **agent chưa thu hồi còn dùng** (đang chạy, kể cả agent offline; hoặc là đích cập nhật chưa xong, kể cả đang lỗi chờ Thử lại). Mỗi lần tự xóa ghi nhật ký `release.prune`. Vẫn xóa tay được trên giao diện. Sửa lỗi thì phát hành bản số cao hơn (sửa tiến), không đẩy lại bản cũ.

**Dòng trạng thái của cửa sổ agent**: thanh tiêu đề cửa sổ (`Run-Agent.bat` hoặc terminal chạy `run`) hiện tóm tắt và tự cập nhật: `WinFleet Agent | <tên trên Master> | <kết nối> | <việc đang chạy / cập nhật / Rảnh> | Việc cuối: <loại> <kết quả> lúc HH:MM | v<phiên bản>`. Tên lấy từ tin `welcome` của Master. Code: `apps/agent/src/status.js` (định dạng), `opts.onStatus` của `createAgent`; bộ giám sát đặt tiêu đề khi agent không chạy (chạy lại, quay lui, đã dừng).

**Nâng một lần từ 0.1.0**: bản 0.1.0 chưa có bộ giám sát nên phải cài tay bản 0.2.0 trở lên: đóng cửa sổ agent, xóa thư mục cũ, giải nén zip mới, bấm `Run-Agent.bat`. Không phải đăng ký lại (danh tính nằm ở `%LOCALAPPDATA%\OpsHub\agent`).

**Rủi ro đã chấp nhận**: Master bị chiếm thì kẻ tấn công ký được bản cập nhật, tức chạy được code tùy ý trên mọi agent tự cập nhật (trước đây chỉ chạy được tác vụ trong whitelist). Giảm thiểu: chỉ cập nhật khi quản trị viên bấm, có hộp xác nhận và nhật ký; phiên bản phải tăng dần (không gửi lại bản cũ đã ký được); chữ ký tách miền với chữ ký job. Trước khi đưa Master ra Internet: TLS, token mạnh; về sau tách khóa ký bản phát hành ra máy build (xem `docs/03-quyet-dinh.md`).

## Cấu trúc

```
packages/shared   giao thức, danh mục tác vụ + kiểm tra tham số, ký/kiểm chữ ký
apps/master       BE NestJS + TypeORM + PostgreSQL (src/, xem docs/05-backend.md), giao diện React (web/)
apps/agent        kết nối, nhận job, chạy tác vụ whitelist, hộp thư đi bền; lệnh start/khóa (src/start.js, src/lock.js);
                  tự cập nhật (src/updater.js); bộ giám sát của bản zip (launcher/launcher.mjs); mẫu gói (pack/)
scripts/          pack-agent.js: đóng gói agent thành zip
test/             test đầu-cuối (e2e.test.js), test PlayWin/Viva88 giả, test chế độ dev, đóng gói (agent-pack), tự cập nhật (update)
```

## Thêm một tác vụ mới

1. Khai báo trong `TASK_CATALOG` (`packages/shared/src/protocol.js`): tên, tiêu đề, hàm `validate` cho tham số.
2. Viết handler `apps/agent/src/tasks/<ten>.js` có `type`, `timeoutMs`, `run(params, ctx)`; trả `{ status: 'ok'|'fail'|'needs_human', data, error }`.
3. Đăng ký trong `apps/agent/src/tasks/index.js`.
4. Với tác vụ có tác động: **ghi xong phải đọc lại để xác minh**, và trả `needs_human` khi gặp tình huống cần người.

Agent cũ đã enroll chỉ báo năng lực mới sau khi được khởi động lại bản mới (năng lực gửi lại ở mỗi lần nối).

## Sức khỏe máy agent (từ bản 0.4.0)

Các máy server cấu hình khác nhau, nên agent **tự kiểm** và báo lên Master để có người vào xem, thay vì hỏng âm thầm. Code: `apps/agent/src/health.js`, `apps/agent/src/crash.js`.

- **Lúc kiểm**: sau khi nối Master (ở nền), mỗi 10 phút, và sau mỗi job không thành công. Chỉ gửi Master (tin `health`) khi kết quả đổi (mục + mức) hoặc đã 1 giờ.
- **Các mục** (Ổn / Cảnh báo / Lỗi, kèm câu chỉ cách xử lý):

  | Mục | Cảnh báo | Lỗi |
  |---|---|---|
  | Đồng hồ máy so với Master | lệch > 1 phút | lệch > 10 phút |
  | Ổ đĩa trống (ổ chứa thư mục danh tính) | < 2 GB | < 300 MB |
  | Quyền ghi thư mục danh tính (và thư mục cài của bản zip) | | không ghi được, hoặc lần ghi kết quả gần nhất lỗi |
  | File trạng thái `state.json` | | hỏng (trong 24 giờ) |
  | Phiên Windows | màn hình đang khóa | phiên dịch vụ (không có màn hình) |
  | RAM trống | < 500 MB | < 200 MB |
  | Windows | cũ hơn Windows 10 / Server 2016 | |
  | PlayWin, trình duyệt (chỉ khi agent có việc tương ứng) | không tìm thấy | |
  | Sập gần đây | agent sập trong 24 giờ | |

- **Kiểm trước job**: ổ còn < 300 MB hoặc không ghi được thì job trả `needs_human` kèm `preflight` (danh sách mục không đạt), không mở gì. Việc cần màn hình (`needsDesktop: true`: PlayWin, Viva88) ở phiên dịch vụ cũng vậy. Màn hình khóa **không chặn** (điều khiển qua CDP thường vẫn chạy khi khóa), chỉ cảnh báo.
- **Lệch giờ**: agent đo độ lệch so với `serverTime` của Master lúc nối và kiểm hạn job theo giờ Master, nên máy chỉnh sai giờ vẫn nhận đúng job. Từ chối vì hết hạn thì lỗi ghi `expired (giờ máy lệch Master ~X giây)`.
- **`state.json` hỏng**: đổi tên thành `state.corrupt-<thời gian>.json` (giữ để điều tra), bắt đầu trống và báo Lỗi; không im lặng làm lại. Ghi lỗi (đầy đĩa) không làm sập agent.
- **Agent sập**: ghi `last-crash.json` (thời điểm, bản, lý do, dòng code) vào thư mục danh tính rồi thoát mã 4; bộ giám sát chạy lại. Treo hoặc thoát mã lạ thì bộ giám sát ghi thay. Lần nối sau agent gửi tin `crash`, đổi tên file thành `last-crash.sent.json`.
- **Master**: cột `agents.health`, `agents.last_crash`, `agents.offline_alert`. Nhật ký: `agent.health_error` (khi chuyển sang có lỗi), `agent.health_ok` (hết lỗi), `agent.crash`, `agent.offline_long` (mất kết nối quá 30 phút, ghi một lần; tính từ lúc Master chạy để Master vừa bật lại không báo nhầm).
- **Giao diện**: trang Agent có nhãn "N lỗi máy" (đỏ) / "N cảnh báo" (vàng), bấm hoặc menu ⋯ → **Sức khỏe máy** để xem từng mục; thêm "Đã đăng ký, chưa từng kết nối" và "Mất kết nối lâu". Tổng quan có thẻ **Máy cần kiểm tra**. Giao việc cảnh báo đỏ khi agent đang báo lỗi (không chặn). Câu chỉ cách xử lý do agent gửi nên chỉ có tiếng Việt.
- **Thử tay** (chỉ khi `NODE_ENV=test`): `OPSHUB_TEST_CLOCK_OFFSET_MS` giả giờ máy lệch (không đổi giờ máy thật), `OPSHUB_TEST_CRASH_AFTER_MS` giả agent sập một lần.
- `Run-Agent.bat` in gợi ý theo mã thoát (1 đăng ký, 2 cấu hình, 3 đã có agent chạy, khác: chụp màn hình gửi quản trị) và giữ cửa sổ mở.

## Giới hạn hiện tại của bản thử nghiệm

Cần làm trước khi dùng thật:

- **TLS:** đang chạy HTTP/WS thường. Đặt sau reverse proxy có TLS (Caddy/nginx) và dùng `wss://`, vì secret agent đi qua đường này. Sau đó nâng lên mTLS.
- **Secret agent** đang lưu dạng chữ trơn trong `agent.json`. Về sau dùng DPAPI của Windows.
- **Admin token** là một token chung, chưa có tài khoản, vai trò, 2FA; chưa giới hạn tốc độ thử enroll/đăng nhập.
- **PostgreSQL** là nơi lưu dữ liệu của Master (từ 2026-12-30, thay SQLite).
- Chưa có **lịch chạy/workflow/canary tự động**, chưa có Telegram. Tự cập nhật agent ký bằng khóa của Master (chưa có khóa phát hành riêng).
- Tác vụ hết thời gian chỉ được báo `fail`; tiến trình tác vụ không bị hủy cưỡng bức.

## Bước tiếp theo đề xuất

1. Có tài khoản PlayWin đúng: chạy `app.playwin.login` để thấy màn hình thành công thật, chỉnh cách nhận biết thành công.
2. Khảo sát nơi RunningWin lưu cấu hình (Process Monitor) để quyết định cách làm SRS-02/03.
3. Scheduler + workflow có thứ tự và chạy theo đợt (canary) cho chuỗi 11:00; cảnh báo Telegram.
