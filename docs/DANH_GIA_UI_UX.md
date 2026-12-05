# Báo Cáo Đánh Giá UI/UX & Gợi Ý Tối Ưu Giao Diện

- **Thư mục tài sản:** `Nutrition Asisstant`
- **Thời gian rà soát:** 29/11/2026
- **Đối tượng:** Tất cả các ảnh màn hình giao diện (từ `1.1.png` đến `18.3.png` và `Profile.png`)

---

## Tóm Tắt Các Điểm Cần Chỉnh Sửa Ưu Tiên Cao (Critical / High)

1. **Dư thừa nút bấm:** Điển hình như ảnh `15.1` có tới **3 nút cùng làm chức năng "Thêm"** (icon `+` header, nút "Thêm thủ công" và nút "Thêm" ở thanh cố định đáy). Ảnh `17.2` có 2 nút xác nhận dị ứng.
2. **Lỗi chặn người dùng (Trap UX):** Ảnh `10.7` modal xác nhận Đăng xuất **không có nút "Hủy"** hoặc nút đóng "X", bắt buộc người dùng phải đăng xuất nếu lỡ chạm vào.
3. **Mâu thuẫn logic nghiệp vụ:**
   - Ảnh `13.3`: Lịch hẹn "Đã Hủy" lại có nút **"Đánh Giá"** bác sĩ.
   - Ảnh `11.7`: Danh sách giờ trống bị xếp lộn xộn: `9:00`, `9:30`, `10:00`, **`19:30`**, `11:00` (nhầm giờ tối vào buổi sáng) và thiếu nút bấm gửi/xác nhận đặt lịch.
   - Ảnh `12.3`: Header ghi **`200.000 VNĐ`** nhưng hóa đơn bên dưới lại tính **`$100.00`**; thời lượng ghi 30 phút nhưng tính tiền 60 phút.
   - Ảnh `6.png`: Biểu đồ Protein nhưng trục Tung lại chia tỉ lệ lên tới **2500** (nhầm sang thang đo Kcal).
   - Ảnh `5.png`: Lịch ăn trưa ghi **`12:00 AM`** (nửa đêm) thay vì `12:00 PM`.
4. **Bất nhất thanh điều hướng (Bottom Nav Bar):**
   - Hầu hết các màn hình dùng 4 tab: `[Trang chủ] - [Tin nhắn] - [Tài khoản] - [Ghi chép/Nhiệm vụ]`.
   - Sang ảnh `18.3`, thanh đáy bị đổi thành: `[Trang chủ] - [Ghi chép] - [Biểu đồ] - [Tài khoản]` (mất tab Chat, thêm tab Chart, đảo vị trí).
   - Ảnh `11.3` bị lỗi giao diện mất hết các icon đầu; `Profile.png` và `5-1.png` là màn hình rỗng/lỗi layer.
5. **Sai lệch thông tin người dùng & Thương hiệu:**
   - Ảnh `2.png`: Ứng dụng dinh dưỡng nhưng màn hình chào ghi **"CLINICARE - Trung Tâm Da Liễu"**.
   - Thông tin người dùng nhảy lung tung: Tuổi lúc 19 (ảnh 4.6), lúc 50 (ảnh 11.7, 16.1); Giới tính lúc Nam lúc Nữ; Tên lúc Kiên Phạm, lúc Phạm Âu Thành Kiên, lúc John Doe.
6. **Lỗi hình ảnh mockup & Placeholder:**
   - Ảnh `18.1` & `18.2`: Thumbnail món ăn "Ức gà áp chảo" và "Cơm gạo lứt" lại là **ảnh chụp các màn hình điện thoại**, không phải ảnh đồ ăn.
   - Ảnh `14.2`, `7.1`, `11.6`, `13.4` còn nguyên văn bản mẫu "Lorem Ipsum" và câu test layout giao diện.

---

## Chi Tiết Đánh Giá & Gợi Ý Theo Từng Chuyên Mục

### 1. Dư Thừa Nút Bấm & Yếu Tố Tương Tác (Redundancy)

| Màn hình | Vấn đề dư thừa | Gợi ý tối ưu |
| :--- | :--- | :--- |
| **15.1.png** *(Kho nguyên liệu & Đi chợ)* | Xuất hiện cùng lúc **3 nút Thêm**: <br>1. Icon `+` ở header<br>2. Nút "Thêm thủ công" ở giữa danh sách<br>3. Nút "Thêm" ở thanh cố định đáy | **Bỏ nút "Thêm" ở thanh đáy**, thanh đáy chỉ nên giữ 1 nút Call-To-Action chính: **"Tạo danh sách đi chợ"**. Nút thêm nguyên liệu nên gom về dấu `+` ở header hoặc nút "Thêm nguyên liệu" dạng text link ở cuối danh sách. |
| **17.2.png** *(Quản lý dị ứng)* | Có 2 nút xác nhận cùng chức năng: icon tròn `✓` ở góc trên header và nút to **"✓ Xác Nhận Danh Sách Dị Ứng"** ở đáy màn hình. | Bỏ nút `✓` trên header, chỉ giữ nút xác nhận lớn dưới đáy để tập trung luồng thao tác. |
| **11.1.png & 11.2.png** *(Bác sĩ & Chi tiết bác sĩ)* | - 11.1: Mỗi thẻ bác sĩ vừa có nút "Chi Tiết", bên cạnh lại có icon `i` (Info) và `?`.<br>- 11.2: Đã vào trong màn chi tiết bác sĩ rồi nhưng cạnh nút "Đặt lịch" vẫn có icon `i` và `?`. | Bỏ hẳn icon `i` và icon `?`. Người dùng chạm vào thẻ là mở màn chi tiết; trong màn chi tiết chỉ cần nút "Đặt lịch" và icon Yêu thích (tim). |
| **11.6.png** *(Lịch làm việc bác sĩ)* | Header trên cùng nhồi nhét **6 hành động**: nút Back `<`, nút "Đặt lịch", gọi điện 📞, video call 📹, chat 💬, hỏi `?`, tim `❤️`. | Đưa nút "Đặt lịch" xuống thanh cố định dưới đáy. Header chỉ giữ nút Back `<` và các hành động liên hệ nhanh (Call/Chat) + Tim. |
| **4.1.png – 4.3.png** *(Khảo sát Giới tính)* | Góc trên bên phải đã có chữ **"Bỏ qua"**, nhưng ở dưới lại có thêm một nút kích thước lớn **"Không muốn trả lời ->"**. | Bỏ nút "Không muốn trả lời", người dùng muốn bỏ qua chỉ cần bấm "Bỏ qua" ở góc trên. |
| **14.1.png** *(Theo dõi Macro)* | Danh sách tiến trình macro bị lặp nhãn: `Proteins` -> `Carbohydrates` -> `Fats` -> **`Proteins`** -> **`Proteins`** (Proteins lặp 3 lần). | Sửa lại danh sách đúng 4 chất: Chất đạm (Protein), Tinh bột (Carbs), Chất béo (Fat), Chất xơ (Fiber). |
| **16.1.png** *(Hồ sơ y tế)* | Nhóm chỉ số bệnh lý có 4 ô: ô 1 là "Protein", ô 2 là "Lipid: 210-270g", ô 3 lại là **"Lipid: 25-55g"** (lặp tên Lipid). | Đổi ô thứ 2 thành **"Glucid"** (hoặc Tinh bột/Carbs). |

---

### 2. Mâu Thuẫn Logic Nghiệp Vụ & Luồng Trải Nghiệm (UX Bugs)

| Màn hình | Vấn đề logic | Gợi ý tối ưu |
| :--- | :--- | :--- |
| **10.7.png** *(Modal Đăng xuất)* | Hộp thoại hỏi *"Bạn có chắc chắn muốn đăng xuất không?"* nhưng **chỉ có duy nhất 1 nút "Đăng Xuất"**, hoàn toàn không có nút "Hủy". | Bắt buộc phải có **2 nút**: nút phụ **"Hủy"** (hoặc "Ở lại") và nút chính **"Đăng xuất"** (màu đỏ cảnh báo), kèm dấu `X` ở góc hộp thoại. |
| **13.3.png** *(Lịch hẹn đã hủy)* | Trong tab "Đã Hủy", mỗi cuộc hẹn bị hủy lại có nút **"Đánh Giá"** bác sĩ. | Lịch đã hủy nghĩa là buổi tư vấn chưa diễn ra, người dùng không thể đánh giá. Đổi nút thành **"Đặt lại"** hoặc "Xem chi tiết lý do hủy". |
| **13.2.png** *(Lịch hẹn sắp tới)* | Lịch hẹn tương lai lại có 2 icon trần `✓` và `X` đặt cạnh nút "Chi Tiết". | Cuộc hẹn chưa diễn ra thì không thể bấm hoàn thành `✓`. Nếu `X` là hủy lịch thì nên có nhãn chữ rõ ràng (ví dụ: nút viền "Hủy hẹn") để tránh bấm nhầm. |
| **13.1.png** *(Lịch hẹn đã khám)* | Thẻ lịch hẹn đã khám không hiển thị ngày giờ diễn ra cuộc hẹn. | Bổ sung thông tin ngày và khung giờ đã khám (ví dụ: `14:00 - 10/11/2026`). |
| **11.7.png** *(Chọn giờ khám)* | - Dãy giờ trống: `9:00`, `9:30`, `10:00`, **`19:30`**, `11:00` (giờ tối nhảy vào sáng).<br>- Không có nút "Xác nhận đặt lịch" hay "Tiếp tục" ở đáy. | - Sửa `19:30` thành `10:30`.<br>- Bổ sung nút CTA lớn ở đáy: **"Tiếp tục thanh toán"** hoặc "Xác nhận đặt lịch". |
| **12.3.png** *(Màn hình thanh toán)* | - Header ghi: **`200.000 VNĐ`**, bên dưới hóa đơn lại ghi: **`$100.00`**.<br>- Thời lượng hẹn ghi: 30 phút, dòng tính tiền lại ghi: 60 phút. | Đồng bộ thống nhất: nếu dùng tiền Việt thì toàn bộ là `VNĐ` (ví dụ `200.000 đ`); thời lượng phải khớp hoàn toàn giữa mục thông tin và hóa đơn (30 phút). |
| **12.1.png & 12.4.png** *(Thanh toán & Kết quả)* | - 12.1: Chọn thẻ xong không có nút "Tiến hành thanh toán".<br>- 12.4: Màn hình thành công không có nút "Về trang chủ" hay "Xem lịch hẹn". | - 12.1: Thêm nút CTA đáy "Tiếp tục".<br>- 12.4: Thêm 2 nút: nút chính **"Xem lịch hẹn của tôi"** và nút phụ **"Về trang chủ"**. |
| **6.png** *(Biểu đồ dinh dưỡng)* | Đang chọn lọc theo "Protein" nhưng trục Y chia độ đến **2500** (thang đo của Kcal). | Trục Y của Protein chỉ nên dao động từ `0 - 150g` hoặc `0 - 200g`. Khi người dùng chuyển dropdown sang Kcal thì mới dùng thang `0 - 2500`. |
| **5.png** *(Màn hình chính Home)* | - Bữa trưa ghi: **`12:00 AM`** (nửa đêm).<br>- Lịch nhắc uống thuốc Ibuprofen (500mg) xuất hiện định kỳ như bữa ăn. | - Sửa thành `12:00 PM`.<br>- Ibuprofen là thuốc điều trị triệu chứng, không phải thực đơn/vi chất dinh dưỡng hàng ngày; nên thay bằng nước uống hoặc vitamin tổng hợp nếu làm demo app dinh dưỡng. |
| **4.7.png** *(Khảo sát Bệnh lý)* | Dùng nút Radio button (chọn 1 bệnh duy nhất). | Đổi sang Checkbox để cho phép người dùng chọn nhiều bệnh nền cùng lúc (ví dụ vừa tim mạch vừa tiểu đường), và thêm tùy chọn "Không có bệnh nền". |
| **4.2.png & 4.3.png** *(Chọn giới tính)* | Chọn "Nữ" ô chuyển sang màu đỏ rực (giống màu báo lỗi/nguy hiểm). Khi chọn thì ô được chọn phình to ra làm ô bên cạnh co lại (layout shift). | Dùng màu thương hiệu (xanh dương) với viền nổi bật hoặc dấu tích, giữ nguyên kích thước cố định cho cả 2 ô Nam/Nữ để tránh giật giao diện. |

---

### 3. Bất Nhất Điều Hướng (Bottom Navigation Bar) & Lỗi Màn Hình

1. **Đảo lộn cấu trúc thanh Bottom Navigation Bar:**
   - Hầu hết các màn hình (`5`, `6`, `7.1`, `8.1`, `9`, `11.1`, `13.1`, `16.1`...): Thanh điều hướng đáy có 4 tab cố định:
     1. `Home` (Trang chủ)
     2. `Chat` (Tin nhắn)
     3. `Profile` (Tài khoản)
     4. `Clipboard` (Ghi chép / Nhật ký)
   - Sang màn hình **`18.3.png`**, thanh đáy bị thay đổi hoàn toàn:
     1. `Home`
     2. `Clipboard`
     3. `Chart` (Tab biểu đồ mới xuất hiện!)
     4. `Profile`
   - *Gợi ý:* Chốt 1 bộ thanh điều hướng duy nhất xuyên suốt toàn bộ ứng dụng (khuyến nghị: `[Trang chủ] - [Thực đơn/Nhật ký] - [Tin nhắn/Trợ lý] - [Hồ sơ cá nhân]`).
2. **Lỗi render hiển thị Bottom Bar:**
   - **Ảnh 11.3 (`Yêu Thích`):** Thanh điều hướng dưới đáy bị mất sạch các icon 1, 2, 3, chỉ còn trơ trọi icon thứ 4 bên góc phải.
   - **Ảnh `Profile.png`:** Thanh điều hướng chỉ có 3 icon, toàn bộ phần thân trang trắng tinh không có nội dung.
   - **Ảnh `5-1.png`:** Màn hình lỗi, chỉ có 2 khung trắng rỗng trôi nổi giữa nền xanh.
3. **Nút Back `<` đặt sai ở màn hình Tab gốc:**
   - Màn hình "Trang Cá Nhân" (`8.1`) và "Lịch Hẹn" (`13.1`) là các tab chính ở thanh đáy nhưng lại có nút Back `<` ở góc trên cùng. Khi đang ở màn hình gốc của một Tab thì không được để nút Back.

---

### 4. Bất Nhất Dữ Liệu Demo & Định Vị Thương Hiệu

1. **Lệch định vị thương hiệu (Branding):**
   - Ứng dụng tên là **Nutrition Assistant** (Trợ lý Dinh dưỡng), nhưng màn hình chào **`2.png`** lại hiển thị: **"CLINICARE - Trung Tâm Da Liễu"**. Sang màn **`10.4`** lại đổi thành **"Clinical Nutrition Advisor"**. Cần thống nhất một tên thương hiệu duy nhất.
2. **Dữ liệu người dùng mâu thuẫn:**
   - **Email:** Ảnh `3.1` và `8.2` dùng placeholder là `nguoibenh@gmail.com` (nên đổi thành `user@example.com` hoặc `kienpham@gmail.com`, tránh dùng từ "người bệnh").
   - **Tên:** Màn 3.2, 5, 8.1 ghi "Kiên Phạm"; màn 10.7, 11.7, 11.8 ghi "Phạm Âu Thành Kiên"; màn 12.2 ô nhập thẻ lại ghi "John Doe".
   - **Tuổi:** Onboarding bước 4.6 chọn **19 tuổi**, nhưng trong hồ sơ và lịch hẹn (11.7, 16.1, 17.1) lại hiển thị **50 tuổi**.
   - **Giới tính & Avatar:** Khảo sát chọn Nam, avatar chàng trai trẻ; ở màn 11.7/11.8 giới tính lại tích là **"Nữ"**; sang màn 17.1 avatar lại biến thành người đàn ông trung niên mặc áo sơ mi.
3. **Dữ liệu danh sách bác sĩ bị nhân bản (Duplicate):**
   - Ảnh `11.4` (Lọc bác sĩ nữ) và `11.5` (Lọc bác sĩ nam): Danh sách gồm 4 thẻ nhưng thực chất thẻ 3 và thẻ 4 là **copy nhân bản y hệt** thẻ 1 và thẻ 2.

---

### 5. Lỗi Mockup Hình Ảnh, Văn Bản Placeholder & Ngôn Ngữ

1. **Lỗi ảnh Thumbnail món ăn (Ảnh 18.1 & 18.2):**
   - Món "Ức Gà Áp Chảo" (`18.1`) và "Cơm gạo lứt huyết rồng" (`18.2`) có ảnh đại diện là **hình chụp các màn hình điện thoại ghép lại**, không phải hình ảnh món ăn thực tế. Cần thay bằng ảnh món ăn thật.
2. **Văn bản mẫu Lorem Ipsum chưa thay thế:**
   - **Ảnh 14.2:** Phần mô tả món ăn giữ nguyên tiếng Latinh: *"luctus laoreet placerat cursus sit sapien Sed tempor lorem..."*
   - **Ảnh 7.1:** Tin nhắn chat để nguyên câu test: *"đây là nội dung mẫu để minh họa bố cục và cách trình bày thông tin trên giao diện."*
   - **Ảnh 11.6:** Mô tả bác sĩ ghi *"Đây là đoạn văn mẫu minh họa nội dung, bố cục... không phải thông tin y tế chính thức."*
   - **Ảnh 13.4:** Câu văn mẫu minh họa xuất hiện lặp lại 2 lần ở màn Hủy lịch hẹn.
3. **Pha trộn tiếng Anh - tiếng Việt:**
   - **Ảnh 14.1:** Tiêu đề "Lịch Ăn Hằng Ngày", nhưng ngay dưới ghi "Meal schedule", bên dưới ghi "Calories Tracker", "Total Calories", "Macronutrient tracking", "Proteins", "Carbohydrates", "Fats".
   - **Ảnh 14.2:** Tiêu đề màn hình ghi tiếng Anh in hoa: **"FOOD"** (thay vì "Món Ăn" hoặc "Chi Tiết Món Ăn").
   - **Ảnh 5 & 6:** Lịch ghi "March", các thứ ghi "Sun, Mon, Tue", dropdown ghi "Today".
4. **Lỗi chính tả & Định dạng:**
   - **Ảnh 6.png:** Khối lượng ghi sai chính tả: **"62 gams"**, **"40 gams"** (đúng phải là **"g"** hoặc "gam").
   - **Ảnh 10.5 vs 10.6:** Cùng một màn hình nhưng tab ở 10.5 ghi là **"Hỏi Đáp"**, sang 10.6 lại đổi thành **"FAQ"**.
   - **Ảnh 11.4 & 11.5:** Khi bấm nút lọc giới tính, tiêu đề màn hình bị đổi luôn thành **"Nữ"** hoặc **"Nam"** (tiêu đề phải giữ nguyên là "Bác Sĩ").
   - **Ảnh 8.2:** Ô ngày sinh ghi "NN / TT /NNNN" (nên ghi chuẩn "DD / MM / YYYY" hoặc "Ngày / Tháng / Năm").
   - **Ảnh 9.png:** Các thông báo đều viết thường đầu dòng và không viết hoa tên riêng bác sĩ ("lịch tư vấn...", "bs. nguyễn văn an...").

---

## Bảng Kê Rà Soát Nhanh Theo Từng Màn Hình

| File ảnh | Tên màn hình / Chức năng | Các điểm cần sửa |
| :--- | :--- | :--- |
| **1.1 – 1.3** | Splash & Intro | 1.2 có dòng chữ "Lắc màn hình để tương tác" trong lúc loading khá lạ; 1.3 thiếu nút "Bỏ qua" hoặc "Bắt đầu". |
| **2.png** | Chào mừng / Đăng nhập | Sai tên thương hiệu: "CLINICARE - Trung Tâm Da Liễu". |
| **3.1 – 3.4** | Đăng nhập, Đăng ký, Quên MK | 3.1 thiếu link "Quên mật khẩu?"; 3.2 các ô input không đồng bộ viền (ô có viền, ô không); 3.4 nút đóng `X` nằm dưới đáy đè lên giao diện thay vì ở góc modal. |
| **4.1 – 4.8** | Khảo sát thể trạng ban đầu | 4.1 trùng nút "Bỏ qua" và "Không muốn trả lời"; 4.2 màu đỏ rực khi chọn Nữ; 4.4 mặc định đơn vị `lb` thay vì `kg`; 4.5 nút `cm` trơ trọi; 4.7 bệnh lý dùng radio thay vì checkbox; 4.8 hình minh họa dị ứng lại là hình virus/vi khuẩn. |
| **5.png** | Trang chủ | "12:00 AM Lunch" sai giờ trưa; nhắc uống thuốc Ibuprofen không hợp lý; trộn lẫn tiếng Anh. |
| **5-1.png** | Trạng thái lỗi | Màn hình bị hỏng layer, trắng rỗng. |
| **6.png** | Báo cáo dinh dưỡng | Biểu đồ Protein chia trục Y đến 2500; đơn vị ghi sai "gams"; ngày tháng ghi tiếng Anh. |
| **7.1 – 7.2** | Chat bác sĩ & Trợ lý ảo | 7.1 dính text mẫu; vẫn hiện thanh Bottom Bar ở màn chat chi tiết; 7.2 câu chào viết thường đầu dòng. |
| **8.1 – 8.2** | Trang cá nhân & Sửa thông tin | 8.1 tab gốc nhưng có nút Back; 8.2 tiêu đề vẫn ghi "Trang Cá Nhân" thay vì "Chỉnh Sửa Hồ Sơ"; định dạng "NN/TT/NNNN". |
| **9.png** | Thông báo | Chữ đầu dòng và tên riêng viết thường không đúng chính tả tiếng Việt. |
| **10.1 – 10.7** | Cài đặt & Hỗ trợ | 10.1 icon bóng đèn cho thông báo; 10.5 vs 10.6 mâu thuẫn "Hỏi Đáp" vs "FAQ"; 10.7 **modal Đăng xuất không có nút Hủy**. |
| **11.1 – 11.8** | Đặt khám bác sĩ | 11.1 & 11.2 dư thừa icon `i`, `?`; 11.3 lỗi thanh Bottom Bar; 11.4 & 11.5 tiêu đề đổi thành "Nam"/"Nữ" và dữ liệu lặp; 11.6 header nhồi nhét 6 nút; 11.7 xếp lộn giờ `19:30` và thiếu nút đặt lịch; 11.8 tuổi và giới tính nhảy sai. |
| **12.1 – 12.4** | Thanh toán | 12.1 thiếu nút tiếp tục; 12.2 số thẻ 11 số và tên John Doe; 12.3 lẫn lộn VNĐ và USD ($); 12.4 thiếu nút về trang chủ. |
| **13.1 – 13.4** | Quản lý lịch hẹn | 13.1 thiếu ngày giờ đã khám; 13.2 lịch sắp tới có icon `✓`; 13.3 lịch đã hủy lại có nút "Đánh giá"; 13.4 dính text mẫu. |
| **14.1 – 14.2** | Thực đơn & Món ăn | 14.1 lặp 3 lần "Proteins"; 14.2 tiêu đề "FOOD" và dính text Latinh Lorem Ipsum. |
| **15.1 – 15.2** | Đi chợ & Nguyên liệu | 15.1 **dư thừa 3 nút Thêm**; 15.2 icon ô tích dùng khối vuông xanh thay vì dấu tích chuẩn. |
| **16.1.png** | Hồ sơ y tế | Lặp 2 ô "Lipid" (trong đó 1 ô là Carbs); tuổi nhảy thành 50. |
| **17.1 – 17.4** | Cá nhân hóa & OCR Xét nghiệm | 17.1 hai nút CTA to xếp chồng nhau; 17.2 thừa 2 nút xác nhận; 17.3 chữ camera bị cắt góc; 17.4 kết quả nhận dạng tốt. |
| **18.1 – 18.3** | Nhật ký bữa ăn | 18.1 & 18.2 **thumbnail món ăn là ảnh chụp app điện thoại**; 18.3 thanh Bottom Bar bị đảo lộn toàn bộ cấu trúc tab. |
| **Profile.png** | Hồ sơ | Màn hình lỗi, trắng tinh không có nội dung, Bottom Bar thiếu 1 icon. |
