# Báo cáo rà soát BUG lần 2

Ngày rà soát: 2026-11-27  
Phạm vi: source Expo/React Native, API/worker Node.js, migrations và cấu hình Supabase/Android trong repository. Báo cáo này chỉ liệt kê lỗi mới so với [báo cáo lần 1](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/BAO_CAO_BUG.md). Rà soát dựa trên source và cấu hình; chưa kiểm thử dịch vụ Supabase hoặc triển khai production.

## Tóm tắt

| Trạng thái | P1 | P2 | P3 | Tổng |
|---|---:|---:|---:|---:|
| Lỗi mới xác nhận | 0 | 1 | 0 | 1 |
| Lỗi tiềm ẩn có điều kiện cần xác minh | 0 | 0 | 1* | 1 |

\* P3 là mức sơ bộ cho lỗi push chỉ phát sinh khi có nhiều worker cùng chạy; không cộng vào tổng lỗi đã xác nhận.

## BUG mới đã xác nhận

### BUG-003 — P2 — Export tài khoản bị cắt sau giới hạn 1.000 bản ghi

- **Vị trí:** [server/src/services/account-lifecycle.js](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/server/src/services/account-lifecycle.js:99), đặc biệt các truy vấn tại dòng 102, 108, 125, 131, 150, 154, 160, 167, 184, 190 và 196; giới hạn API ở [supabase/config.toml](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/supabase/config.toml:10).
- **Nguyên nhân:** `exportAccount()` lấy các collection nhiều hàng mà không phân trang hoặc kiểm tra số hàng trả về. Cấu hình Supabase của repository đặt `api.max_rows = 1000`.
- **Bằng chứng:** Các truy vấn export kết thúc sau `.order(...)` hoặc `.in(...)`, không gọi `.range(...)`/phân trang; PostgREST trả tối đa 1.000 hàng theo cấu hình đã kiểm tra. Kết quả được ánh xạ thẳng vào DTO mà không báo phần còn lại bị lược bỏ. `GET /api/v1/me/export` trả DTO này thành công như một bản xuất đầy đủ.
- **Tình huống phát sinh:** Tài khoản có hơn 1.000 nhật ký bữa ăn, thông báo, tin nhắn, hồ sơ, bản kế hoạch, mục tủ thực phẩm/danh sách mua hàng, hoặc các hàng khác trong collection được xuất; các bảng con cũng có thể vượt ngưỡng.
- **Hậu quả:** File/bản xuất thiếu dữ liệu cũ hoặc một phần dữ liệu nhưng người dùng không nhận được dấu hiệu không đầy đủ. Với cấu hình Supabase kèm repository, đây là lỗi có thể tái hiện khi dữ liệu vượt ngưỡng; cấu hình project production bên ngoài repository chưa được xác minh.
- **Hướng khắc phục:** Phân trang từng collection bằng thứ tự ổn định và cursor/range, tải các bảng con theo từng batch ID, và chỉ trả kết quả hoàn chỉnh sau khi mọi trang đã lấy xong. Thêm test với trên 1.000 bản ghi và xác nhận số hàng/không trùng/không thiếu.

## BUG tiềm ẩn cần xác minh

### BUG-CANDIDATE-001 — P3 (sơ bộ) — Push worker có thể gửi trùng khi lease hết hạn lúc request bị treo

- **Trạng thái:** Có điều kiện; cần xác nhận deployment có chạy nhiều worker/process.
- **Vị trí:** [server/src/repositories/push-worker-repository.js](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/server/src/repositories/push-worker-repository.js:13), [server/src/services/expo-push-gateway.js](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/server/src/services/expo-push-gateway.js:19), [server/src/services/push-worker.js](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/server/src/services/push-worker.js:15), [supabase/migrations/202611240009_notifications_push.sql](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/supabase/migrations/202611240009_notifications_push.sql:274).
- **Nguyên nhân:** Repository claim lô 100 thông báo với lease 60 giây. `claim_push_outbox` cho phép claim lại hàng `leased` khi `lease_until < now()`. Request `fetch` đến Expo Push không đặt timeout/AbortSignal; sau khi gửi, worker mới ghi ticket vào database tuần tự.
- **Bằng chứng:** Migration cho phép reclaim khi lease hết hạn (dòng 285) và đặt lease từ `p_lease_seconds` (dòng 289); gateway chờ `fetchImpl` mà không giới hạn thời gian; worker gửi lô đã claim rồi ghi kết quả từng hàng. Vì thế một request kéo dài quá 60 giây để lô còn lease có thể cho phép process thứ hai claim và gửi lại cùng thông báo.
- **Tình huống phát sinh:** Có ít nhất hai process/instance push worker; một lần gọi Expo hoặc việc ghi ticket kéo dài quá lease.
- **Hậu quả:** Người dùng có thể nhận thông báo push trùng. Nếu chỉ chạy một worker, request bị treo trước hết làm worker đó ngừng xử lý lô tiếp theo cho tới khi fetch kết thúc; chưa có bằng chứng về cấu hình replica production.
- **Hướng khắc phục:** Giới hạn thời gian request thấp hơn lease và đảm bảo tổng xử lý batch nằm trong lease; hoặc gia hạn lease/heartbeat và gắn generation/lease token để chỉ worker đang sở hữu lease được ghi kết quả. Bổ sung test hai worker với gateway chậm để xác nhận không gửi trùng.

## Trạng thái xác minh lại lỗi cũ — không tính vào tổng mới

- Lỗi web session không tồn tại qua lần tải lại vẫn đúng trong code hiện tại: [secure-storage.web.js](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/app/src/services/secure-storage.web.js:1) vẫn giữ dữ liệu trong `Map()` của process JavaScript. Đây là BUG-001 trong báo cáo lần 1, không tính lại.
- Android `release` vẫn cấu hình ký bằng debug keystore tại [android/app/build.gradle](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/android/app/build.gradle:115). Đây là BUG-002 cũ, không tính lại.
- Các cảnh báo ảnh cũ về upload đồng thời và orphan Storage chưa được tái xác nhận: hiện có giới hạn 2 upload/process và parser giới hạn 8 MiB; luồng xóa tài khoản dọn cây Storage trước khi xóa Auth user, đồng thời migration/work thường trực dọn staged/orphan source. Chưa kiểm tra hành vi trên Supabase thật.
- Dependency audit lần này không báo advisory: `npm audit --audit-level=high` trả `found 0 vulnerabilities`. Không nâng cấp hoặc thay đổi thư viện.

## Kiểm tra và giới hạn

- Đã rà source theo các luồng account export/deletion, Auth, health-record upload/download/cleanup, push/payment workers, API middleware, migration/RLS, Expo platform resolution và Android build configuration; đối chiếu các bảng account export với `max_rows`.
- `npm run test:unit`: đạt, 359/359 tests.
- `npm run test:api`: đạt, backend smoke tests passed.
- `npm run catalog:validate` và `npm run catalog:fixture`: đạt.
- `npm audit --audit-level=high`: đạt, 0 vulnerabilities được registry báo cáo.
- `npm ls --depth=0` báo thiếu cài cục bộ `expo-splash-screen` và `react-native-safe-area-context`; cả hai vẫn được khai báo trong package manifest/lockfile. `npx --no-install expo install --check` dừng ở thiếu `expo-splash-screen`, nên chưa xác minh xong compatibility matrix Expo. Đây là thiếu dependency của môi trường hiện tại, chưa chứng minh lỗi ở lockfile hoặc clean install.
- Không chạy UI/build/Android build trong lượt này: cài dependency cục bộ đang thiếu; build có thể tạo artifact ngoài báo cáo và môi trường không có sandbox cô lập theo yêu cầu của workflow `security-audit`. Không cài, xóa hay nâng cấp package.
- Chưa chạy Supabase CLI/pgTAP, database/Storage integration, native emulator/device, kiểm thử tải hoặc xác nhận số replica worker production. `code-review` skill không áp dụng đúng workflow vì yêu cầu diff từ một fixed point, trong khi yêu cầu hiện tại là rà toàn bộ repository và không cung cấp fixed point.

## Xác nhận phạm vi thay đổi

Không chỉnh sửa source code, dependency, migration, cấu hình, database hoặc dữ liệu. Chỉ tạo file báo cáo `BAO_CAO_BUG_LAN_2.md`; các file khác không được chủ động tạo hoặc sửa trong lượt rà soát này.
