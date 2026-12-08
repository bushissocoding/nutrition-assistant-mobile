#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const RECIPE_JSON = path.join(ROOT, 'database/data/recipe/food_recipes.json');
const RECIPE_CSV = path.join(ROOT, 'database/data/recipe/food_recipes.csv');

function keyOf(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLocaleLowerCase('vi')
    .replace(/[^a-z0-9]+/g, '');
}

const CORRECTIONS = new Map();
function addCorrection(canonical, ...aliases) {
  for (const alias of aliases) CORRECTIONS.set(keyOf(alias), canonical);
}

addCorrection('Dầu thực vật', 'DáuTV', 'Dáu TV', 'DáuTV.', 'Dáu TV.', 'DÁuTV', '~DáuTV', '~Dáu TV',
  '~DÁuTV', '~Dáu IV', 'Dáu IV', 'DáuïV', 'Dáu]V', '~Dấu]V', '~DấuTV', 'DấuTV', 'Dấu TV',
  'Dấu TV.', 'DầuTV', '~DầuTV', 'Dầu ÏV', 'Dấu ÏV', '-Dáu IV', '-DáuïV', 'Dầu IV', 'Dá(TV',
  'Dáu thực vật', 'Dầu TV', 'Dầu TV.', 'Dẩu TV', 'Dầu TV-');
addCorrection('Mì chính', 'M dính', 'Midiính', 'Midtính', 'Mchính', 'Michính', 'Mìchính', 'Mì chính', 'Mì chính.', 'Mì chinh');
addCorrection('Hạt nêm', 'Hạtnêm', 'Hatnêm', 'Hạt nêm', 'Hgtnêm');
addCorrection('Bột canh', 'Bộtanh', 'Bột anh', 'Bộtcanh', 'Bột cnh', 'Bột danh', 'Bột Inh');
addCorrection('Mì chính', 'Midính');
addCorrection('Lạc hạt', 'lạchạt');
addCorrection('Cà rốt', 'Qrốt', 'Q rốt', 'Cà tốt', 'Gà rốt', 'à rốt', 'G út');
addCorrection('Cà rốt luộc', 'Gà rốt luộc');
addCorrection('Dưa cải bẹ', 'Dưa dải bẹ', 'Dưa cải be');
addCorrection('Dầu ăn', 'Dãuän/Oil', 'Dẩuăn/Oil', 'Dầu ăn/Oil', 'Dâuăn/il', 'Dầu ăn', 'Dầu tay ăn', 'il', 'ïl', 'Dầu');
addCorrection('Dâu tây', 'Dầu tay', 'Đâu tây');

addCorrection('Rau cải xoong', 'Gixoong');
addCorrection('Cải chíp', 'Gi chíp');
addCorrection('Cải cúc', 'Gi cúc');
addCorrection('Cải xanh', 'Gi xanh');
// VPF-000174 uses SOURCE_CORRECTIONS['VPF-000174|am'] so '(am' (Cam) on VPF-000398 never collides with 'ấm' (Nấm).
addCorrection('Thịt ếch', 'Thịtếch');
addCorrection('Bí xanh', '~Bíxanh', 'Bíxanh');
addCorrection('Bí xanh nấu canh', 'BÍxanh nấu canh', 'Bíxanh nấu canh');
addCorrection('Bí đao luộc', 'Blđao luộc');
addCorrection('Thịt tôm', 'Thịttôm');
addCorrection('Trứng vịt', 'Trứngvit', 'Tiứngvit');
addCorrection('Trứng vịt lộn luộc', 'Trứng vịt lồn luộc');
addCorrection('Trứng cút', 'Trứng cứt');
addCorrection('Trứng chim cút luộc', 'Trứng chim cit luộc');
addCorrection('Trứng chim cút kho', 'Trứng chim cứt kho');
addCorrection('Trứng gà ta', 'Trứng gà ta ] quả');
addCorrection('Trứng gà luộc', 'Trứng gà cluộc');
addCorrection('Trứng gà công nghiệp', 'Trứng gà công ngl');
addCorrection('Trứng rán thái sợi', 'Trứng rắn thái sợi');
addCorrection('Ngũ vị hương', 'Ngũvịhương', 'Ngũ vịhương');
addCorrection('Thịt lợn nạc vai', 'Thịtlợnnacvai', 'Thịtnạc vi', '~Thịtnạc vi', 'Thị lợn nạc vai', 'Thịtnạc vai');
addCorrection('Lá lốt rán', 'Lálốtrán');
addCorrection('Đu đủ', 'Budi', 'Đudđủ');
addCorrection('Đu đủ chín', 'Du đủ chín');
addCorrection('Đu đủ xanh', 'Đuđủxanh', 'Duddxanh', 'Dư đủ xanh', 'Bu đủ xanh', "'Đu đủ xanh", "'Đu đủ xanh/Green papaya", "'Đu đủ xanh/Green Papaya", 'Pu đủ xanh');
addCorrection('Đu đủ, cà rốt, kinh giới', 'Bu đủ, xà rốt, kinh giới');
addCorrection('Dầu hỗn hợp', 'Dầuhỗnhợp');
addCorrection('Ớt xanh', 'Ớtxanhto', 'Ớtxanh');
addCorrection('Gừng', 'Gìng');
addCorrection('Gừng tươi', 'Gừngtươi', 'Gimg tươi', 'Ging tươi');
addCorrection('Lạc rang', 'Lạcrang');
addCorrection('Lạc đồ', 'Lạcđồ');
addCorrection('Su su xào', 'Susuxào');
addCorrection('Su hào', 'Suhào', 'Su hao', 'Su hèo');
addCorrection('Rau mùi tàu', 'Raumùitàu');
addCorrection('Rau thơm', 'Rauthơm', 'rauthơm', 'Rau thơm', 'Rauthơm/Herb', 'Rauthơm/Herbs', 'Rauthơm/Parsley,sweetbasilleaves');
addCorrection('Rau ăn kèm', 'Rau rau kèm', 'Rauăn kèm');
addCorrection('Nước cốt dừa', 'Nướccốtdừa', '" UETINEUT HN Nước cốt dừa');
addCorrection('Nước dùng', 'nước dùng', 'Nước ding');
addCorrection('Nước dùng + cà chua', 'Nước dùng + cà chua');
addCorrection('Nước chấm', 'Nước chim');
addCorrection('Nước chấm pha', 'Nước chẩm pha');
addCorrection('Nước trộn', 'Nude tron');
addCorrection('Nước mắm', 'Nước mam', '(Fishsauce)', '(fish sauce)', '(Fish sauce)', 'Dipping sauoe (Fish sauce)', 'g sauoe (Fich sauoe)', 'Dipping sauoe (Fish sauoe)');
addCorrection('Nước mắm cá', 'Nước mam cá');
addCorrection('Phần nước', 'Phầnnước');
addCorrection('Vừng', 'Ving', 'Wùng', 'Wing');
addCorrection('Vừng trắng', 'Vừng trang');
addCorrection('Vừng đen', 'Vừngđen');
addCorrection('Rau xà lách', 'Rauxàlách', 'Rauxàlách/Lettuce', 'Rau sà lách');
addCorrection('Nộm rau củ', 'Nộmraucủ');
addCorrection('Bánh trôi nếp nhân mè đen', 'Blacksesamefilingsweetricebals');
addCorrection('Bánh trôi nhân mè đen', 'Bánh trôi nhân mè đen. . øP', 'Bánh trôi nhân mè đen. . øP.');
addCorrection('Bánh trôi', 'Bánh tdi');
addCorrection('Bánh đa đã chần', 'Bánh đa đã chan');
addCorrection('Bánh đa cuốn', 'Bánhđa cuốn');
addCorrection('Bánh mỳ', 'Bánh mỹ');
addCorrection('Bánh mỳ kẹp thập cẩm', 'BÁNH MỲ KẸP THẬP CẨM');
addCorrection('Bánh bèo Hải Phòng', 'Bánh bèo Hải phòng');
addCorrection('Lá lách bò luộc', 'Láláchbòluộc/Boiledbeefspleen');
addCorrection('Tổ ong bò luộc', 'Tổongbòluộc/Boiledbeeftipe');
addCorrection('Dạ dày bò luộc', 'Dạdàybòluộc/Boiledbeefstomach');
addCorrection('Dạ dày lợn luộc', 'Da day lon luộc', 'Da day lợn luộc');
addCorrection('Ớt', 'Ớt/Chil', 'Ớt/Chỉli', 'Ớt/Chỉl', 'ỚuChili', 'ớt/Chỉl', 'ớc', 'ứ', 'ức', 'Úc', 'Út', 'ỚU!', 'đUl');
addCorrection('Ớt đỏ', 'Ớtđỏ', 'ớtđỏ', 'Ớtđỏ/Chỉli', 'Ớtđỏ/Chil', 'Ớt do', 'Ót đỏ', 'Ot do', 'Út đỏ', 'ớt đỏ');
addCorrection('Ớt đỏ to', 'Ớtđỏto', 'Út đỏ to', 'ớt đỏ to');
addCorrection('Ớt tươi', 'Ớttươi', 'Ot tươi', 'Ottuoi', 'Út tươi');
addCorrection('Ớt ngọt', 'Ớtnggt', 'Útngọt');
addCorrection('Ớt vàng to', 'Ớtvàng to');
addCorrection('Bì lợn luộc', 'Bìlợnluộc');
addCorrection('Rau mùi', 'Raumùi/Coriander.', 'Raumùi/Coriander', 'Raumùi/Goriander', 'Raumi/Coriander', 'i/Coriander.', 'Raumùi', 'Rau mili');
addCorrection('Thịt lợn nạc luộc', 'Thịtlợnnạcluộc/Boiledleanpork', 'Thịlợnngcluộc/Boiledleanpork');
addCorrection('Thịt lợn nướng', 'Thịlợnnướng/BBQporkskewers');
addCorrection('Đậu xanh đồ', 'Đậuxanhđô/Steamedmungbeans', 'Đậu xanh đô', 'Đậu xanh đ/Steamed mungbean');
addCorrection('Bột nghệ, tỏi, riềng', 'Turmericpowder,garliejvgalangal');
addCorrection('Rau húng', 'Rauhúng/Basil', 'Rauhúng', 'Rauhúng/Basilsweetleavesraw', 'Rau hing');
addCorrection('Sả', 'Sả/Lemongrass', 'S%', 'Sš', 'Sẻ', 'S');
addCorrection('Quất', 'Quất/Kumquat', 'Quất/Kimquat', 'qQuất', 'quất');
addCorrection('Dứa ta', 'Dứata/Pineapple');
addCorrection('Nước sốt me', 'Nướcsốtme/Tamarindsauce');
addCorrection('Bơ thực vật', 'Bơ/Margarine', 'Bơthựcvật/Margarine', 'Bo thực vật');
addCorrection('Bơ', 'Bo', 'Đơ', '8ơ');
addCorrection('Ốc sông hấp', 'p/Steamedriversnals');
addCorrection('Caramen', "'Caramen/Caramel", 'Caramen/Caramel.', 'Garamen/aramel');
addCorrection('Trứng cút luộc', 'Trứngcútluộc/Boiledquaileggs', 'Trứngcútluộc/Boledqualeggs');
addCorrection('Đu đủ', 'Đudủ/Papaya', 'Đuđủ/Papaya');
addCorrection('Pate', 'Pate/Pate');
addCorrection('Xôi lá nếp', 'lếp/PandanleafStickyrice', 'Lá nếp/Xôi lá nếp');
addCorrection('Chả cá basa rán', 'Chảcábasarán/Basafishcake');
addCorrection('Bánh cuốn', 'Bánhcuốn/SteamedRiceRolls');
addCorrection('Khoai tây xào', 'Khoaitâyxào/Stirfriedpotto');
addCorrection('Khoai tây luộc', 'Khoai tây hộc');
addCorrection('Khoai sọ luộc', 'Khoai so luộc');
addCorrection('Khoai lang luộc (củ thái lát)', 'Khoai lang luộc (cú thái lát)');
addCorrection('Thịt lợn nạc kho', 'Thịlợnngckho/Braisedleanpork');
addCorrection('Ốc bươu xào', 'Ốcbươuxào/Stirfriedapplesnals');
addCorrection('Lưỡi lợn luộc', 'Lưỡilợnluộc/BoiledPorkTongue');
addCorrection('Dưa cải muối', 'Dưacảimuối/PikledMustardgreen', 'Dưacảisen/Pickleddcabbage');
addCorrection('Cải bắp xào', 'Cảibấpxäo/StirfriedCabbage', 'Rau bắp dải');
addCorrection('Cải bẹ xào', 'Cai be xào');
addCorrection('Cải bẹ luộc', 'Cai be luộc');
addCorrection('Cải ngọt', 'Cai ngọt', 'Rau cải ngọt');
addCorrection('Cải ngồng', 'Rau cải ngóng');
addCorrection('Cải thảo luộc', 'Cai thảo luộc');
addCorrection('Nước canh rau', 'Nướccanhrau/Soup');
addCorrection('Cơm tẻ', 'Cơmtẻ/Rice', 'Cơmtẻ', 'Com tẻ', 'Cơmtê', 'CGơmtê', 'r;m', 'Gạo tả');
addCorrection('Hạt tiêu', 'Hạttiêu/Pepper');
addCorrection('Tiêu', 'Tiệu');
addCorrection('Riềng', 'Riềng/Galangal', 'Riếng');
addCorrection('Thịt heo nấm mèo', 'porkwithwoodearandmushroom');
addCorrection('Nước chấm pha', 'Nướcchấmpha/Dippingsauces', 'Nướcchấmpha/Mixedfishsauce');
addCorrection('Cải ngọt luộc', 'Cảinggtluộc/Bolileafmustard', 'Cảinggtluộo/Boiled mustard greens');
addCorrection('Rau răm', 'Raurăm/Laksaleaves', 'Raurăm', 'Rau rằm', 'Raurin');
addCorrection('Cải xanh luộc', 'Cảixanhluộc/Boilleafmustard');
addCorrection('Hành lá, rau mùi', 'Hành,mùi/Welshonion,coriander', 'Hành,mùi/Welshonion,corianderc');
addCorrection('Hành, mùi', 'Hanh, mii');
addCorrection('Hành, mùi tàu', 'Hành mùi tau');
addCorrection('Tôm đồng rang', 'Tômđồngrang/StirfriedShimp', 'Tômđồngrang/StirfriedShrimp');
addCorrection('Cá rô phi rán', 'Cárôphichiên/Friedtlapiafish', 'á rô phi rán/Fried Tilapia fich', 'á rô phi rán/Fiied Tilapia fish');
addCorrection('Cá bống chiên', 'Cá bổng chiên');
addCorrection('Cá bống rán', 'Cá bổng rần');
addCorrection('Nem cá rô phi', 'Nemcárôphi/Tilapiaspringrols');
addCorrection('Cá thu chiên', 'Cáthuchiên/Fiedmackerelfsh');
addCorrection('Hẹ lá', 'Hẹlá/Chive', 'Hẹlá');
addCorrection('Bánh đa trắng', 'Bánhđatrắng/Thickricenoodle');
addCorrection('Nhãn', 'Nhãn/Longan');
addCorrection('Long nhãn', 'Long nhấn', 'ong nhãn');
addCorrection('Lê', 'Lê/Pear', 'Lễ');
addCorrection('Chè hạt sen', 'Chềhạtsen/Sweetlotusseedsoup');
addCorrection('Sốt mayonnaise', 'Sốtmayonnaise/Mayonnaise', 'Sot mayonnaise');
addCorrection('Sốt me', 'Sot me');
addCorrection('Sốt cà chua', 'Sốt à dua');
addCorrection('Bột mì', 'Bộtmÿ/Four', 'Bộtmỳ/Four', 'Bộtmỳ/Flour', 'Bộtmỳ/Flour');
addCorrection('Bột đao', 'Bộtđao');
addCorrection('Bột chiên giòn', 'Bột tiên giòn');
addCorrection('Xúc xích', 'Xúcxích/Sausage');
addCorrection('Xúc xích chiên rán', 'Xúc xích chiên rần');
addCorrection('Phô mai', 'Phomai/Cheese', 'Phômai/Cheese', 'Phomai', 'Pho mai', 'Pho mai.');
addCorrection('Sữa không đường', 'Sữakhôngđường/Nosugarmik');
addCorrection('Sữa đặc', 'Sữađặc');
addCorrection('Bánh gio', 'Bánhgio/Stickyriceashdumpling');
addCorrection('Thịt lợn ba chỉ kho tàu', 'Thịtlợnbachikhotàu/Braisedporkbely');
addCorrection('Nước canh bí xanh', 'Nướccanhbíxanh/Bonebroth', 'Nướccanhbixanh/Bonebioth', 'Nước canh bíxanh');
addCorrection('Cá trắm cỏ kho', 'Cátrắmcỏkho/Braisedgrasscarp');
addCorrection('Cải thảo luộc', 'Cảithảoluộc/BolledCabbage');
addCorrection('Nước xương nấu bí', 'Nướcxươngnấubi/Bonebith');
addCorrection('Thịt lợn ba chỉ rán', 'Thịtlợnbachirán/Friedporkbely');
addCorrection('Măng tre xào', 'Măngtrexao/StrFiiedbamboo');
addCorrection('Tỏi ta', 'Tỏita/Garlic', 'Tôita');
addCorrection('Tỏi', 'lỏi');
addCorrection('Tỏi khô', 'Ti khô');
addCorrection('Sụn bò rán', 'Sụnborán/Friedbeefcartlage');
addCorrection('Dạ dày bò rán', 'Dạdàybòrán/Friedbeefstomach');
addCorrection('Chanh, ớt, tỏi', 'Chanh,ớ,tỏi/Lemon,chil,ganie');
addCorrection('Mực tươi', 'Mựetươi/Cutlefish,raw(Squid)');
addCorrection('Mực khô', 'Mực kha');
addCorrection('Mực ống', 'Mựcống');
addCorrection('Tiết lợn luộc', 'Tiếtlgnluộc/Bolledporkblood', 'Tiếtlợnluộc/Bolledporkblood', 'Tiếtlợnluộc/Boiledporkblood');
addCorrection('Tiết ngan luộc', 'Tiếtnganluộc/Boiledgooseblood');
addCorrection('Chanh', 'COhanh/Lemon', 'Chanh/Lemon.', 'Chanh/Lemon', 'Chanh/Lime');
addCorrection('Cà chua', 'Càchua/Tomato', 'Qchua', 'Q chua', 'Qdua', '(à chua', '( chua', 'Gì chua', 'Gà chua', 'à chua');
addCorrection('Củ cải trắng', '( di trắng', '(j dải trắng', 'PN VN Củ cải trắng');
addCorrection('Củ cải trắng xào', 'Gủ cải trắng xào');
addCorrection('Bánh đa đỏ', 'Bánhđaỏ/Redthickrieenoodie');
addCorrection('Rau muống luộc', 'Raumuốngluộo/Boilwaterspinach', "'Rau muống luộc/Boiled water spinach");
addCorrection('Nước sốt', 'NướcsốUSauoes', 'NướcsốUSyrup');
addCorrection('Mọc', 'Mọo/Meatball', 'Moc/meatball', 'Mọc/Meatball');
addCorrection('Mọc thịt chiên', 'Mac thịt chiên');
addCorrection('Mọc thịt lợn luộc', 'Moc thịt lợn luộc');
addCorrection('Giò tai lợn', 'Giòtailgn/steamedpokearrgl');
addCorrection('Giò tai', 'ai', 'Giò tại');
addCorrection('Giò lụa', 'Giòlụa', 'Gio lụa');
addCorrection('Giò lụa thái sợi', 'Gio lụa thái sợi');
addCorrection('Rau thơm, xà lách', 'Rauthơm,xàlách/Herb,lettuce', 'Rau xa lách, rau thơm');
addCorrection('Đu đủ chín', 'Đuđủchín/papaya,ripe', "'Đu đủ chín/Ripe Papaya");
addCorrection('Xôi nếp cẩm', 'Xôinếpcẩm/stickyricedarkviolet', 'Xôi nếp cẩm/Blaok stioky riee.');
addCorrection('Trân châu', 'Chân châu', 'thân châu');
addCorrection('Trân châu trắng', 'Trần châu trắng', 'Tran chau tring');
addCorrection('Trân châu đen', 'Trânchâuđen/Blacktapiocapearl');
addCorrection('Thạch', 'Thạch/Jelly', 'Thạoh/Jelly', 'Thach');
addCorrection('Thạch đen', 'Thach Den');
addCorrection('Thạch rau câu', 'Thạch rau du', 'Thạch rau cầu');
addCorrection('Bơ sáp', 'Bơsáp/Avooado');
addCorrection('Nho', 'Nho/Grape');
addCorrection('Mộc nhĩ', 'Mộcnhĩ/Woodear', 'Mộcnhĩ');
addCorrection('Trứng vịt luộc', 'Tiứngvitluộe/Boledduckeggs');
addCorrection('Dưa chuột, đồ chua, rau mùi', 'Dưa chuột, đồ chua, rau mùi');
addCorrection('Sụn vai nấu', "'Sụn vai nấu/Pork shoulder cartlage");
addCorrection('Đùi gà chiên', 'Đùi gà chiên/Fiied chicken dumsticks', 'Fiied chicken dumsticks with sauce');
addCorrection('Cá tẩm bột chiên', 'Cá tẩm bột chiên/Crispy fried fich');
addCorrection('Thịt bò', 'Thịt bò/Raw beef, grade |', 'Thị bò', 'Thit bo');
addCorrection('Thịt bò hầm', 'Thit bò hầm', 'Thịt bồ loại hầm');
addCorrection('Thịt bò thăn xào', 'Thịt bồ thăn xào');
addCorrection('Thịt bò mông sống', 'Thịt bd mông sống');
addCorrection('Thịt bò nạm hầm', 'Thịt bd nam hầm');
addCorrection('Thịt bò loại 1', 'Thịtbòlogil/Beefmeatgradel', 'Thịt bò loại');
addCorrection('Thịt bò loại 1 luộc', 'Thịt bò loại l luộc', 'Thịt bò loại lluộc');
addCorrection('Thịt bò loại 1 hầm', 'Thịt bò loại l hầm');
addCorrection('Thịt bò loại 2 hầm', 'Thịt bò loại ll hầm');
addCorrection('Thịt bò thăn chần', 'Thịt bò than chan');
addCorrection('Thịt bò khô', 'Thịtbò khô/Beef jerky');
addCorrection('Thịt nạm bò luộc', 'Thịt nam bò luộc');
addCorrection('Thịt dê nạc', 'Thịt dê nạc');
addCorrection('Thịt bê', 'Thịtbè');
addCorrection('Chuối xanh luộc', "'Sườn lợn xào chua ngọt/ ooked green banana");
addCorrection('Sườn lợn xào chua ngọt', "'Sweet and sour pork ribs");
addCorrection('Sườn sụn quay', "'Sườn sụn quay/BBQ porkribs");
addCorrection('Sườn sụn', "'Sườn sụn/Pork rib cartilage.");
addCorrection('Cùi dừa non sống', "'Coconut immature kernel,raw.");
addCorrection('Sữa bò không đường', "'Sữa bò không đường/No sugar milk.");
addCorrection('Sữa chua ngọt', "'Sweetened yogurt");
addCorrection('Xôi nếp dừa', 'Coconut steamed sticky rice', 'Coconut steamed sticky riee');
addCorrection('Mì trứng', 'Mỹ sợi/Egg noodle');
addCorrection('Mì sợi', 'Mỹ sợi/Wheat flour noodles');
addCorrection('Thịt lợn xá xíu', 'Thịt lợn xá xíu/Char sỉu');
addCorrection('Bóng bì lợn', 'Bóngbilợn/Bolled pig bladder');
addCorrection('Nấm hương', 'ấm hương', 'Nấm hương/Mushroom Chinese dried-');
addCorrection('Sủi cảo chiên', 'Sủi cáo chiên/Fried Wonton');
addCorrection('Hành phi', 'Hành phi/Fiied shallot', 'Bánh cuốn nóng nhân thịU Hành phi/Fiied shallot');
addCorrection('Hành lá', 'Hành lớ', 'Hànhlá');
addCorrection('Hành củ', 'Hành cù', 'Hành dì', 'Hành dủ');
addCorrection('Hành khô', 'Hành khó');
addCorrection('Hành tây', 'Hành ty', 'Hành tảy', 'Hanh tay', 'nion');
addCorrection('Cà phê đen', 'Cà phê đen/Blaok coffee');
addCorrection('Cơm rang', 'Cơm rang/Fiied Rice');
addCorrection('Bánh quẩy', 'Bánh quẩy/Fiiedbreadstick,Voutiao', 'Bánh quấy.');
addCorrection('Đậu phụ rán', 'Dau phu ran/fried tofu');
addCorrection('Sủi dìn', 'Sủi dìn');
addCorrection('Sủi dìn nhân đậu xanh', 'Siu din nhân đậu xanh');
addCorrection('Sủi dìn nhân mè đen', 'Siu din nhãn mè đen');

addCorrection('Cốm', '(ốm');
addCorrection('Cua đồng (ăn được)', '(ta đồng (ãn dả con)');
addCorrection('Cá rô phi', '(átô phi', 'rô phi');
addCorrection('Cá rô đồng (nguyên con)', 'rô đồng (nguyên con)');
addCorrection('Cá trạch (cả xương, bỏ đầu)', 'rạch (cả xương, bỏ đầu)');
addCorrection('Cá chày', 'G chày');
addCorrection('Cá lóc (cả xương)', 'G lóc (d xương)');
addCorrection('Cá quả', 'G quả');
addCorrection('Cá trê (cả xương)', 'G trẻ (d xương)');
addCorrection('Cá ngừ', '(á ngừ', 'Gngừ');
addCorrection('Cá nục', 'Gnục');
addCorrection('Cá chép (cả con)', 'Gá chép d con');
addCorrection('Cá diếc', 'Gá diếc');
addCorrection('Cá trắm cỏ', 'Gá trắm cỏ', 'Gtắm ở');
addCorrection('Cá rô phi (cả xương)', 'Gárô phi (cả xương)');
addCorrection('Cánh gà (có xương)', '(ánh gà (d xương)');
addCorrection('Cánh gà nướng', 'Cánh gà (ss)');
addCorrection('Cá thu', '(thu', 'Gthu');
addCorrection('Chim câu (nguyên con)', '(him dâu (dả con)');
addCorrection('Muối tiêu xanh', '(Muối tiêu xanh');
addCorrection('Cua biển', '(ua biển');
addCorrection('Cua bể hấp', 'Cua bế hếp');
addCorrection('Ngao biển luộc', 'Ngao biến luộc');
addCorrection('Cùi dừa', '(ìi dừa');
addCorrection('Cùi dừa già', 'Ci dừa gid', 'Cli dừa già', 'Cui dừa già', 'Cùi dừa giả');
addCorrection('Chuối xanh', '(hối xanh');
addCorrection('Gia vị', '(la vị', 'Ga vị', 'Gav', 'Gla vị');
addCorrection('Cá bống (nguyên con)', '(á bống (nguyên con)');
addCorrection('Cua đồng (nguyên con)', '(ua đồng (nguyên con)');
addCorrection('Cá rô đồng', '(á rô đồng');
addCorrection('Cá mè (cả xương)', '(ámè (cả xương)');
addCorrection('Thịt ba chỉ luộc', 'Thịtbachiluộc/Boiledporkbely');
addCorrection('Giá đậu xanh', 'Giá dau xanh', 'Giáđậuxanh/Mungbeansprout', 'Giáđậuyanh/Mungbeansprout', 'ìu xanh/Mungbean sprout');
addCorrection('Lá lốt', 'lolotleaves');
addCorrection('Chả lá lốt', 'Cha lá lốt', 'Chả la lốt');
addCorrection('Chả mỡ lợn', 'Cha mỡ lợn');
addCorrection('Chả cá thu rán', 'Chả ca thu rán');
addCorrection('Chả cốm', 'Chácốm');
addCorrection('Chả lợn', 'Chảlợn');
addCorrection('Chả quế', 'hả quế');
addCorrection('Chè bà cốt', 'Che bạc cốt');
addCorrection('Tỏi phi', 'Tỏi phi/Fiied garlic');
addCorrection('Cánh gà nướng', 'QChiekenwing');
addCorrection('Nước rau má', 'Sinhtốraumá/Greenwortjuiee');
addCorrection('Xì dầu', 'XI đầu/Soybean sauoe liquid', 'Xi dầu', 'Xidầu');
addCorrection('Lươn', 'lượn');
addCorrection('Lươn chiên giòn', '- pike');
addCorrection('Dạ dày lợn luộc', 'Dạdàylợnluộe/boiledhogstomach');
addCorrection('Ốc', 'Ốcn|');
addCorrection('Cần tây', 'Can tây', 'Gntây', 'ến tây');
addCorrection('Củ sắn luộc (củ nguyên)', 'Củ sản luộc (củ nguyên)');
addCorrection('Củ sắn luộc (miếng)', 'miếng)');
addCorrection('Sắn luộc', 'Sản luộc');
addCorrection('Sắn tàu', 'San tàu');
addCorrection('Củ cải', 'Cù cải');
addCorrection('Dọc mùng', 'Doc mùng');
addCorrection('Gan lợn', 'Gnlợn');
addCorrection('Hạt lựu', 'HạtLưu');
addCorrection('Hạt sen', 'Hạtsen');
addCorrection('Hạt sen tươi', 'Hạt se tươi');
addCorrection('Hạt sen khô hầm', 'Hạt sen khô ham');
addCorrection('Hạt đác', 'Hat đác');
addCorrection('Kê nấu', 'Kẻ nấu');
addCorrection('Kim chi cải thảo muối', 'Kim chỉ cải thảo muối');
addCorrection('Lách bò chiên', 'Lach bo chién');
addCorrection('Lá đinh lăng', 'Lá Dinh lãng');
addCorrection('Lá hành', 'Lá hanh');
addCorrection('Lá mơ lông', 'Lá mơ lồng');
addCorrection('Lòng dồi rán', 'Lòng dồi');
addCorrection('Lòng non luộc', 'Lòng non luộc/Bboiled Hog intestine Quất/Kumquat');
addCorrection('Tương cà', 'Tuong Ca');
addCorrection('Tương nếp', 'Tuong nép', 'lương nếp');
addCorrection('Tương bần', 'ương bán');
addCorrection('Tim lợn', 'Tìm lợn', 'Tìmlgn');
addCorrection('Tim gà', 'ìm gà');
addCorrection('Mắm tôm đặc', 'Mam tom đặc');
addCorrection('Mắm tôm + đường', 'Mam tôm +đường');
addCorrection('Mắm tôm loãng', 'Mam tôm loãng', 'Mảm tôm loãng');
addCorrection('Mắm tôm', 'Măm tôm', 'Mầm tôm');
addCorrection('Mắm', 'Mẩm');
addCorrection('Măng chua', 'Măng cua');
addCorrection('Mướp', 'Mưốp');
addCorrection('Mướp đắng', 'Mướp đẳng');
addCorrection('Mãng cầu xiêm', 'Mãng cầu xiềm');
addCorrection('Muối', 'Muốt');
addCorrection('Ngải cứu', 'Ngãi cứu');
addCorrection('Ngải cứu nấu', 'Ngãi cứu nếu');
addCorrection('Ngải cứu nấu canh', 'Ngồi cứu nếu canh');
addCorrection('Nước gà tần', 'Nước gà tan');
addCorrection('Phở chiên phồng', 'liên phồng');
addCorrection('Rau bí', 'Raubí');
addCorrection('Rau cải', 'Raudi', 'Rau di');
addCorrection('Rau dền luộc', 'Rau giền luộc');
addCorrection('Rau ngổ', 'Rau ngồi');
addCorrection('Rau ngổ, mùi tàu', 'Rau ngồ, mùi tàu');
addCorrection('Riêu cua đồng', 'Riéu cua đồng');
addCorrection('Roi (mận)', 'Gioi (mận)');
addCorrection('Rau húng chó', 'Rau húng chó/Thai basil');
addCorrection('Dồi cá thu chiên', 'Dổi Cá thu chiên', 'Dồi Cá thu chiên');
addCorrection('Dồi lợn luộc', 'Di lợn luộc');
addCorrection('Cuống họng lợn chiên', 'Cuổng lợn chiên');
addCorrection('Sụn rán', 'Sun rán');
addCorrection('Sốt BBQ', 'SốtBBQ/BBQ sauce');
addCorrection('Sốt bơ', 'Sốtbơ/Butter sauce');
addCorrection('Sốt me', 'Sốtme/Tamarind sauce', 'Sốtme/Tamarind sauces');
addCorrection('Thịt lợn dải luộc', 'Thịt lợn giải luộc');
addCorrection('Thịt ba chỉ', 'Thịt ba chì', 'Thịt ba chị', 'Thịtba chỉ');
addCorrection('Thịt chân giò', 'Thị chân giờ');
addCorrection('Thịt chân giò luộc', 'Thị chân giò lộc');
addCorrection('Thịt chân giò (cả xương)', 'Thịt chân giò (dả xương)');
addCorrection('Thịt gà rán', 'Thị gà rấn');
addCorrection('Thịt lợn mông', 'Thị lợn mông', 'Thịtlợn mông');
addCorrection('Thịt đùi gà', 'Thị đùi gà');
addCorrection('Thịt đùi gà rán', 'Thịt đùi gà rần');
addCorrection('Thịt gà ta lườn hầm', 'Thịt gà ta lườn ham');
addCorrection('Thịt gà ta', 'ta (nguyên con)');
addCorrection('Thịt móng giò nấu giả cầy', 'Thịt móng giò nấu gia cay');
addCorrection('Thịt ếch (phần đùi)', 'Thịtếth (phán đùi');
addCorrection('Thịt ốc nhồi', 'Thịtốc nhồi');
addCorrection('Thịt lợn ba chỉ kho', 'Thịt lợn Ba chỉ kho');
addCorrection('Thì là', 'TBìà', 'Thì');
addCorrection('Thìa là', 'Tha là', 'Thia là', 'Thìlà');
addCorrection('Tía tô', 'Tia tô', 'Tíatô', 'Tía tỏ');
addCorrection('Táo đỏ khô', 'Táo khô tắn');
addCorrection('Tép khô rang', 'Tếp khõ rang');
addCorrection('Tôm biển luộc', 'Tôm biến luộc', 'Tom biến luộc');
addCorrection('Tôm biển (phần ăn được)', 'Tôm biển (phán ăn được)');
addCorrection('Trai xào', 'Tri sào', 'Tai xào');
addCorrection('Ý dĩ', 'Ýdi');
addCorrection('Đường đỏ', 'Đường do');
addCorrection('Khấu đuôi lợn luộc', 'Khấu Đuôi lợn luộc');
addCorrection('Dưa chuột muối', 'Dưa chuột mudi');
addCorrection('Cam (không vỏ)', 'Gam (không vỏ)');
addCorrection('Nước sốt chấm', 'Sốt ướp Nước sốt chẩm');
addCorrection('Trân châu trắng', 'White tapioca pearls');
addCorrection('Trân châu', 'Trânchâu', 'Trânchâu/Tapioca pearls');
addCorrection('Mứt dừa khô', 'Mứtdừa khô', 'Mứtdừa khô/Dried coconut');
addCorrection('Cùi dừa', 'Cùidừa', 'Cùidừa/Copra coconut');
addCorrection('Cà rốt xào', 'Càrốtxào', 'Càrốtxào/Stirffled carrot');
addCorrection('Lưỡi lợn luộc', 'Lưỡilợnluộc', 'Lưỡilợnluộc/BoiledPorkTongue');
addCorrection('Dưa cải muối', 'Dưacảimuối', 'Dưacảimuối/PikledMustardgreen');
addCorrection('Cải bắp xào', 'Cảibấpxäo', 'Cảibấpxäo/StirfriedCabbage');
addCorrection('Cơm tẻ', 'Cơm tẻ/RiĨce');
addCorrection('Bí xanh nấu canh', 'Bíxanh nấu canh', 'BÍxanh nấu canh', 'Bíxanh nấu canh/Cooked wax gourd');
addCorrection('Nước canh bí xanh', 'Nướccanhbíxanh', 'Nướccanhbíxanh/Bonebroth');
addCorrection('Cánh gà chiên', 'Cánhgàchiên', 'Cánhgàchiên/Friedchicken wing');
addCorrection('Cà rốt', 'CàrốtGarrt');
addCorrection('Đu đủ', 'Đuđủ', 'Đuđủ/Papaya');
addCorrection('Chè đỗ xanh', 'Chèđổ xanh', 'Chèđổ xanh/Sweetgruelwihmungbean');
addCorrection('Trân châu + củ mã thầy', 'Tapioca pearls + Water chestnut');
addCorrection('Trứng cút luộc', 'Trứngcútluộc', 'Trứngcútluộc/Boiledqualeggs', 'Trứngcútluộc/Bolledqualeggs');
addCorrection('Tiết lợn luộc', 'Tiếtlợnluộc', 'Tiếtlợnluộc/Bolledporkblood');
addCorrection('Nước dùng', 'Nướcdùng', 'Nướcdùng/Bone broth');
addCorrection('Thịt lợn vai xay', 'Thị lợn vai xay', 'Thị lợn vai xay/Minced pork shoulder');
addCorrection('Mực tươi', 'Mựetươi', 'Mựetươi/Cutlefish,raw(Squid)');
addCorrection('Giá đậu xanh', 'Giáđậuxanh', 'Giáđậuxanh/Mungbeansprout');
addCorrection('Ớt', 'Ớuchli');
addCorrection('Chanh, ớt', 'Chanh, ớULemon/chili');
addCorrection('Rau cần', 'Rau Cần/Watrer celery');
addCorrection('Bánh rán bọc đường (60g/cái)', 'g/cái)');
addCorrection('Củ sắn luộc (củ nguyên)', 'Củ sản luộc (củ nguyên)');
addCorrection('Củ sắn luộc (3 miếng)', 'Củ sắn luộc (miếng)');
addCorrection('Rau mùi', 'Rau mũi', 'Rau mũi/Coriander');
addCorrection('Rau kinh giới', 'Raukinh giới', 'Raukinh giới/Sweet marjoram');
addCorrection('Rau ngổ', 'Raungổ', 'Raungổ/Rice paddy herb');
addCorrection('Hành tây', 'nion');
addCorrection('Nước đường, gừng', "'Sugar syrup, ginger");
addCorrection('Sủi dìn nhân mè đen', 'Blacksesamefilingsweetricebals');
addCorrection('Sữa bột nguyên kem Dutch Lady', 'Sữa bột nguyên kem Ducth Lady');
addCorrection('Sữa chua không đường TH True Yogurt', 'Sữa chua không đường THTrueyogurt');
addCorrection('Bánh đa đỏ', 'Banh da do');
addCorrection('Bánh rán nhân đỗ', 'Bánh rán nhân dỗ');
addCorrection('Bột chiên xù, bột mỳ', 'Bột chiên xù, Bột mỹ');
addCorrection('Bột ca cao', 'Bộtca cao');
addCorrection('Bột năng', 'Bộtnăng');
addCorrection('Cà chua nấu', 'Ca chua nấu');
addCorrection('Cà muối nén', 'Ca mudi nén');
addCorrection('Cá rô phi', 'Ca ro phi');
addCorrection('Cải ngọt luộc', 'Cai ngọt luộc');
addCorrection('Cần ta', 'Can ta');
addCorrection('Cháo đỗ đen', 'Cháo đô đen');
addCorrection('Cà rốt', 'Cà rốU', 'Cà rốUCaot', 'Càrố', 'Càrốt', 'CàrốtU');
addCorrection('Cá rô phi rán', 'Cá rô phi rần');
addCorrection('Cá thu rán', 'Cá thu rần');
addCorrection('Cá bò chiên', 'Cábò chiên');
addCorrection('Cùi dừa kho', 'Cùidừa kho');
addCorrection('Cải ngọt chần', 'Cải ngọt chăn');
addCorrection('Cải xanh luộc', 'Cảixanh luộc');
addCorrection('Nước chấm (nước mắm)', 'Dipping sauce (Fish sauce)');
addCorrection('Dưa hấu', 'Dưahấu');
addCorrection('Riềng', 'Giềng');
addCorrection('Ớt khô chưng mỡ', 'Gt khô chưng mỡ');
addCorrection('Ớt tươi', 'Gt tươi');
addCorrection('Ớt đỏ', 'Gt đỏ', 'Odo', 'TEE THES NHƯ Ớt đỏ');
addCorrection('Hạt chia', 'Hat chia', 'Hạtchia');
addCorrection('Há cảo hấp', 'Há cáo hấp');
addCorrection('Khoai tây rán', 'Khoai tây rấn');
addCorrection('Lá lốt', 'Lálốt');
addCorrection('Lườn gà luộc', 'Lườn ga luộc', 'Lưỡn gà luộc');
addCorrection('Lạc rang dầu', 'Lạc rang dấu');
addCorrection('Ốc bông', 'Lốc bông', 'lốc bông/Tiger moon snails');
addCorrection('Ốc mít', 'Lốc mít', 'lốc mít/Boiled apple snail');
addCorrection('Móng giò lợn luộc', 'Móng gid lợn luộc');
addCorrection('Móng giò giả cầy', 'Móng giả cầy');
addCorrection('Nước chấm', 'Nước chẩm');
addCorrection('Nước sốt cua', 'Nước xốt cua');
addCorrection('Nước sốt cà chua', 'Nước sốtcàchua');
addCorrection('Nước pha mật ong', 'Nướcpha mậtong');
addCorrection('Nạm bò luộc', 'Nạm bö luộc');
addCorrection('Cà rốt', 'Qiốt');
addCorrection('Cà tím', 'Qtím');
addCorrection('Quả bơ', 'Quả bo');
addCorrection('Quả thanh long', 'Quảthanh long');
addCorrection('Quất chín (cả vỏ)', 'Quất chín (cả vo)');
addCorrection('Rau xà lách, rau cần', 'Rau xà lách, rau căn');
addCorrection('Rau mùi, hành lá', 'Raumùi,hành lá');
addCorrection('Xoài chín', 'Ripe mango');
addCorrection('Nước sốt', 'Sauces');
addCorrection('Mắm tôm, chanh', 'Shrimp paste + lemon');
addCorrection('Sườn xào chua ngọt', 'Suờn xào chua ngọt');
addCorrection('Tía tô, lá lốt', 'Tat lálốt');
addCorrection('Thịt lợn ba chỉ', 'Thit lgn ba chi');
addCorrection('Thạch matcha', 'Thạch macha');
addCorrection('Thịt ba chỉ rán', 'Thịt ba chỉ rần', 'Thịtba chỉ rán');
addCorrection('Thịt bò có gân hầm', 'Thịt bò có gân hâm');
addCorrection('Thịt bò nạm hầm', 'Thịt bò nạm hãm');
addCorrection('Thịt bò sống', 'Thịt bò ss');
addCorrection('Thịt bò thăn áp chảo', 'Thịt bò thăn áp cháo');
addCorrection('Thịt cua bể rán', 'Thịt cua bể rần');
addCorrection('Thịt lợn xay rán', 'Thịt lợn xay rần');
addCorrection('Thịt bò bắp', 'Thịtbò bắp');
addCorrection('Thịt lợn sấn băm', 'Thịtlợn sấn băm');
addCorrection('Tép khô', 'Tếp khô');
addCorrection('Đu đủ xanh', 'U đủ xanh');
addCorrection('Nước cốt dừa', 'Wee cốt dira');
addCorrection('Xì dầu', 'Xìdu');
addCorrection('Xôi trắng (đồ)', 'Xôi trang (đồ)');
addCorrection('Bột làm vỏ ngoài', 'Ột làm vỏ ngoài', 'ột làm vỏ ngoài');
addCorrection('Trứng gà', 'Ứng gà');
addCorrection('Chả lợn mỡ', 'Cha\u0309 l\u01a1\u0323n m\u01a1\u0303');
addCorrection('Hủ tiếu', 'Hủ Tiếu');
addCorrection('Rau cần', 'Rau Cần');
addCorrection('Rau cần ta', 'Rau Cần ta');
addCorrection('Nộm su hào', 'Nộm Su hào');
addCorrection('Nem lụi', 'Nem Lụi');
addCorrection('Bột chiên xù', 'Bột Chiên xù');
addCorrection('Chè đậu xanh', 'Chè Đậu xanh');
addCorrection('Chè đậu đen', 'Chè Đậu đen');
addCorrection('Hẹ, thì là, mùi', 'Hẹ, Thì là, mùi');
addCorrection('Hành, thìa là', 'Hành, Thìa là');
addCorrection('Rau thơm, hoa chuối', 'Rau thơm, Hoa chuối');

const SOURCE_CORRECTIONS = new Map([
  ['VPF-000174|am', 'Nấm'],
  ['VPF-000398|am', 'Cam'],
  ['VPF-000164|gdau', 'Cà chua'],
  ['VPF-000119|gda', 'Cà chua'],
  ['VPF-000119|gtoiaxuong', 'Cá trôi (cả xương)'],
  ['VPF-000123|dua', 'Cà chua'],
  ['VPF-000060|gdi', 'Củ cải'],
  ['VPF-000110|', 'Muối'],
  ['HAP-223012|l', 'Chanh'],
  ['HAN-121062|saivn', 'Mì chính'],
  ['HAN-113068|thitboloailuge', 'Thịt bò loại 1 luộc'],
  ['HAP-213055|tsmm', 'Tiêu xay'],
  ['SFF-122003|da', 'Dầu ăn'],
  ['SFF-113067|drsipdtrrfttmralhuih', 'Nước dùng xương'],
  ['HAN-122023|bicavo', 'Ổi (cả vỏ)'],
  ['HAN-113056|tuoi', 'Ớt tươi'],
  ['SFF-211061|nuoc', 'Nước trộn'],
  ['SFF-121001|chelen', 'Chè đỗ đen'],
  ['HAN-112025|g', 'Chân gà chiên (189g)'],
  ['HAN-112028|g', 'Chân gà (163g)'],
  ['HAN-112029|g', 'Chân gà (183g)'],
]);

function cleanPunctuation(value) {
  return String(value || '')
    .normalize('NFC')
    .trim()
    .replace(/^[\s~=`>“”"'¬§]+/u, '')
    .replace(/[\s.;,:]+$/u, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim();
}

function capitalizeSentenceStart(value) {
  const text = cleanPunctuation(value);
  if (!text) return text;
  if (/^[a-zàáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/u.test(text)) {
    return text[0].toLocaleUpperCase('vi') + text.slice(1);
  }
  return text;
}

function stripBilingualEnglish(value) {
  const text = cleanPunctuation(value);
  if (!text.includes('/')) return text;
  const parts = text.split('/').map(p => cleanPunctuation(p)).filter(Boolean);
  if (parts.length <= 1) return parts[0] || text;
  const right = parts[parts.length - 1];
  const looksEnglish = /[A-Za-z]/.test(right) && (
    /^[\x20-\x7E]+$/.test(right)
    || /(?:boiled|fried|steamed|grilled|roasted|sauce|sauces|chili|chỉli|onion|noodle|vermicelli|rice|fiee|riee|riĩce|fich|mỉlk|sỉu|íries|cartlage|pork|beef|chicken|fish|shrimp|egg|qualeggs|milk|flour|sugar|oil|soup|broth|tofu|lettuce|carrot|papaya|lemon|lime|kumquat|coconut|banana|herb|basil|celery|cabbage|spinach|sprout|peanut|sesame|sausage|yogurt|caramel|jelly|tapioca|crab|snail|clam|goose|duck|quail|buffalo|melon|pear|grape|apple|mango|coffee|tea|soda|ketchup|mayonnaise|syrup)/i.test(right)
  );
  if (looksEnglish || right.toLowerCase() === parts[0].toLowerCase()) {
    return parts[0];
  }
  return text;
}

function normalizeIngredientLabel(value) {
  const stripped = stripBilingualEnglish(value);
  const key = keyOf(stripped);
  if (CORRECTIONS.has(key)) return capitalizeSentenceStart(CORRECTIONS.get(key));
  const fixedTypos = stripped
    .replace(/\bBánh\s+mỹ\b/giu, 'Bánh mỳ')
    .replace(/\bMỹ\s+sợi\b/giu, 'Mì sợi')
    .replace(/\bChả\s+cá\s+basa\b/giu, 'Chả cá basa')
    .replace(/\bBò\/Margarine\b/giu, 'Bơ thực vật')
    .replace(/\bThịt\s+gà\s+ta\s+đùi\s+luộc\b/giu, 'Thịt gà ta đùi luộc');
  return capitalizeSentenceStart(fixedTypos);
}

function likelyOcrFragment(value) {
  const text = String(value || '').trim();
  const isBrandedYogurt = /\bTH\s+True\s+Yogurt\b/iu.test(text);
  return !text
    || /^[^\p{L}\p{N}]/u.test(text)
    || /[~|{}<>§¬\uFFFD]/u.test(text)
    || /[a-zàáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ].*\/[A-Za-z]/u.test(text)
    || (/\b(?:boiled|fried|steamed|grilled|roasted|blanched|minced|vermicelli|tapioca|margari(?:ne)?|coriander|kumquat|papaya|celery|spinach|sprout|arrowroot|sesame|sausage|yogurt|cuttlefish|buffalo|mushroom|wood ear|drumsticks|porlcrib|cartlage|dumsticks|dipping sauce|sauces|ripe mango|shrimp paste)\b/iu.test(text) && !isBrandedYogurt)
    || /(?:D[aáấ]u\s?(?:TV|IV)|Dáu|Gixoong|Midtính|sauoe|riee|\bFiied\b|\bFich\b|\bTrứng\s+vịt\s+lồn\b|\bTrứng\s+(?:chim\s+)?cứt\b|\bGà\s+rốt\b|\bMưốp\b|\bBột\s+Inh\b)/iu.test(text)
    || /\p{L}{8,}/u.test(text) && !/\s/u.test(text) && !/^(?:Pate|Caramen|Thạch|Nhãn|Na|Lê|Mít|Cam|Xoài)$/iu.test(text);
}

function chooseCorrection(recipe, ingredient) {
  const code = String(recipe.nutritionFoodCode || '');
  const names = [ingredient.name].filter(value => typeof value === 'string');
  for (const name of names) {
    const sourceKey = `${code}|${keyOf(name)}`;
    if (SOURCE_CORRECTIONS.has(sourceKey)) return capitalizeSentenceStart(SOURCE_CORRECTIONS.get(sourceKey));
  }
  for (const name of names) {
    const key = keyOf(name);
    if (CORRECTIONS.has(key)) return capitalizeSentenceStart(CORRECTIONS.get(key));
  }
  // The stored name is the reviewed value; only consult OCR text when the stored
  // name still looks corrupted. This prevents a source candidate from undoing a
  // previous correction (and avoids applying another ingredient's correction).
  if (likelyOcrFragment(ingredient.name) && typeof ingredient.ocrCandidateName === 'string') {
    const candidateKey = keyOf(ingredient.ocrCandidateName);
    if (CORRECTIONS.has(candidateKey)) return capitalizeSentenceStart(CORRECTIONS.get(candidateKey));
  }
  return normalizeIngredientLabel(ingredient.name);
}

function reviewRecipeDocument(input) {
  const document = structuredClone(input);
  if (!Array.isArray(document?.records)) throw new TypeError('Recipe document must contain a records array.');
  let correctionCount = 0;
  for (const recipe of document.records) {
    for (const ingredient of Array.isArray(recipe.ingredients) ? recipe.ingredients : []) {
      const corrected = chooseCorrection(recipe, ingredient);
      if (corrected !== ingredient.name) {
        ingredient.name = corrected;
        correctionCount += 1;
      }
    }
  }
  return { document, correctionCount };
}

function auditRecipeDocument(document) {
  const unresolvedNames = [];
  let ingredientCount = 0;
  let unreviewedRecipeCount = 0;
  for (const recipe of Array.isArray(document?.records) ? document.records : []) {
    if (!Array.isArray(recipe.ingredients) || recipe.ingredients.length === 0) unreviewedRecipeCount += 1;
    for (const ingredient of Array.isArray(recipe.ingredients) ? recipe.ingredients : []) {
      ingredientCount += 1;
      if (likelyOcrFragment(ingredient.name)) unresolvedNames.push({
        sourceCode: recipe.nutritionFoodCode,
        recipeName: recipe.name,
        ingredientName: ingredient.name,
        sourceText: ingredient.sourceText || null,
      });
    }
  }
  return {
    recipeCount: Array.isArray(document?.records) ? document.records.length : 0,
    ingredientCount,
    unreviewedRecipeCount,
    unresolvedNames,
  };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { value += '"'; index += 1; }
      else if (character === '"') quoted = false;
      else value += character;
    } else if (character === '"') quoted = true;
    else if (character === ',') { row.push(value); value = ''; }
    else if (character === '\n') { row.push(value.replace(/\r$/u, '')); rows.push(row); row = []; value = ''; }
    else value += character;
  }
  if (value.length || row.length) { row.push(value.replace(/\r$/u, '')); rows.push(row); }
  if (quoted) throw new Error('Recipe CSV contains an unterminated quoted field.');
  return rows;
}

function serializeCsv(rows) {
  return `${rows.map(row => row.map(value => {
    const text = String(value ?? '');
    return /[",\r\n]/u.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(',')).join('\n')}\n`;
}

function syncCsv(csvText, recipes) {
  const rows = parseCsv(csvText);
  const headers = rows[0] || [];
  const indexByHeader = new Map(headers.map((header, index) => [header, index]));
  for (const required of ['id', 'ingredients', 'cookingMethod']) {
    if (!indexByHeader.has(required)) throw new Error(`Recipe CSV is missing ${required}.`);
  }
  const recipeById = new Map(recipes.map(recipe => [recipe.id, recipe]));
  for (const row of rows.slice(1)) {
    const recipe = recipeById.get(row[indexByHeader.get('id')]);
    if (!recipe) continue;
    row[indexByHeader.get('ingredients')] = JSON.stringify(recipe.ingredients || []);
    row[indexByHeader.get('cookingMethod')] = recipe.cookingMethod || '';
  }
  return serializeCsv(rows);
}

function main() {
  const document = JSON.parse(fs.readFileSync(RECIPE_JSON, 'utf8'));
  const result = reviewRecipeDocument(document);
  const audit = auditRecipeDocument(result.document);
  if (audit.unreviewedRecipeCount > 0 || audit.unresolvedNames.length > 0) {
    throw new Error(`Ingredient name review found unresolved rows: ${JSON.stringify({ ...audit, unresolvedNames: audit.unresolvedNames.slice(0, 20) }, null, 2)}`);
  }
  const csvText = fs.readFileSync(RECIPE_CSV, 'utf8');
  fs.writeFileSync(RECIPE_JSON, `${JSON.stringify(result.document, null, 2)}\n`, 'utf8');
  fs.writeFileSync(RECIPE_CSV, syncCsv(csvText, result.document.records), 'utf8');
  process.stdout.write(`${JSON.stringify({ ...audit, correctionCount: result.correctionCount }, null, 2)}\n`);
}

if (require.main === module) {
  try { main(); }
  catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}

module.exports = { auditRecipeDocument, keyOf, likelyOcrFragment, reviewRecipeDocument, syncCsv };
