# Báo cáo rà soát giao diện và luồng Figma

Ngày rà soát: 27/11/2026  
Phạm vi: 58 ảnh PNG trong `assets/design/ui-reference/UI/` và đối chiếu với `spec/SPEC-full-app-v1.md`, `CONSTRAINTS.md`. Phiên này không có kết nối tới file/prototype Figma trực tiếp, nên không thể xác nhận prototype links, layer, comment hoặc trạng thái mới nhất. Các nhận xét dưới đây dựa trên ảnh được commit trong repo; các mục ghi “cần chốt” là câu hỏi thiết kế chứ chưa khẳng định lỗi.

## Tóm tắt để mở đầu buổi họp

1. Bộ ảnh đang trộn hai ngôn ngữ hình ảnh/nội dung khác nhau: các màn 1–13 và các màn mới 14–18; cần thống nhất bản nào là bản chuẩn.
2. Có lỗi nội dung hiển thị thấy ngay ở màn Thực đơn: Lorem ipsum, nhãn dinh dưỡng lặp/sai và nội dung tiếng Anh.
3. Luồng Thực đơn/Đi chợ/Hồ sơ y tế chưa khép kín hoặc chưa rõ điểm vào/điểm quay lại ở các ảnh hiện có.
4. Một số luồng quan trọng không có trạng thái xác nhận/empty/error/permission; cần quyết định phạm vi prototype và bổ sung nếu người dùng cần trình diễn hoàn chỉnh.
5. Kiểm tra prototype Figma trực tiếp vẫn cần làm trước khi chốt vì ảnh PNG không cho biết nút nào thật sự được nối.

## Lỗi/điểm cần sửa

| ID | Mức độ | Màn hình/bằng chứng | Vấn đề | Đề xuất chốt |
|---|---|---|---|---|
| F-01 | Cao | `14. Thực đơn/14.2.png` | Mô tả món còn nguyên văn mẫu “...Lorem ipsum...”. Đây là nội dung placeholder xuất hiện ở giao diện người dùng. | Thay bằng mô tả tiếng Việt thật, hoặc bỏ hẳn khối mô tả nếu chưa có nội dung. |
| F-02 | Cao | `14. Thực đơn/14.1.png` | Thẻ theo dõi macro có nhãn “Proteins” lặp nhiều lần; danh sách chỉ số không nhất quán (không thấy rõ chất béo/chất xơ trong khi protein lặp). “Calories Tracker”, “Macronutrient tracking”, “Time” còn tiếng Anh. | Chốt danh sách chỉ số (năng lượng, đạm, tinh bột, chất béo, chất xơ...) và dịch thống nhất sang tiếng Việt. |
| F-03 | Cao | `15. Đi chợ/15.1.png` | Màn đã có “Danh sách đi chợ” và các dòng mặt hàng nhưng nút lớn cuối màn vẫn là “Tạo danh sách đi chợ”, gây hiểu nhầm là chưa có danh sách/nhấn sẽ tạo danh sách thứ hai. Nút “Thêm” cạnh đó cũng chưa rõ thêm gì. | Đổi CTA theo trạng thái (ví dụ “Lưu thay đổi”/“Hoàn tất”) và đặt tên rõ cho thao tác thêm thủ công; xác định hành vi tạo mới/thay thế danh sách. |
| F-04 | Trung bình | `14. Thực đơn/14.1.png`, `14.2.png` | Bộ màn Thực đơn dùng tiếng Anh xen tiếng Việt, kiểu chữ/đổ bóng/thẻ nổi khác đáng kể so với các màn 15–18 và màn chính 5–13. Hai màn còn khác nhau cả cách đặt tiêu đề (“Lịch Ăn Hằng Ngày”, “FOOD”). | Chọn một bộ thiết kế chuẩn; đồng bộ ngôn ngữ, typography, màu, cách trình bày và tên màn. |
| F-05 | Trung bình | `14. Thực đơn/14.2.png` | Màn chi tiết món không thấy nút quay lại hoặc điều hướng về lịch ăn; người dùng có thể bị mắc ở màn chi tiết nếu không dựa vào cử chỉ hệ điều hành. | Thêm nút back theo mẫu chung và nối từ thẻ món ở 14.1 sang chi tiết rồi quay lại đúng vị trí/ngày. |
| F-06 | Trung bình | `5. Trang chủ/5.png` đối chiếu `6. Báo cáo/6.png` | Trang chủ có 8 shortcut nhìn thấy được nhưng không có shortcut “Báo cáo”; Báo cáo cũng không rõ được mở từ tab nào (thanh dưới của Home có nhà, chat, hồ sơ, nhật ký). Đặc tả yêu cầu hiển thị báo cáo dinh dưỡng và tám điểm vào chính (đặt khám, lịch hẹn, thực đơn, cá nhân hóa, đi chợ, nhật ký, hồ sơ y tế, chat). Home có các shortcut cho phần lớn luồng; Chat nằm ở tab dưới. Tuy vậy, ảnh chưa cho thấy đường mở màn Báo cáo 6.png. Đây là điểm cần xác nhận điều hướng, không phải bằng chứng thiếu một trong tám shortcut. | Chỉ rõ điểm vào Báo cáo (shortcut, tab, hoặc từ hồ sơ) và thêm/đổi icon/nhãn để người dùng tìm được. Nối thử từ Home đến Báo cáo và quay lại. |
| F-07 | Trung bình | `16. Hồ sơ y tế/16.1.png` đối chiếu `17. Cá nhân hóa/17.3.png`, `17.4.png` | Hồ sơ y tế chỉ có chỉ số và xét nghiệm gần nhất, không thấy nút thêm/tải/chụp hồ sơ; luồng chụp OCR và xem kết quả lại nằm trong nhóm Cá nhân hóa. Chưa rõ người dùng đi từ Hồ sơ y tế sang chụp và xác nhận kết quả bằng cách nào. | Quyết định OCR thuộc Hồ sơ y tế hay Cá nhân hóa; đặt CTA rõ, nối camera → rà soát kết quả → lưu/hủy → trở về hồ sơ. |
| F-08 | Trung bình | `16. Hồ sơ y tế/16.1.png` | Chỉ có trạng thái đã có chỉ số/xét nghiệm; chưa thấy màn hồ sơ trống, chưa có xét nghiệm, hoặc lỗi tải dữ liệu. Nút “Xuất PDF” xuất hiện nhưng chưa có xác nhận/kết quả/lỗi xuất. | Bổ sung hoặc đánh dấu ngoài phạm vi prototype các trạng thái empty/loading/error và kết quả xuất PDF. |
| F-09 | Trung bình | `13. Lịch hẹn/13.1–13.4.png`, `11. Đặt khám/11.1–11.8.png` | Có danh sách bác sĩ, chọn ngày/giờ, thông tin và lịch của tôi; nhưng các ảnh không cho thấy rõ liên kết từ chi tiết bác sĩ 11.2 đến chọn giờ/điền thông tin 11.7, cũng như kết quả sau hủy ở 13.4. | Nối/ghi chú prototype: danh sách → chi tiết → ngày/giờ còn trống → thông tin xác nhận → thanh toán → thành công → lịch của tôi; hủy → xác nhận hủy → trạng thái đã hủy. |
| F-10 | Trung bình | `11. Đặt khám/11.7.png`, `11. Đặt khám/11.8.png`, `12. Các thanh toán khác/12.1–12.4.png` | Có màn thông tin đặt, tóm tắt đặt, chọn thanh toán và thành công, nhưng ảnh chưa làm rõ chỗ nào là xác nhận cuối trước khi thanh toán, xử lý thanh toán thất bại/quay lại, hay thành công chỉ sau khi hệ thống xác nhận. | Chốt thứ tự và trạng thái: xem lại → xác nhận → thanh toán → thành công/thất bại/hủy; đảm bảo không báo thành công trước kết quả xác nhận thanh toán. |
| F-11 | Thấp | `7. Trò chuyện/7.1–7.2.png` | Có hai màn hội thoại/đề xuất nhưng không thấy trạng thái lần đầu dùng trợ lý, thông báo phạm vi phi lâm sàng/đồng ý chia sẻ, hoặc trạng thái không gửi được. | Nếu trợ lý là luồng được demo, thêm disclosure/consent trước lần gửi đầu và trạng thái lỗi/thử lại; nếu hai màn là chat bác sĩ, phân biệt rõ loại chat. |
| F-12 | Thấp | `4. Đánh giá sức khỏe toàn diện/4.1–4.8.png` | Có “Bỏ qua” ở các bước đánh giá nhưng không thấy màn giải thích dữ liệu thiếu, kết quả hoàn tất, đồng ý/consent, hoặc xác nhận kết thúc; chưa rõ bỏ qua từng trường có cho vào Home không. | Chốt trường nào bắt buộc/tùy chọn, hiệu ứng của “Bỏ qua”, bước consent và màn hoàn tất; nối 4.8 về Home hoặc luồng tương ứng. |
| F-13 | Thấp | `18. Nhật kí/18.1–18.3.png` | Nhóm Nhật ký 18.x có giao diện và thanh tab dưới khác nhóm 5–16. Lưu ý: 18.1 có nút back rõ ở góc trên trái; không ghi lỗi thiếu back. 18.2 cũng có back. Cần xác nhận đây là bộ UI mới thay thế hay chủ ý dùng tab khác. | Chốt 18.x thay thế hay bổ sung cho nhật ký cũ, thêm back nhất quán và thống nhất tab dưới. |

## Không nhất quán xuyên màn hình

- Thanh điều hướng dưới thay đổi giữa các nhóm: Home/Chat/Profile/Diary ở 5; một số màn đặt khám còn tab Đặt khám; màn Nhật ký 18 có cấu hình khác. Cần chốt bộ tab cố định, màn nào ẩn tab, và vị trí từng tab.
- Thứ tự/nhãn tab không ổn định giữa ảnh, icon-only không có trạng thái active nhất quán. Kiểm tra kích thước vùng bấm và nhãn hỗ trợ tiếp cận trong file Figma.
- Có bất nhất dữ liệu hồ sơ rõ ràng: onboarding 4.6 đang chọn tuổi 19, trong khi Hồ sơ y tế 16.1 hiển thị tên Kiên Phạm và tuổi 50. Cần xác nhận đây có phải cùng tài khoản demo; nếu cùng người dùng thì phải đồng bộ. Avatar bác sĩ khác nhau trong danh sách là hợp lý, chưa đủ căn cứ gọi là lỗi.
- Màn hồ sơ y tế có số đo, bệnh lý, dị ứng và xét nghiệm; theo giới hạn sản phẩm trong repo, cần làm rõ dữ liệu là ví dụ ước tính/nhập tay, không phải chẩn đoán hay khuyến nghị điều trị. Không dùng tên/ảnh/ngày khám của người thật khi trình diễn. Ngoài ra, cùng màn 16.1 có chỉ số “Protein 210–270g” nằm trong nhóm bệnh lý, giá trị này cần chủ sản phẩm xác nhận vì có thể là nội dung mẫu hoặc đơn vị/nhãn sai.
- Cần kiểm tra khả năng đọc ở kích thước điện thoại thực: một số nhãn, nội dung bác sĩ, chip và biểu đồ rất nhỏ trong bản xuất hiện tại.

## Luồng nên mở prototype để bấm thử trong họp

1. Mở app: splash → welcome → đăng nhập/đăng ký → quên mật khẩu/OTP → hoàn tất; kiểm tra cả back và lỗi nhập liệu.
2. Đánh giá: giới tính → chiều cao/cân nặng → tuổi → bệnh lý → dị ứng → consent/hoàn tất → Home; kiểm tra nút bỏ qua.
3. Home → Báo cáo / Nhật ký / Thực đơn / Đi chợ / Hồ sơ y tế / Cá nhân hóa / Chat / Lịch hẹn; xác nhận mọi shortcut có đích và có đường quay lại.
4. Thực đơn → xem chi tiết → quay lại → thêm bữa ăn vào nhật ký (nếu là chủ đích).
5. Đi chợ: thêm/xóa/sửa số lượng → lưu/tạo danh sách → trạng thái danh sách trống/đã có → chia sẻ/đặt giao hàng nếu còn trong scope.
6. Hồ sơ y tế → chụp/chọn ảnh → xem OCR → sửa/xác nhận hoặc bỏ → thấy bản ghi mới; hủy quyền camera và OCR lỗi.
7. Đặt khám: bác sĩ → lịch trống → thông tin → xem lại → thanh toán → thành công/thất bại → Lịch hẹn; hủy và đánh giá.
8. Thông báo/Cài đặt: mở thông báo → tới đúng lịch hẹn/hồ sơ; đổi thông báo, mật khẩu, xóa tài khoản có xác nhận và kết quả.

## Câu hỏi cần người thiết kế/chủ sản phẩm chốt

- Bộ 14–18 có phải bản mới thay cho phần tương ứng của 1–13 không? Nếu có, ảnh/bản cũ nào cần bỏ khỏi file chính để tránh dev dùng nhầm?
- Tab dưới chính thức gồm những tab nào và thứ tự nào? Màn nào dùng tab, màn nào dùng back riêng?
- Báo cáo dinh dưỡng mở từ đâu? Thực đơn và nhật ký có tạo dữ liệu qua lại hay chỉ là mock độc lập?
- Hồ sơ y tế có phải nơi bắt đầu nhập/chụp kết quả xét nghiệm không? Cá nhân hóa có bao gồm OCR không?
- Prototype cần mô phỏng đầy đủ empty/error/loading/permission/payment fail hay chỉ happy path? Nếu demo luồng thật thì cần các trạng thái đó.
- Với đặt khám và thanh toán, mốc nào được xem là đặt thành công và người dùng được đưa về đâu?

## Cách đọc mức độ

- **Cao**: placeholder, nội dung sai/lặp hoặc CTA có thể khiến người dùng hiểu sai hành động.
- **Trung bình**: thiếu/khó tìm đường đi hoặc thiếu trạng thái ảnh hưởng việc hoàn tất luồng.
- **Thấp**: cần chốt phạm vi/nhất quán nhưng không chặn ngay một thao tác chính.

## Giới hạn rà soát

Không chạy test ứng dụng vì không thay đổi code. Chưa kiểm tra trực tiếp Figma prototype links, component variants, auto-layout, comment, accessibility annotations, kích thước frame, quyền truy cập, hoặc phiên bản mới nhất. Trước khi chốt việc sửa, đối chiếu từng ID với trang Figma gốc.

