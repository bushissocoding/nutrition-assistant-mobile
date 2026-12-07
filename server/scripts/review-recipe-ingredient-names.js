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
  'Dáu thực vật', 'Dầu TV', 'Dầu TV.', 'Dẩu TV');
addCorrection('Mì chính', 'M dính', 'Midiính', 'Midtính', 'Mchính', 'Michính', 'Mìchính', 'Mì chính', 'Mì chính.', 'Mì chinh');
addCorrection('Hạt nêm', 'Hạtnêm', 'Hatnêm', 'Hạt nêm');
addCorrection('Bột canh', 'Bộtanh', 'Bột anh', 'Bộtcanh');
addCorrection('Bột canh', 'Bột cnh', 'Bột danh');
addCorrection('Mì chính', 'Midính');
addCorrection('Lạc hạt', 'lạchạt');
addCorrection('Cà rốt', 'Qrốt');
addCorrection('Dưa cải bẹ', 'Dưa dải bẹ');
addCorrection('Dầu ăn', 'Dãuän/Oil', 'Dẩuăn/Oil', 'Dầu ăn/Oil', 'Dâuăn/il', 'Dầu ăn', 'Dầu tay ăn');

addCorrection('Rau cải xoong', 'Gixoong');
addCorrection('Cải chíp', 'Gi chíp');
addCorrection('Nấm', 'ấm');
addCorrection('Thịt ếch', 'Thịtếch');
addCorrection('Bí xanh', '~Bíxanh', 'Bíxanh');
addCorrection('Thịt tôm', 'Thịttôm');
addCorrection('Trứng vịt', 'Trứngvit', 'Tiứngvit');
addCorrection('Ngũ vị hương', 'Ngũvịhương', 'Ngũ vịhương');
addCorrection('Thịt lợn nạc vai', 'Thịtlợnnacvai', 'Thịtnạc vi', '~Thịtnạc vi');
addCorrection('Lá lốt rán', 'Lálốtrán');
addCorrection('Đu đủ xanh', 'Đuđủxanh', 'Duddxanh', 'Dư đủ xanh', 'Bu đủ xanh', "'Đu đủ xanh", "'Đu đủ xanh/Green papaya", "'Đu đủ xanh/Green Papaya");
addCorrection('Dầu hỗn hợp', 'Dầuhỗnhợp');
addCorrection('Ớt xanh', 'Ớtxanhto');
addCorrection('Gừng tươi', 'Gừngtươi');
addCorrection('Lạc rang', 'Lạcrang');
addCorrection('Su su xào', 'Susuxào');
addCorrection('Rau mùi tàu', 'Raumùitàu');
addCorrection('Rau thơm', 'Rauthơm', 'rauthơm', 'Rau thơm', 'Rauthơm/Herb', 'Rauthơm/Herbs', 'Rauthơm/Parsley,sweetbasilleaves');
addCorrection('Nước cốt dừa', 'Nướccốtdừa', '" UETINEUT HN Nước cốt dừa');
addCorrection('Phần nước', 'Phầnnước');
addCorrection('Vừng đen', 'Vừngđen');
addCorrection('Rau xà lách', 'Rauxàlách', 'Rauxàlách/Lettuce');
addCorrection('Nộm rau củ', 'Nộmraucủ');
addCorrection('Bánh trôi nếp nhân mè đen/Black sesame filled sweet rice balls', 'Blacksesamefilingsweetricebals');
addCorrection('Lá lách bò luộc/Boiled beef spleen', 'Láláchbòluộc/Boiledbeefspleen');
addCorrection('Tổ ong bò luộc/Boiled beef tripe', 'Tổongbòluộc/Boiledbeeftipe');
addCorrection('Dạ dày bò luộc/Boiled beef stomach', 'Dạdàybòluộc/Boiledbeefstomach');
addCorrection('Ớt đỏ/Chili', 'Ớtđỏ/Chỉli', 'Ớtđỏ/Chil', 'Ớt/Chil', 'Ớt/Chỉli', 'Ớt/Chỉl', 'ỚuChili', 'ớt/Chỉl');
addCorrection('Bì lợn luộc', 'Bìlợnluộc');
addCorrection('Rau mùi/Coriander', 'Raumùi/Coriander.', 'Raumùi/Coriander', 'Raumùi/Goriander', 'Raumi/Coriander', 'i/Coriander.');
addCorrection('Thịt lợn nạc luộc/Boiled lean pork', 'Thịtlợnnạcluộc/Boiledleanpork', 'Thịlợnnướng/BBQporkskewers', 'Thịlợnngcluộc/Boiledleanpork');
addCorrection('Đậu xanh đồ/Steamed mung beans', 'Đậuxanhđô/Steamedmungbeans');
addCorrection('Bột nghệ, tỏi, riềng/Turmeric powder, garlic and galangal', 'Turmericpowder,garliejvgalangal');
addCorrection('Rau húng/Basil', 'Rauhúng/Basil', 'Rauhúng', 'Rauhúng/Basilsweetleavesraw');
addCorrection('Sả/Lemongrass', 'Sả/Lemongrass');
addCorrection('Quất/Kumquat', 'Quất/Kumquat', 'Quất/Kimquat');
addCorrection('Dứa ta/Pineapple', 'Dứata/Pineapple');
addCorrection('Nước sốt me/Tamarind sauce', 'Nướcsốtme/Tamarindsauce');
addCorrection('Dầu ăn/Oil', 'Dãuän/Oil', 'Dầu ăn/Oil', 'Dẩuăn/Oil', 'Dâuăn/il');
addCorrection('Bơ thực vật/Margarine', 'Bơ/Margarine', 'Bơthựcvật/Margarine');
addCorrection('Ốc sông hấp/Steamed river snails', 'p/Steamedriversnals');
addCorrection('Caramen/Caramel', "'Caramen/Caramel", 'Caramen/Caramel.', 'Garamen/aramel');
addCorrection('Cà rốt/Carrot', 'Càrốt/Oarrot', 'CàrốtGarrt', 'Càrố/Carrot', 'CàrốtU/Garrot');
addCorrection('Trứng cút luộc/Boiled quail eggs', 'Trứngcútluộc/Boiledquaileggs', 'Trứngcútluộc/Boledqualeggs');
addCorrection('Thịt lợn nướng/BBQ pork skewers', 'Thịlợnnướng/BBQporkskewers');
addCorrection('Đu đủ/Papaya', 'Đudủ/Papaya', 'Đuđủ/Papaya');
addCorrection('Pa-tê/Pate', 'Pate/Pate');
addCorrection('Lá nếp/Xôi lá nếp', 'lếp/PandanleafStickyrice');
addCorrection('Chả cá basa rán/Basa fish cake', 'Chảcábasarán/Basafishcake');
addCorrection('Bánh cuốn/Steamed rice rolls', 'Bánhcuốn/SteamedRiceRolls');
addCorrection('Nước mắm/Fish sauce', '(Fishsauce)', '(fish sauce)', '(Fish sauce)', 'Dipping sauoe (Fish sauce)', 'g sauoe (Fich sauoe)', 'Dipping sauoe (Fish sauoe)');
addCorrection('Khoai tây xào/Stir-fried potato', 'Khoaitâyxào/Stirfriedpotto');
addCorrection('Thịt lợn nạc kho/Braised lean pork', 'Thịlợnngckho/Braisedleanpork');
addCorrection('Ốc bươu xào/Stir-fried apple snails', 'Ốcbươuxào/Stirfriedapplesnals');
addCorrection('Lưỡi lợn luộc/Boiled pork tongue', 'Lưỡilợnluộc/BoiledPorkTongue');
addCorrection('Dưa cải muối/Pickled mustard greens', 'Dưacảimuối/PikledMustardgreen', 'Dưacảisen/Pickleddcabbage');
addCorrection('Cải bắp xào/Stir-fried cabbage', 'Cảibấpxäo/StirfriedCabbage');
addCorrection('Nước canh rau/Soup', 'Nướccanhrau/Soup');
addCorrection('Cơm tẻ/Rice', 'Cơmtẻ/Rice');
addCorrection('Hạt tiêu/Pepper', 'Hạttiêu/Pepper');
addCorrection('Riềng/Galangal', 'Riềng/Galangal');
addCorrection('Thịt heo nấm mèo/pork with wood ear and mushroom', 'porkwithwoodearandmushroom');
addCorrection('Nước chấm pha/Dipping sauce', 'Nướcchấmpha/Dippingsauces');
addCorrection('Cải ngọt luộc/Boiled leaf mustard', 'Cảinggtluộc/Bolileafmustard', 'Cảinggtluộo/Boiled mustard greens');
addCorrection('Ớt/Chili', 'Ớt/Chil');
addCorrection('Thịt lợn nạc luộc/Boiled lean pork', 'Thịlợnngcluộc/Boiledleanpork');
addCorrection('Rau răm/Laksa leaves', 'Raurăm/Laksaleaves');
addCorrection('Cải xanh luộc/Boiled mustard greens', 'Cảixanhluộc/Boilleafmustard');
addCorrection('Hành lá, rau mùi/Welsh onion and coriander', 'Hành,mùi/Welshonion,coriander', 'Hành,mùi/Welshonion,corianderc');
addCorrection('Tôm đồng rang/Stir-fried freshwater shrimp', 'Tômđồngrang/StirfriedShimp', 'Tômđồngrang/StirfriedShrimp');
addCorrection('Cá rô phi rán/Fried tilapia fish', 'Cárôphichiên/Friedtlapiafish', 'á rô phi rán/Fried Tilapia fich', 'á rô phi rán/Fiied Tilapia fish');
addCorrection('Nem cá rô phi/Tilapia spring rolls', 'Nemcárôphi/Tilapiaspringrols');
addCorrection('Cá thu chiên/Fried mackerel fish', 'Cáthuchiên/Fiedmackerelfsh');
addCorrection('Hẹ lá/Chive', 'Hẹlá/Chive');
addCorrection('Bánh đa trắng/Thick rice noodles', 'Bánhđatrắng/Thickricenoodle');
addCorrection('Nhãn/Longan', 'Nhãn/Longan');
addCorrection('Lê/Pear', 'Lê/Pear');
addCorrection('Chè hạt sen/Sweet lotus seed soup', 'Chềhạtsen/Sweetlotusseedsoup');
addCorrection('Sốt mayonnaise/Mayonnaise', 'Sốtmayonnaise/Mayonnaise');
addCorrection('Bột mì/Flour', 'Bộtmÿ/Four', 'Bộtmỳ/Four', 'Bộtmỳ/Flour', 'Bộtmỳ/Flour');
addCorrection('Xúc xích/Sausage', 'Xúcxích/Sausage');
addCorrection('Phô mai/Cheese', 'Phomai/Cheese', 'Phômai/Cheese');
addCorrection('Sữa không đường/Unsweetened milk', 'Sữakhôngđường/Nosugarmik');
addCorrection('Bánh gio/Sticky rice ash dumpling', 'Bánhgio/Stickyriceashdumpling');
addCorrection('Thịt lợn ba chỉ kho tàu/Braised pork belly', 'Thịtlợnbachikhotàu/Braisedporkbely');
addCorrection('Nước canh bí xanh/Bone broth', 'Nướccanhbíxanh/Bonebroth', 'Nướccanhbixanh/Bonebioth');
addCorrection('Cá trắm cỏ kho/Braised grass carp', 'Cátrắmcỏkho/Braisedgrasscarp');
addCorrection('Cải thảo luộc/Boiled cabbage', 'Cảithảoluộc/BolledCabbage');
addCorrection('Nước xương nấu bí/Bone broth', 'Nướcxươngnấubi/Bonebith');
addCorrection('Thịt lợn ba chỉ rán/Fried pork belly', 'Thịtlợnbachirán/Friedporkbely');
addCorrection('Măng tre xào/Stir-fried bamboo', 'Măngtrexao/StrFiiedbamboo');
addCorrection('Tỏi ta/Garlic', 'Tỏita/Garlic');
addCorrection('Sụn bò rán/Fried beef cartilage', 'Sụnborán/Friedbeefcartlage');
addCorrection('Dạ dày bò rán/Fried beef stomach', 'Dạdàybòrán/Friedbeefstomach');
addCorrection('Nước chấm pha/Mixed fish sauce', 'Nướcchấmpha/Mixedfishsauce');
addCorrection('Rau thơm/Herbs', 'Rauthơm/Herbs');
addCorrection('Chanh, ớt, tỏi/Lemon, chili and garlic', 'Chanh,ớ,tỏi/Lemon,chil,ganie');
addCorrection('Mực tươi/Cuttlefish, raw (squid)', 'Mựetươi/Cutlefish,raw(Squid)');
addCorrection('Tiết lợn luộc/Boiled pork blood', 'Tiếtlgnluộc/Bolledporkblood', 'Tiếtlợnluộc/Bolledporkblood');
addCorrection('Tiết ngan luộc/Boiled goose blood', 'Tiếtnganluộc/Boiledgooseblood');
addCorrection('Chanh/Lemon', 'COhanh/Lemon', 'Chanh/Lemon.', 'Chanh/Lemon');
addCorrection('Cà chua/Tomato', 'Càchua/Tomato');
addCorrection('Bánh đa đỏ/Red thick rice noodles', 'Bánhđaỏ/Redthickrieenoodie');
addCorrection('Rau muống luộc/Boiled water spinach', 'Raumuốngluộo/Boilwaterspinach', "'Rau muống luộc/Boiled water spinach");
addCorrection('Nước sốt/Sauces', 'NướcsốUSauoes');
addCorrection('Mọc/Meatball', 'Mọo/Meatball', 'Moc/meatball');
addCorrection('Giò tai lợn/Steamed pork ear', 'Giòtailgn/steamedpokearrgl');
addCorrection('Rau húng/Basil', 'Rauhúng/Basil', 'Rauhúng/Basilsweetleavesraw');
addCorrection('Nước sốt/Syrup', 'NướcsốUSyrup');
addCorrection('Rau thơm, xà lách/Herbs and lettuce', 'Rauthơm,xàlách/Herb,lettuce');
addCorrection('Đu đủ chín/Ripe papaya', 'Đuđủchín/papaya,ripe', "'Đu đủ chín/Ripe Papaya");
addCorrection('Xôi nếp cẩm/Black sticky rice', 'Xôinếpcẩm/stickyricedarkviolet', 'Xôi nếp cẩm/Blaok stioky riee.');
addCorrection('Trân châu đen/Black tapioca pearls', 'Trânchâuđen/Blacktapiocapearl');
addCorrection('Thạch/Jelly', 'Thạch/Jelly', 'Thạoh/Jelly');
addCorrection('Bơ sáp/Avocado', 'Bơsáp/Avooado');
addCorrection('Nho/Grape', 'Nho/Grape');
addCorrection('Nấm/Mushroom', 'Nấm/Mushroom');
addCorrection('Mộc nhĩ/Wood ear mushroom', 'Mộcnhĩ/Woodear');
addCorrection('Trứng vịt luộc/Boiled duck eggs', 'Tiứngvitluộe/Boledduckeggs', 'Trứngcútluộc/Boledqualeggs');
addCorrection('Rau xà lách/Lettuce', 'Rauxàlách/Lettuce');
addCorrection('Dưa chuột, đồ chua, rau mùi', 'Dưa chuột, đồ chua, rau mùi');
addCorrection('Coconut steamed sticky rice', 'Coconut steamed sticky riee');
addCorrection('Sụn vai nấu/Pork shoulder cartilage', "'Sụn vai nấu/Pork shoulder cartlage");
addCorrection('Đùi gà chiên/Fried chicken drumsticks', 'Đùi gà chiên/Fiied chicken dumsticks', 'Fiied chicken dumsticks with sauce');
addCorrection('Cá tẩm bột chiên/Crispy fried fish', 'Cá tẩm bột chiên/Crispy fried fich');
addCorrection('Thịt bò/Raw beef, grade 1', 'Thịt bò/Raw beef, grade |');
addCorrection('Chuối xanh luộc/Cooked green banana', "'Sườn lợn xào chua ngọt/ ooked green banana");
addCorrection('Sườn lợn xào chua ngọt/Sweet and sour pork ribs', "'Sweet and sour pork ribs");
addCorrection('Sườn sụn quay/BBQ pork ribs', "'Sườn sụn quay/BBQ porkribs");
addCorrection('Sườn sụn/Pork rib cartilage', "'Sườn sụn/Pork rib cartilage.");
addCorrection('Cùi dừa non sống/Raw immature coconut kernel', "'Coconut immature kernel,raw.");
addCorrection('Sữa bò không đường/Unsweetened cow milk', "'Sữa bò không đường/No sugar milk.");
addCorrection('Sữa chua ngọt/Sweetened yogurt', "'Sweetened yogurt");
addCorrection('Xôi nếp dừa/Coconut sticky rice', 'Coconut steamed sticky rice');
addCorrection('Chanh/Green lime', 'Chanh/Lime');
addCorrection('Mì trứng/Egg noodles', 'Mỹ sợi/Egg noodle');
addCorrection('Cải ngọt luộc/Boiled mustard greens', 'Cảinggtluộo/Boiled mustard greens');
addCorrection('Thịt lợn xá xíu/Char siu pork', 'Thịt lợn xá xíu/Char sỉu');
addCorrection('Bóng bì lợn/Boiled pig bladder', 'Bóngbilợn/Bolled pig bladder');
addCorrection('Nấm hương/Mushroom, Chinese dried', 'Nấm hương/Mushroom Chinese dried-');
addCorrection('Sủi cảo chiên/Fried wonton', 'Sủi cáo chiên/Fried Wonton');
addCorrection('Hành phi/Fried shallot', 'Hành phi/Fiied shallot');
addCorrection('Cà phê đen/Black coffee', 'Cà phê đen/Blaok coffee');
addCorrection('Nước chấm pha/Fish sauce', 'Nước chấm pha/Fish sauce');
addCorrection('Cơm rang/Fried rice', 'Cơm rang/Fiied Rice');
addCorrection('Bánh quẩy/Fried bread sticks', 'Bánh quẩy/Fiiedbreadstick,Voutiao');
addCorrection('Đậu phụ rán/Fried tofu', 'Dau phu ran/fried tofu');
addCorrection('Sủi dìn/Sweet rice dumpling', 'Sủi dìn');

// Final corrections for recurring Vietnamese OCR confusions and merged bilingual labels.
addCorrection('Cốm', '(ốm');
addCorrection('Củ cải trắng', '( di trắng', '(j dải trắng');
addCorrection('Cua đồng (ăn được)', '(ta đồng (ãn dả con)');
addCorrection('Cá rô phi', '(átô phi');
addCorrection('Cánh gà (có xương)', '(ánh gà (d xương)');
addCorrection('Cá thu', '(thu');
addCorrection('Chim câu (nguyên con)', '(him dâu (dả con)');
addCorrection('Muối tiêu xanh', '(Muối tiêu xanh');
addCorrection('Cua biển', '(ua biển');
addCorrection('Cùi dừa', '(ìi dừa');
addCorrection('Cà chua', '(à chua', '( chua');
addCorrection('Chuối xanh', '(hối xanh');
addCorrection('Gia vị', '(la vị');
addCorrection('Cá bống (nguyên con)', '(á bống (nguyên con)');
addCorrection('Cua đồng (nguyên con)', '(ua đồng (nguyên con)');
addCorrection('Cá rô đồng', '(á rô đồng');
addCorrection('Cá mè (cả xương)', '(ámè (cả xương)');
addCorrection('Cá ngừ', '(á ngừ');
addCorrection('Sả / Lemongrass', 'Sả/Lemongrass');
addCorrection('Rau húng / Basil', 'Rauhúng/Basil');
addCorrection('Bơ / Margarine', 'Bơ/Margarine');
addCorrection('Bơ thực vật / Margarine', 'Bơthựcvật/Margarine');
addCorrection('Nấm / Mushroom', 'Nấm/Mushroom');
addCorrection('Riềng / Galangal', 'Riềng/Galangal');
addCorrection('Thịt ba chỉ luộc/Boiled pork belly', 'Thịtbachiluộc/Boiledporkbely');
addCorrection('Giá đậu xanh/Mung bean sprouts', 'Giáđậuxanh/Mungbeansprout', 'Giáđậuyanh/Mungbeansprout');
addCorrection('Lá lốt/Lolot leaves', 'lolotleaves');
addCorrection('Tỏi phi/Fried garlic', 'Tỏi phi/Fiied garlic');
addCorrection('Cánh gà nướng/Grilled chicken wings', 'QChiekenwing');
addCorrection('Nước rau má/Green pennywort juice', 'Sinhtốraumá/Greenwortjuiee');
addCorrection('Hành phi/Fried shallot', 'Bánh cuốn nóng nhân thịU Hành phi/Fiied shallot');
addCorrection('Xì dầu/Soybean sauce', 'XI đầu/Soybean sauoe liquid');
addCorrection('Lươn chiên giòn/Fried eel', '- pike');
addCorrection('Dạ dày lợn luộc/Boiled hog stomach', 'Dạdàylợnluộe/boiledhogstomach');
addCorrection('Trứng cút luộc/Boiled quail eggs', 'Trứngcútluộc/Boiledqualeggs', 'Trứngcútluộc/Bolledqualeggs');
addCorrection('Thịt bò loại 1/Beef, grade 1', 'Thịtbòlogil/Beefmeatgradel');
addCorrection('Ốc', 'Ốcn|');
addCorrection('Tiết lợn luộc / Boiled pork blood', 'Tiếtlợnluộc/Boiledporkblood', 'Tiếtlợnluộc/Bolledporkblood');
addCorrection('Mọc / Meatball', 'Mọc/Meatball', 'Mọo/Meatball', 'Moc/meatball');
addCorrection('Bánh cuốn nóng nhân thịt', 'Bánh cuốn nóng nhân thịU Hành phi/Fiied shallot');
addCorrection('Nước mắm/Fish sauce', 'Nước mắm/Fish sauce');
addCorrection('Thịt lợn nạc luộc/Boiled lean pork', 'Thịt lợn nạc luộc/Boiled lean pork');

const SOURCE_CORRECTIONS = new Map([
  ['VPF-000164|gdua', 'Dưa chua'],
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
  ['SFF-113067|nen', 'Mè rang'],
  ['SFF-113067|drsipdtrrfttmralhuih', 'Nước dùng xương'],
]);

function cleanPunctuation(value) {
  return String(value || '')
    .trim()
    .replace(/^[\s~=`>“”"'¬§]+/u, '')
    .replace(/[\s.;,:]+$/u, '')
    .trim();
}

function likelyOcrFragment(value) {
  const text = String(value || '').trim();
  return !text
    || /^[^\p{L}\p{N}]/u.test(text)
    || /[~|{}<>§¬�]/u.test(text)
    || /(?:D[aáấ]u\s?(?:TV|IV)|Dáu|Gixoong|Midtính|sauoe|cartlage|riee|dumsticks|\bFiied\b|\bFich\b)/iu.test(text)
    || /\p{L}{8,}/u.test(text) && !/\s/u.test(text) && !/^(?:Pate|Caramen|Thạch|Nhãn|Na|Lê|Mít|Cam|Xoài)$/iu.test(text);
}

function chooseCorrection(recipe, ingredient) {
  const code = String(recipe.nutritionFoodCode || '');
  const names = [ingredient.name].filter(value => typeof value === 'string');
  for (const name of names) {
    const sourceKey = `${code}|${keyOf(name)}`;
    if (SOURCE_CORRECTIONS.has(sourceKey)) return SOURCE_CORRECTIONS.get(sourceKey);
  }
  for (const name of names) {
    const key = keyOf(name);
    if (CORRECTIONS.has(key)) return CORRECTIONS.get(key);
  }
  // The stored name is the reviewed value; only consult OCR text when the stored
  // name still looks corrupted. This prevents a source candidate from undoing a
  // previous correction (and avoids applying another ingredient's correction).
  if (likelyOcrFragment(ingredient.name) && typeof ingredient.ocrCandidateName === 'string') {
    const candidateKey = keyOf(ingredient.ocrCandidateName);
    if (CORRECTIONS.has(candidateKey)) return CORRECTIONS.get(candidateKey);
  }
  return cleanPunctuation(ingredient.name);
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
