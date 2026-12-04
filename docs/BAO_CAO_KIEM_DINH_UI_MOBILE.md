# Báo cáo kiểm định giao diện và điều hướng mobile

- Ngày rà soát: 29/11/2026 (Asia/Saigon)
- Phạm vi: ảnh tham chiếu trong `assets/design/ui-reference/UI`, giao diện React Native trong `app/src`, định tuyến ở `app/src/app/AppShell.js`, và đặc tả hiện có.
- Cách rà soát: kiểm tra tĩnh mã giao diện/luồng, xem toàn bộ ảnh tham chiếu bằng bảng tổng hợp, chạy các kiểm tra bắt buộc trong `CONSTRAINTS.md`. Không sửa mã nguồn hay ảnh gốc.
- Giới hạn: môi trường không có `adb`, `emulator`, `ANDROID_HOME` hoặc `ANDROID_SDK_ROOT`; chưa thể kiểm tra thao tác trên thiết bị/emulator Android. Không có dịch vụ Supabase/PayOS, danh sách nhà cung cấp đã xác minh hoặc quyền dùng dữ liệu dinh dưỡng để kiểm thử các luồng live.

## PHẦN 1: TỔNG QUAN

### Tài liệu và màn hình đã kiểm tra

- Đã xem **58 ảnh PNG** trong `assets/design/ui-reference/UI`, thuộc 18 nhóm đánh số từ 1 đến 18.
- Các tên `5-1.png` và `Profile.png` được nhắc trong báo cáo UI/UX cũ không có trong thư mục ảnh được chỉ định nên không thể xác nhận.
- Đối chiếu các ảnh với các feature hiện có: onboarding, home, meal planning, grocery, diary, dashboard, profile, chat, notifications, settings, medical record, personalization và appointments.
- `docs/DANH_GIA_UI_UX.md` và các `BAO_CAO_*.md` ở thư mục gốc đã tồn tại dưới dạng chưa được Git theo dõi. Báo cáo này không sửa các tệp đó.

### Luồng hiện có

1. **Vào ứng dụng và tạo tài khoản:** khởi động → chào mừng → đăng nhập/đăng ký/khôi phục mật khẩu → đồng ý xử lý dữ liệu → đánh giá hồ sơ → trang chủ. Khi tài khoản chưa tải được, có trạng thái lỗi, thử lại và đăng xuất.
2. **Ghi nhật ký:** trang chủ hoặc tab Nhật ký → tìm thực phẩm → chọn khẩu phần/bữa/ngày/giờ → xác nhận lưu → xem hoặc sửa/xóa bản ghi. Lỗi tải/lưu có thông báo và thao tác thử lại; xóa có xác nhận.
3. **Thực đơn và đi chợ:** trang chủ → Thực đơn → xem mẫu được gắn nhãn hoặc yêu cầu tạo thực đơn → kết quả khả thi → tạo danh sách đi chợ. Danh sách đã có sẽ yêu cầu xác nhận trước khi thay thế. Dữ liệu nguồn thực phẩm hiện chưa được cấp quyền, nên tìm kiếm và tạo thực đơn từ catalog thật chưa sẵn sàng.
4. **Báo cáo:** trang chủ → Chỉ số/Báo cáo → chọn ngày và chỉ số → xem dữ liệu nhật ký theo ngày; biểu đồ giữ dữ liệu thiếu ở dạng chưa có thay vì tự tạo giá trị.
5. **Đặt lịch:** trang chủ → nhà cung cấp đã xác minh → chi tiết → ngày/giờ trống → thông tin người khám và đồng ý chia sẻ → giữ chỗ → trang thanh toán PayOS → kiểm tra xác nhận → lịch hẹn. Có các nhánh quay lại, hủy giữ chỗ/lịch và thông báo trạng thái.
6. **Tin nhắn:** tab Trò chuyện → trợ lý hoặc hội thoại gắn với lịch hẹn. Màn hình hội thoại có nút quay lại và ẩn thanh tab chính.
7. **Cá nhân và dữ liệu:** tab Hồ sơ → thông tin cá nhân, cài đặt/quyền riêng tư, hỗ trợ, phương thức thanh toán, cá nhân hóa, hồ sơ y tế; tùy chọn OCR yêu cầu xác nhận kết quả trước khi lưu.
8. **Thông báo:** trang chủ → thông báo; mở thông báo dẫn đến lịch hẹn/tin nhắn phù hợp; có lọc tin chưa đọc, đánh dấu đã đọc và tải lại.
9. **Nhà cung cấp:** từ màn đặt khám → đăng ký hồ sơ → chờ nhà vận hành xác minh; chỉ tài khoản đã xác minh mới mở lịch và quản lý lịch hẹn.

### Đánh giá chung

Thanh tab chính trong mã hiện tại nhất quán: Trang chủ, Trò chuyện, Hồ sơ, Báo cáo. Nhiều màn có trạng thái tải, rỗng, lỗi và thử lại; các thay đổi/xóa quan trọng có xác nhận. Nhiều vấn đề trong bộ ảnh cũ đã được thay bằng luồng khác trong mã, nên ảnh hiện không còn là bản chuẩn đủ tin cậy để nghiệm thu giao diện hiện tại.

Kết luận: **đáp ứng một phần**. Luồng cốt lõi được nối tương đối đầy đủ ở mã và có kiểm thử thành phần, nhưng còn lỗi điều hướng/phản hồi cụ thể và kiểm thử UI bắt buộc chưa đạt. Nghiệm thu trên thiết bị thật chưa thực hiện được. Việc tạo kế hoạch dinh dưỡng, tra cứu thực phẩm và đặt lịch live vẫn phụ thuộc dữ liệu/quyền truy cập và dịch vụ bên ngoài.

## PHẦN 2: KẾT QUẢ KIỂM ĐỊNH TỪNG MÀN HÌNH

| Nhóm màn hình (ảnh tham chiếu) | Đã đáp ứng trong mã hiện tại | Chưa đáp ứng / cần lưu ý | Trạng thái |
|---|---|---|---|
| 1.1–1.3 Khởi động | Có tiến trình, chuyển qua màn chào và nút bỏ qua. | Dòng “Lắc màn hình để tương tác” không tương ứng thao tác nào trong `LaunchScreen`; có thể khiến người dùng chờ hoặc lắc vô ích. | Đáp ứng một phần |
| 2 Chào mừng | Có lựa chọn đăng nhập/đăng ký và cảnh báo nếu dịch vụ tài khoản chưa cấu hình. | Ảnh và mã đều dùng tên CLINICARE, trong khi tên repo/sản phẩm là Nutrition Assistant; tagline hiện tại “Trung Tâm Dữ Liệu” không nói rõ sản phẩm dinh dưỡng. Cần chốt định vị/tên hiển thị. | Đáp ứng một phần |
| 3.1–3.4 Đăng nhập/đăng ký/khôi phục | Mã có liên kết quên mật khẩu, đổi chế độ đăng nhập/đăng ký, lỗi nhập/gửi và các nhánh email/SMS. | Luồng nhận mã/email thực tế phụ thuộc cấu hình Supabase và nhà cung cấp SMS; chưa kiểm tra live. Ảnh 3.x là thiết kế cũ, không xác nhận bố cục code hiện tại. | Chưa đủ dữ liệu live |
| 4.1–4.8 Đánh giá hồ sơ | Có nhiều bước, kiểm tra dữ liệu, dị ứng dạng danh sách, nút quay lại/tiếp tục và chú thích không chẩn đoán. | Chưa có yêu cầu nghiệp vụ đủ rõ để kết luận một tình trạng bệnh duy nhất là thiếu; cần xác nhận nếu muốn nhiều bệnh đồng thời. Chưa kiểm tra kích thước chữ/màn hình nhỏ trên thiết bị. | Đáp ứng một phần |
| 5 Trang chủ | Tám lối tắt tới chức năng, thông báo/cài đặt, ngày nhật ký, báo cáo và thử tải lại. Không còn nhắc uống thuốc trong mã Home hiện tại. | Tên tháng và ngày trong tuần vẫn dùng tiếng Anh giữa giao diện tiếng Việt. | Đáp ứng một phần |
| 6 Báo cáo | Metric chọn động, biểu đồ 7 ngày từ dữ liệu API, trạng thái rỗng/lỗi/thử lại, chú thích dữ liệu ước tính. Trục không bị cố định ở thang kcal khi chọn protein như ảnh cũ. | Nếu tải tùy chọn cá nhân hóa thất bại, đối chiếu mục tiêu đã xác nhận bị tắt âm thầm; người dùng không được báo hoặc thử lại. | Đáp ứng một phần |
| 7.1–7.2 Trò chuyện | Có hộp thư, trợ lý có đồng ý riêng, chat nhà cung cấp theo lịch đủ điều kiện và nút quay lại; thanh tab ẩn trong hội thoại. | Cấu hình AI/dịch vụ và hội thoại nhà cung cấp chưa thể xác minh live. Tài liệu ảnh dùng nội dung mẫu không được xem là nội dung đang chạy. | Chưa đủ dữ liệu live |
| 8.1–8.2 Hồ sơ cá nhân | Có hồ sơ tài khoản, chỉnh sửa thông tin và quay lại; tab Hồ sơ được đánh dấu khi vào màn cài đặt/hồ sơ con. | Ảnh cũ không còn phản ánh đầy đủ màn hình hiện tại. | Đáp ứng |
| 9 Thông báo | Có tải, lọc chưa đọc, đánh dấu đã đọc, rỗng, lỗi và thử tải lại. | Nếu thao tác đánh dấu một thông báo là đã đọc lỗi, code vẫn điều hướng đi; lỗi vừa đặt có thể biến mất khi màn hình unmount. | Đáp ứng một phần |
| 10.1–10.7 Cài đặt/hỗ trợ | Có trang con và quay lại, FAQ, quyền riêng tư, tùy chọn thông báo và modal đăng xuất với “Ở lại”/“Đăng xuất”. | Ảnh 10.7 cũ chỉ có nút đăng xuất, nhưng mã hiện tại đã có cách hủy. Không nên coi ảnh cũ là trạng thái hiện hành. | Đáp ứng |
| 11.1–11.8 Đặt khám | Có danh sách nhà cung cấp, chi tiết, giờ trống, form, đồng ý chia sẻ, giữ chỗ và lịch của tôi; có lỗi/rỗng/thử lại/hủy. | Danh sách chỉ dùng được khi có nhà cung cấp đã xác minh và lịch trống; chưa có dữ liệu live. Khi chat từ lịch hẹn được mở trong route `appointments`, quay lại có thể khởi tạo lại màn Appointment ở trang nhà cung cấp thay vì trang danh sách lịch (xem BUG-02). | Đáp ứng một phần |
| 12.1–12.4 Thanh toán | Mã dùng hosted PayOS, lấy số tiền từ lịch giữ chỗ, hiển thị trạng thái chờ/thành công/thất bại/hết hạn và nút xem lịch sau khi xác nhận. | Ảnh thanh toán bằng thẻ trong bộ cũ không phải luồng mã hiện tại. Merchant/PayOS live chưa được cấu hình và xác minh. | Chưa đủ dữ liệu live |
| 13.1–13.4 Lịch hẹn | Có nhóm sắp tới/đã khám/đã hủy, ngày giờ, trạng thái, hủy có xác nhận và đường tới nhà cung cấp. | Chưa thấy màn đánh giá trong mã hiện tại; không thể kết luận đó là thiếu nghiệp vụ khi chưa có yêu cầu nghiệp vụ về đánh giá. | Đáp ứng một phần |
| 14.1–14.2 Thực đơn | Mẫu được gắn nhãn minh họa; kết quả có khẩu phần/nguồn, cảnh báo, lỗi và thử lại. | Catalog thực phẩm thật đang rỗng/chờ quyền, nên tìm kiếm và tạo thực đơn khả thi không hoàn thành ở cấu hình hiện tại. Mô tả thực phẩm dựa trên mockup cũ không phản ánh catalog hiện hành. | Chưa đáp ứng cho luồng live |
| 15.1–15.2 Đi chợ/kho nhà | Có kho, tìm/thêm tên tự nhập được đánh dấu không dùng tính dinh dưỡng, danh sách từ kế hoạch, sửa/xóa/xác nhận thay danh sách. | Tạo danh sách phụ thuộc kế hoạch đã lưu; với catalog hiện rỗng, luồng từ kế hoạch không thể hoàn tất mới. | Đáp ứng một phần |
| 16.1 Hồ sơ y tế | Có màn hồ sơ riêng và điều kiện đồng ý lưu dữ liệu; mã không dùng các thẻ giả định cũ làm căn cứ giá trị dinh dưỡng. | OCR/tải ảnh cần kiểm thử trên thiết bị thật và dịch vụ lưu trữ đã cấu hình. | Chưa đủ dữ liệu live |
| 17.1–17.4 Cá nhân hóa/OCR | Có lưu lựa chọn, trạng thái lỗi/tải lại, chụp/chọn ảnh, rà soát trường nhận dạng và xác nhận trước khi lưu. | Mã OCR native, camera và tải ảnh chưa được xác minh trên thiết bị. | Chưa đủ dữ liệu thiết bị |
| 18.1–18.3 Nhật ký | Có chọn ngày, tìm món nguồn, chỉnh khẩu phần, xác nhận lưu, sửa/xóa và trạng thái rỗng/lỗi. Tab báo cáo/chat/profile hiện theo một cấu hình chung trong `routes.js`; ảnh 18.3 cũ không trùng. | Dữ liệu thực phẩm nguồn chưa sẵn sàng nên thao tác thêm thực phẩm có thể không cho kết quả nghiệp vụ ở cấu hình hiện tại. | Đáp ứng một phần |

## PHẦN 3: KẾT QUẢ KIỂM ĐỊNH LUỒNG

### Luồng hợp lý

- Onboarding dùng consent trước khi xử lý hồ sơ và có nhánh lỗi tải tài khoản.
- Nhật ký yêu cầu ngày/giờ/khẩu phần, xác nhận khi xóa và không tự điền tổng dinh dưỡng từ dữ liệu thiếu.
- Đi chợ cảnh báo trước khi thay danh sách hiện có; thông tin tự nhập bị loại khỏi tính toán dinh dưỡng.
- Đặt lịch có bước chọn slot, đồng ý chia sẻ thông tin đặt lịch, giữ chỗ, checkout bên ngoài và đối chiếu trạng thái thanh toán với máy chủ.
- Đăng xuất có bước xác nhận và lựa chọn ở lại; thu hồi consent và xóa tài khoản được tách biệt, tránh nhầm thu hồi consent với xóa dữ liệu.
- Tab chính được định nghĩa một lần; các màn chat và tạo thực đơn ẩn thanh tab theo chủ đích.

### Luồng chưa đầy đủ hoặc bị đứt

- **BUG-02:** mở chat từ lịch hẹn có thể không giữ lại trang lịch hẹn khi quay lại, do route ngoài chỉ lưu `appointments` còn tab con `appointments` là state nội bộ bị khởi tạo lại.
- **BUG-03:** lỗi đánh dấu đã đọc thông báo có thể mất khỏi UI vì màn hình vẫn chuyển hướng sau `catch`.
- **BUG-04:** lỗi tải tùy chọn cá nhân hóa trong Dashboard bị bỏ qua âm thầm; đối chiếu mục tiêu không hiện dù tài khoản có thể đã bật.
- **Giới hạn sản phẩm:** luồng tìm thực phẩm, tạo kế hoạch mới, danh sách đi chợ phát sinh từ kế hoạch và đặt lịch live chưa thể hoàn tất khi thiếu quyền catalog, roster nhà cung cấp đã xác minh và cấu hình dịch vụ ngoài. Đây là blocker dữ liệu/dịch vụ đã nêu trong tài liệu dự án, không phải lỗi layout đơn lẻ.

### Luồng quay lại

- Các màn form/chi tiết chính có nút quay lại rõ trong mã. Không tìm thấy xử lý Android hardware back (`BackHandler`) trong app shell/features. Vì chưa có thiết bị để bấm thử, chưa kết luận được hành vi thực tế, nhưng đây là hạng mục cần xác nhận; hiện ứng dụng dựa vào nút quay lại trong giao diện.

## PHẦN 4: DANH SÁCH VẤN ĐỀ

| ID | Mức độ | Màn hình/luồng | Bằng chứng và ảnh hưởng |
|---|---|---|---|
| BUG-01 | Medium | Home / ngày nhật ký | `HomeScreen.js` dùng `en-US` cho tên thứ; `home-calendar.cjs` dùng `en-US` cho tháng. Giao diện tiếng Việt chuyển sang các nhãn “Nov”, “Mon”, tạo cảm giác chưa hoàn thiện và làm giảm khả năng đọc nhanh. |
| BUG-02 | Medium | Chat nhà cung cấp từ lịch hẹn | `AppShell.js` lưu route ngoài `appointments`; `AppointmentScreen.js` giữ trang con bằng `useState(initialPage)`. Khi quay từ chat, component được dựng lại với `initialView='appointments'`, có thể mở trang nhà cung cấp thay vì danh sách lịch. Người dùng mất ngữ cảnh đang xem. |
| BUG-03 | Medium | Mở thông báo chưa đọc | `NotificationsScreen.js` bắt lỗi mark-read nhưng vẫn gọi điều hướng sau `finally`; trạng thái lỗi có thể biến mất cùng màn thông báo, khiến người dùng không biết cập nhật chưa thành công. |
| BUG-04 | Low | Dashboard / mục tiêu đã xác nhận | `DashboardScreen.js` bắt lỗi tải personalization rồi chỉ đặt cờ `false`. Người dùng không biết vì sao vùng đối chiếu mục tiêu biến mất và không có thao tác thử lại riêng. |
| BUG-05 | Low | Thương hiệu chào mừng | `WelcomeScreen.js` và splash hiển thị “CLINICARE / Trung Tâm Dữ Liệu”, còn README/spec gọi sản phẩm Nutrition Assistant. Cần xác nhận đây là thương hiệu chính thức hay nội dung còn sót; nếu không chủ ý, gây nhầm sản phẩm. |
| BUG-06 | Low | Splash đang tải | `LaunchScreen.js` nói “Lắc màn hình để tương tác” nhưng không có hành vi nhận lắc trong màn này. Đây là chỉ dẫn tương tác không có kết quả. |
| QA-01 | High (chặn nghiệm thu) | Bộ test UI | `npm run test:ui` thất bại 3/156 test trong `HomeScreen.test.js`. Các test tìm ngày “Mon 30” khi ngày môi trường là Chủ nhật 29/11; Home giới hạn chọn đến hôm nay, còn helper `getLocalWeek` tạo tuần Chủ nhật–Thứ bảy và test lấy ngày khác hôm nay nên chọn ngày tương lai. Cần sửa logic ngày của test để chọn ngày quá khứ/hợp lệ rồi chạy lại toàn bộ suite; chưa có kết quả pass để nghiệm thu. |
| QA-02 | Chưa xác minh | Android thật/emulator | Không có Android SDK/emulator trong môi trường; chưa kiểm tra back vật lý, vùng an toàn, bàn phím, cuộn nội dung, camera/OCR và checkout trở về app trên thiết bị. |

### Nhận xét về bộ ảnh tham chiếu

Ảnh đang có gồm nhiều mockup cũ không khớp với kiến trúc hiện tại: ví dụ 12.x mô tả nhập thẻ trong app nhưng mã dùng PayOS hosted checkout; 11.x dùng danh sách bác sĩ/giờ mẫu nhưng mã yêu cầu nhà cung cấp xác minh; 18.3 dùng thanh tab khác với `routes.js`; 5/6 có tiếng Anh và dữ liệu mẫu trong khi màn Home/Dashboard hiện dùng API tài khoản và có chú thích. Các ảnh 1.2, 2, 5, 6, 7.1, 10.7, 11.7, 12.x, 13.x, 14.x, 17.x và 18.x vẫn có thể hữu ích để tìm lỗi của chính mockup, nhưng không thể dùng làm bằng chứng rằng lỗi đó còn tồn tại trong mã hiện tại. Nên đánh dấu bộ ảnh là tham chiếu lịch sử hoặc cập nhật bộ ảnh chuẩn trước vòng nghiệm thu UI tiếp theo.

## PHẦN 5: ĐỀ XUẤT KHẮC PHỤC

| ID | Hiện trạng / nguyên nhân | Ưu tiên | Khắc phục đề xuất | Luồng sau sửa |
|---|---|---|---|---|
| BUG-01 | Home/month calendar phát nhãn tiếng Anh bằng locale `en-US`. | Medium | Dùng locale `vi-VN` nhất quán cho tháng, thứ và accessibility label; giữ format ngày dễ đọc trên chiều rộng mobile. | Trang chủ → chọn ngày có nhãn tiếng Việt → xem nhật ký ngày. |
| BUG-02 | State tab con lịch hẹn mất khi mở chat qua route AppShell rồi quay lại. | Medium | Lưu/khôi phục view nội bộ trước khi mở chat, hoặc tách route lịch danh sách thành route có initial view nhất quán; thêm kiểm thử hồi quy từ lịch → chat → quay lại. | Lịch hẹn → nhắn nhà cung cấp → quay lại đúng danh sách/lịch đã mở. |
| BUG-03 | UI điều hướng ngay cả khi đồng bộ trạng thái đã đọc lỗi. | Medium | Chỉ điều hướng sau khi đánh dấu thành công; khi thất bại giữ nguyên thông báo và hiển thị lỗi/thử lại. Nếu chủ ý vẫn điều hướng, đưa lỗi sang màn đích hoặc trạng thái bền vững khác. | Thông báo chưa đọc → mark-read thành công thì mở đích; thất bại thì ở lại để thử lại. |
| BUG-04 | Lỗi personalization bị chuyển thành `false` im lặng. | Low | Giữ trạng thái lỗi riêng, nêu rằng đối chiếu mục tiêu chưa tải được và có nút thử lại. | Dashboard → tải mục tiêu; nếu lỗi thì hiển thị retry thay vì âm thầm ẩn. |
| BUG-05 | Tên hiển thị chưa thống nhất giữa repo và giao diện. | Low | Chủ sản phẩm xác nhận tên/nhãn; cập nhật welcome, splash, tài liệu và ảnh tham chiếu theo một tên duy nhất. | Mở ứng dụng → nhận diện đúng một sản phẩm dinh dưỡng. |
| BUG-06 | Chỉ dẫn rung không có tương tác. | Low | Xóa câu chỉ dẫn hoặc triển khai hành vi rung có phản hồi rõ; không để lời mời thao tác vô hiệu. | Splash → người dùng thấy trạng thái tải trung thực, không thử thao tác không được hỗ trợ. |
| QA-01 | Test date chọn ngày tương lai không có trong dải Home. | High | Điều chỉnh test chọn ngày `< todayKey` có trong danh sách Home (hoặc cố định thời gian test), rồi chạy lại `npm run test:ui`. | Kiểm tra chọn ngày lịch sử, lỗi/thử lại và chống response cũ ổn định ở mọi ngày chạy. |
| QA-02 | Thiếu Android runtime. | Medium | Chạy smoke test trên emulator/thiết bị Android: onboarding, Home, tab, bàn phím/scroll, back, notification, booking chat-return, OCR/camera và checkout deep-link. | Xác nhận các luồng chính bằng thao tác thật thay vì chỉ render test. |

## PHẦN 6: LUỒNG SAU KHI ĐỀ XUẤT SỬA

Chỉ các nhánh cần thay đổi:

1. **Trang chủ/ngày:** `Home → chọn ngày (nhãn vi-VN) → nhật ký ngày`.
2. **Chat từ lịch:** `Lịch hẹn hiện tại → hội thoại nhà cung cấp → quay lại đúng trang lịch hẹn hiện tại`.
3. **Thông báo:** `Thông báo chưa đọc → đánh dấu đã đọc thành công → màn liên quan`; nếu thất bại: `Thông báo → lỗi + thử lại`, không tự rời màn.
4. **Mục tiêu dashboard:** `Dashboard → tải lựa chọn`; nếu lỗi: `lỗi hiển thị + thử lại`, không diễn giải lỗi tải thành lựa chọn tắt.
5. **Splash:** bỏ chỉ dẫn lắc không hoạt động hoặc làm cho thao tác có phản hồi đúng.
6. **Test:** cố định ngày hoặc chỉ chọn ngày hợp lệ quá khứ để test không phụ thuộc ngày chạy.

Các luồng còn lại giữ theo mã hiện tại; không đề xuất dựng lại điều hướng toàn ứng dụng.

## PHẦN 7: KẾT LUẬN

- **Luồng đã đạt:** onboarding có consent; Home có đường tới các feature; diary có CRUD và trạng thái; planner/grocery có cảnh báo dữ liệu mẫu/nguồn; đặt lịch có hold/checkout/trạng thái; chat và hồ sơ có đường quay lại; tab chính nhất quán trong mã.
- **Cần sửa trước nghiệm thu:** xử lý ba vấn đề UX xác nhận BUG-02/03/04 theo mức ưu tiên; ít nhất cần sửa test QA-01 và đạt lại `npm run test:ui` trước khi coi floor UI đã qua. BUG-01/05/06 là cải thiện nên làm để sản phẩm thống nhất và rõ ràng.
- **Chưa đủ dữ liệu:** thử nghiệm Android thật, OCR native, xác minh nhà cung cấp, PayOS live và hành vi khi catalog có dữ liệu được cấp quyền.
- **Có thể triển khai tiếp không?** Có thể tiếp tục phát triển prototype và sửa các lỗi được nêu. Chưa nên tuyên bố kiểm định UI hoàn tất/ready-to-release: bộ UI test bắt buộc chưa qua, thiết bị chưa được kiểm tra, và các gate dữ liệu/dịch vụ ngoài vẫn còn mở. Ranh giới demo/phi lâm sàng trong `CONSTRAINTS.md` cần tiếp tục được giữ.

## Kiểm tra riêng

| Lệnh | Kết quả |
|---|---|
| `npm run test:unit` | Pass: 359/359 test. |
| `npm run test:ui` | Fail: 3/156 test fail, cả 3 trong `HomeScreen.test.js`; 27/28 suite pass. Lý do và đề xuất ở QA-01. |
| `npm run test:api` | Pass: backend smoke tests. |
| Android emulator/device | Không chạy được: `adb`, `emulator`, `ANDROID_HOME`, `ANDROID_SDK_ROOT` không có trong môi trường. |

