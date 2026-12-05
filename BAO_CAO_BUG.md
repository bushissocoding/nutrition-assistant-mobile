# Báo cáo rà soát mã nguồn và bảo mật

Ngày rà soát: 2026-11-27  
Phạm vi: ứng dụng Expo/React Native, API Express, worker, cấu hình Android, dependency lockfile và migration Supabase trong repository hiện có. Đây là rà soát mã tĩnh kết hợp các kiểm tra có thể chạy trong môi trường hiện tại; không phải chứng nhận bảo mật hay kiểm thử production.

## Tổng hợp

| Mức độ | Số lỗi xác nhận |
|---|---:|
| P1 | 0 |
| P2 | 2 |
| P3 | 0 |
| **Tổng** | **2** |

Không ghi nhận lỗi P1. Hai lỗi P2 bên dưới có bằng chứng trực tiếp trong mã và ảnh hưởng đến nền tảng/luồng phát hành tương ứng. Các hạng mục chưa thể xác minh bằng runtime được liệt kê riêng, không tính vào số lỗi.

## Lỗi đã xác nhận

### BUG-001 — P2 — Phiên đăng nhập web mất khi tải lại trang

- **Trạng thái:** Đã xác nhận; ảnh hưởng khi chạy web (`npm run web`).
- **Vị trí:** [secure-storage.web.js](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/app/src/services/secure-storage.web.js:1), được dùng bởi [auth-client.js](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/app/src/services/auth-client.js:2).
- **Nguyên nhân và bằng chứng:** Adapter web lưu SecureStore vào `new Map()` trong bộ nhớ JavaScript; `getItemAsync`, `setItemAsync`, `deleteItemAsync` chỉ đọc/ghi/xóa Map. Trong khi đó Supabase Auth cấu hình `persistSession: true` và dùng adapter này. Kiểm thử `secure-storage.web.test.js` cũng xác nhận storage chỉ tồn tại trong phiên JavaScript hiện tại.
- **Tình huống phát sinh:** Người dùng đăng nhập web rồi tải lại trang, đóng tab, hoặc khởi động lại trình duyệt.
- **Hậu quả:** Phiên không được khôi phục sau khi trang khởi động lại; người dùng phải đăng nhập lại và có thể mất trạng thái luồng đang làm. Điều này không ảnh hưởng đến SecureStore native trên Android/iOS.
- **Hướng khắc phục:** Nếu web là nền tảng được hỗ trợ, chọn cơ chế persist phiên phù hợp với mô hình đe dọa web (ví dụ cookie HttpOnly qua backend/BFF hoặc storage web có kiểm soát), đánh giá rủi ro XSS trước khi lưu token phía client, rồi bổ sung kiểm thử tải lại trang. Nếu web không nằm trong phạm vi hỗ trợ, bỏ/ẩn entry point web và ghi rõ giới hạn nền tảng.

### BUG-002 — P2 — Bản Android `release` ký bằng debug keystore mặc định

- **Trạng thái:** Đã xác nhận trong cấu hình; rủi ro xuất hiện khi tạo/phân phối build release.
- **Vị trí:** [build.gradle](/C:/Qun/Project-Code/F-TDTT-LAB/nutrition-assistant-mobile/android/app/build.gradle:115).
- **Nguyên nhân và bằng chứng:** Cấu hình `buildTypes.release` đặt `signingConfig signingConfigs.debug`, dùng khóa debug mặc định Android (thông tin khóa mặc định được biết công khai). Phần chú thích trong cùng file cũng lưu ý cần tạo keystore riêng cho phát hành.
- **Tình huống phát sinh:** Build APK/AAB release từ cấu hình hiện tại và đưa cho người dùng hoặc cửa hàng ứng dụng.
- **Hậu quả:** Bản phát hành không có khóa ký riêng được kiểm soát bởi chủ sở hữu; bất kỳ ai có debug key mặc định đều có thể ký gói cùng chứng thư, gây rủi ro chuỗi cung ứng/cập nhật và không đáp ứng quy trình phát hành an toàn. Đây là lỗi cấu hình phát hành, không ngăn build debug.
- **Hướng khắc phục:** Cấu hình signing release bằng khóa riêng được quản lý an toàn ngoài source control (hoặc signing do CI/Play App Signing quản lý); không dùng debug keystore cho bản phân phối. Kiểm tra chứng thư của artifact release trước khi phát hành.

## Lỗi tiềm ẩn và cảnh báo chưa xác nhận

- **UI test bị chặn bởi cài đặt dependency cục bộ:** `npm run test:ui -- --runInBand` chạy 26/28 suite, 144 test thành công; 2 suite `App.test.js` và `AppShell.test.js` không khởi chạy vì Node không tìm thấy `react-native-safe-area-context`. Package này được khai báo trong `package.json` và `package-lock.json`, nhưng `npm ls react-native-safe-area-context --depth=0` cho thấy package không được cài trong `node_modules` hiện tại. Chưa có bằng chứng đây là lỗi dependency của lockfile hoặc lỗi trên CI cài sạch; cần chạy lại sau `npm ci` trong môi trường được phép cài dependency.
- **Dependency audit:** `npm audit --audit-level=high` hoàn tất với `found 0 vulnerabilities`. Kết quả chỉ phản ánh advisory có trong npm registry tại thời điểm chạy và không chứng minh dependency không có lỗ hổng chưa công bố.
- **Không xác nhận các cảnh báo trong ảnh đính kèm:** Mã hiện tại giới hạn upload ảnh đồng thời ở 2 request trong mỗi process và giới hạn body upload ở 8 MiB; luồng xóa tài khoản dọn file Storage trước khi xóa Auth user; migration mới có cơ chế staged/cancelled upload và cleanup. Vì vậy các mô tả trong ảnh về 180 upload đồng thời, file mồ côi khi xóa tài khoản và advisory minimatch không được tính là lỗi hiện tại. Audit hiện không báo lỗ hổng.
- Không phát hiện lỗi con trỏ kiểu use-after-free/double-free trong mã đã rà soát; ứng dụng/API dùng JavaScript/TypeScript và native Android Kotlin, không có mã C/C++ ứng dụng được tìm thấy trong phạm vi source.

## Kiểm tra đã chạy

- `npm run test:unit`: đạt, **359/359 tests**.
- `npm run test:api`: đạt, backend smoke tests passed.
- `npm run test:ui -- --runInBand`: **144/144 test đã chạy đều đạt**, nhưng 2 suite không khởi chạy vì thiếu module cục bộ như mô tả trên; toàn bộ lệnh kết thúc lỗi.
- `npm run catalog:validate`: đạt.
- `npm run catalog:fixture`: đạt.
- `npm audit --audit-level=high`: đạt, 0 vulnerabilities được npm báo cáo.
- Không chạy Expo export hoặc Android release build vì các lệnh này tạo artifact ngoài file báo cáo, trái với giới hạn không tạo file khác của yêu cầu.

## Phần chưa thể kiểm tra

- Chưa chạy migration và pgTAP trên Supabase/PostgreSQL cục bộ; Supabase CLI không hiện diện trong môi trường. Docker có mặt nhưng chưa khởi động/không được dùng để dựng stack.
- Chưa chạy integration journey có Auth/RLS/Storage thực tế, kiểm thử trên thiết bị/emulator, hoặc xác minh native OCR và hành vi hệ điều hành.
- Chưa thực hiện kiểm thử tải nhiều process/máy chủ, fuzzing, penetration test, xác minh cấu hình nhà cung cấp (Supabase, PayOS, Expo Push, OpenAI), hay kiểm tra deployment/secret ngoài repository.
- Không chạy trọn vẹn Expo bundle/build và Android release build; do đó chưa thể kết luận toàn bộ nền tảng build được từ đầu trong môi trường cài dependency hiện tại.

## Xác nhận thay đổi

Không sửa mã nguồn, cấu hình, dependency, migration, database hay cấu trúc dự án. Chỉ tạo/cập nhật file báo cáo `BAO_CAO_BUG.md` theo yêu cầu. Không có thay đổi nào được thực hiện đối với các file mã nguồn được theo dõi trong Git.
