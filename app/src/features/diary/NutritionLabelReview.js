import { useState } from 'react';
import { ActivityIndicator, Image, Modal, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import TextInput from '../../shared/components/ScalableTextInput';
import { calculateLabelPortionPreview, parseLabelDecimalInput } from '../../services/nutrition-label-ocr.cjs';
import { NUTRIENTS } from '../profile/profile-model.cjs';
import { colors, radius } from '../../theme/tokens';

function buildPortionPresets(draft) {
  const candidates = [];
  const basis = parseLabelDecimalInput(draft?.basisAmountG);
  const netWeight = parseLabelDecimalInput(draft?.netWeightG);
  if (basis !== null && basis >= 0.001 && basis <= 5000) {
    candidates.push({ label: `1 khẩu phần (${basis}g)`, grams: basis });
  }
  if (netWeight !== null && netWeight >= 0.002 && netWeight <= 5000) {
    const half = Math.round((netWeight / 2) * 10) / 10;
    if (half >= 0.001) candidates.push({ label: `1/2 gói (${half}g)`, grams: half });
  }
  if (netWeight !== null && netWeight >= 0.001 && netWeight <= 5000) {
    candidates.push({ label: `Cả gói (${netWeight}g)`, grams: netWeight });
  }
  candidates.push({ label: '100g', grams: 100 });
  const seen = new Set();
  return candidates.filter(item => {
    const key = String(item.grams);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export default function NutritionLabelReview({
  draft,
  onChange,
  onChangeNutrient,
  portionGrams,
  onChangePortionGrams,
  mealType,
  mealTypes,
  onChangeMealType,
  mealSource,
  onChangeMealSource,
  foodPriceVnd = '',
  onChangeFoodPriceVnd,
  date,
  onChangeDate,
  time,
  onChangeTime,
  notes = '',
  onChangeNotes,
  photoUri,
  ocrBusy,
  ocrError,
  onRetryOcr,
  onRetakePhoto,
  onReselectPhoto,
  isEditing = false,
  onCancelEdit,
  saveError,
  saving,
  onSave,
}) {
  const [previewModalVisible, setPreviewModalVisible] = useState(false);
  const portionPreview = calculateLabelPortionPreview(draft, portionGrams);
  const portionPresets = buildPortionPresets(draft);

  return <>
    {(Boolean(photoUri) || Boolean(onRetakePhoto) || Boolean(onReselectPhoto) || ocrBusy) && <View style={styles.photoCard}>
      {!!photoUri && <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Phóng to ảnh nhãn dinh dưỡng"
        style={styles.photoPreviewButton}
        onPress={() => setPreviewModalVisible(true)}
      >
        <Image source={{ uri: photoUri }} accessibilityLabel="Ảnh nhãn dinh dưỡng đã chọn" style={styles.photoPreview} resizeMode="cover" />
        <View style={styles.zoomBadge}>
          <AppIcon name="eye" size={14} color="white" />
          <Text style={styles.zoomBadgeText}>Xem ảnh rõ hơn</Text>
        </View>
      </TouchableOpacity>}
      {ocrBusy && <View style={styles.ocrLoadingRow}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.ocrLoadingText}>Đang nhận diện chữ trên nhãn…</Text>
      </View>}
      {(Boolean(onRetakePhoto) || Boolean(onReselectPhoto)) && <View style={styles.photoActions}>
        {!!onRetakePhoto && <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Chụp lại nhãn dinh dưỡng"
          style={[styles.photoActionButton, (ocrBusy || saving) && styles.disabled]}
          onPress={onRetakePhoto}
          disabled={ocrBusy || saving}
        >
          <AppIcon name="camera" size={15} color={colors.primary} />
          <Text style={styles.photoActionText}>{photoUri ? 'Chụp lại' : 'Chụp nhãn'}</Text>
        </TouchableOpacity>}
        {!!onReselectPhoto && <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Chọn ảnh nhãn khác"
          style={[styles.photoActionButton, (ocrBusy || saving) && styles.disabled]}
          onPress={onReselectPhoto}
          disabled={ocrBusy || saving}
        >
          <AppIcon name="image" size={15} color={colors.primary} />
          <Text style={styles.photoActionText}>{photoUri ? 'Chọn ảnh khác' : 'Chọn ảnh'}</Text>
        </TouchableOpacity>}
      </View>}
    </View>}

    <View style={styles.reviewCard}>
      <View style={styles.reviewHeader}>
        <View style={styles.reviewIcon}><AppIcon name="scan-line" size={18} color={colors.primary} /></View>
        <View style={styles.reviewIntro}>
          <Text style={styles.reviewTitle}>Kiểm tra thông tin trên nhãn</Text>
          <Text style={styles.helper}>OCR có thể đọc nhầm. Bạn có thể sửa các trường trước khi lưu.</Text>
        </View>
      </View>
      <Text style={styles.formLabel}>Tên món</Text>
      <TextInput accessibilityLabel="Tên món từ nhãn" value={draft.name} onChangeText={value => onChange('name', value)} maxLength={160} style={styles.input} placeholder="Tên sản phẩm" />
      <Text style={styles.formLabel}>Thành phần nguyên liệu</Text>
      <TextInput accessibilityLabel="Thành phần nguyên liệu" value={draft.ingredients} onChangeText={value => onChange('ingredients', value)} multiline maxLength={2000} textAlignVertical="top" style={[styles.input, styles.ingredientsInput]} placeholder="Thành phần trên bao bì" />
      <View style={styles.twoColumns}>
        <View style={styles.fieldColumn}>
          <Text style={styles.formLabel}>Khối lượng tịnh (g)</Text>
          <TextInput accessibilityLabel="Khối lượng tịnh (g)" value={draft.netWeightG} onChangeText={value => onChange('netWeightG', value)} keyboardType="decimal-pad" maxLength={10} style={styles.input} placeholder="Ví dụ: 250" />
        </View>
        <View style={styles.fieldColumn}>
          <Text style={styles.formLabel}>Khối lượng đã ăn (g)</Text>
          <TextInput accessibilityLabel="Khối lượng đã ăn (g)" value={portionGrams} onChangeText={onChangePortionGrams} keyboardType="decimal-pad" maxLength={10} style={styles.input} placeholder="Ví dụ: 100" />
        </View>
      </View>
      <View style={styles.presetRow}>
        {portionPresets.map(preset => {
          const selected = String(portionGrams).trim() === String(preset.grams);
          return <TouchableOpacity
            key={preset.label}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={[styles.presetChip, selected && styles.presetChipSelected]}
            onPress={() => onChangePortionGrams(String(preset.grams))}
          >
            <Text style={[styles.presetChipText, selected && styles.presetChipTextSelected]}>{preset.label}</Text>
          </TouchableOpacity>;
        })}
      </View>
    </View>

    <View style={styles.factsCard}>
      <Text style={styles.sectionTitle}>Dinh dưỡng in trên nhãn</Text>
      <Text style={styles.helper}>Nhập theo đúng đơn vị ghi trên bao bì. Dữ liệu này chưa được xác minh.</Text>
      <Text style={styles.formLabel}>Giá trị dinh dưỡng theo (g)</Text>
      <TextInput accessibilityLabel="Giá trị dinh dưỡng theo (g)" value={draft.basisAmountG} onChangeText={value => onChange('basisAmountG', value)} keyboardType="decimal-pad" maxLength={10} style={styles.input} placeholder="100 hoặc khối lượng một khẩu phần" />
      <View style={styles.nutrientGrid}>
        {NUTRIENTS.map(nutrient => <View key={nutrient.key} style={styles.nutrientField}>
          <Text style={styles.formLabel}>{nutrient.label} ({nutrient.unit})</Text>
          <TextInput
            accessibilityLabel={`${nutrient.label.replace(/\s*\([^)]*\)/g, '')} trên nhãn (${nutrient.unit})`}
            value={draft.nutrients[nutrient.key]}
            onChangeText={value => onChangeNutrient(nutrient.key, value)}
            keyboardType="decimal-pad"
            maxLength={12}
            style={styles.input}
            placeholder="Chưa đọc được"
          />
        </View>)}
      </View>
    </View>

    <View style={styles.previewCard}>
      <View style={styles.previewHeader}>
        <AppIcon name="calculator" size={16} color={colors.primary} />
        <Text style={styles.previewTitle}>
          {portionPreview.valid ? `Ước tính cho ${portionPreview.portionGrams} g đã ăn` : 'Ước tính theo khẩu phần đã ăn'}
        </Text>
      </View>
      <Text style={styles.helper}>
        Tạm tính từ nhãn để bạn đối chiếu trước khi lưu; máy chủ sẽ tính số liệu chính thức.
      </Text>
      {portionPreview.valid ? <View style={styles.previewGrid}>
        {NUTRIENTS.map(nutrient => {
          const estimated = portionPreview.values[nutrient.key];
          const printed = parseLabelDecimalInput(draft.nutrients[nutrient.key]);
          return <View key={nutrient.key} style={styles.previewItem}>
            <Text style={styles.previewLabel}>{nutrient.label}</Text>
            <Text style={styles.previewValue}>
              {estimated === null ? '—' : estimated}{' '}
              <Text style={styles.previewUnit}>{nutrient.unit}</Text>
            </Text>
            <Text style={styles.previewBasis}>
              {printed === null ? 'Chưa nhập trên nhãn' : `Trên ${portionPreview.basisAmountG}g: ${printed} ${nutrient.unit}`}
            </Text>
          </View>;
        })}
      </View> : <Text style={styles.helper}>
        Nhập cơ sở dinh dưỡng và khối lượng đã ăn hợp lệ (từ 0,001 đến 5000 g) để xem ước tính khẩu phần.
      </Text>}
    </View>

    {!!ocrError && <View accessibilityRole="alert" style={styles.notice}>
      <Text style={styles.helper}>{ocrError}</Text>
      {!!photoUri && <TouchableOpacity accessibilityRole="button" style={styles.retryButton} onPress={onRetryOcr} disabled={ocrBusy}>
        <Text style={styles.retryText}>{ocrBusy ? 'Đang nhận diện…' : 'Thử nhận diện lại ảnh'}</Text>
      </TouchableOpacity>}
    </View>}

    <Text style={styles.sectionTitle}>Ghi vào bữa nào?</Text>
    <View style={styles.chipRow}>
      {mealTypes.map(meal => <TouchableOpacity key={meal.value} accessibilityRole="button" accessibilityState={{ selected: mealType === meal.value }} onPress={() => onChangeMealType(meal.value)} style={[styles.chip, mealType === meal.value && styles.chipSelected]}>
        <Text style={[styles.chipText, mealType === meal.value && styles.chipTextSelected]}>{meal.label}</Text>
      </TouchableOpacity>)}
    </View>
    <View style={styles.chipRow}>
      {[{ value: 'eat_out', label: 'Ăn ngoài' }, { value: 'home_cooked', label: 'Tự nấu' }].map(option => <TouchableOpacity key={option.value} accessibilityRole="button" accessibilityLabel={option.label} accessibilityState={{ selected: mealSource === option.value }} onPress={() => onChangeMealSource(option.value)} style={[styles.chip, mealSource === option.value && styles.chipSelected]}>
        <Text style={[styles.chipText, mealSource === option.value && styles.chipTextSelected]}>{option.label}</Text>
      </TouchableOpacity>)}
    </View>
    <Text style={styles.formLabel}>Giá món ăn (đồng, tùy chọn)</Text>
    <TextInput
      accessibilityLabel="Giá món ăn (đồng)"
      value={foodPriceVnd}
      onChangeText={value => onChangeFoodPriceVnd?.(value.replace(/\D/g, '').slice(0, 9))}
      keyboardType="number-pad"
      maxLength={9}
      style={styles.input}
      placeholder="Nhập số tiền đã chi"
    />
    <Text style={styles.helper}>Nếu nhập giá, khoản chi sẽ được tính vào báo cáo ngân sách theo nguồn Ăn ngoài hoặc Tự nấu.</Text>
    <View style={styles.twoColumns}>
      <View style={styles.fieldColumn}>
        <Text style={styles.formLabel}>Ngày dùng</Text>
        <TextInput accessibilityLabel="Ngày dùng" value={date} onChangeText={onChangeDate} style={styles.input} placeholder="YYYY-MM-DD" />
      </View>
      <View style={styles.fieldColumn}>
        <Text style={styles.formLabel}>Giờ dùng</Text>
        <TextInput accessibilityLabel="Giờ dùng" value={time} onChangeText={onChangeTime} style={styles.input} placeholder="HH:MM" />
      </View>
    </View>
    <Text style={styles.formLabel}>Ghi chú (tùy chọn)</Text>
    <TextInput
      accessibilityLabel="Ghi chú"
      value={notes}
      onChangeText={value => onChangeNotes?.(value)}
      maxLength={500}
      style={styles.input}
      placeholder="Ghi chú (tùy chọn)"
    />
    <Text style={styles.disclaimer}>Nhãn do bạn nhập chưa được xác minh. Giá trị chỉ để tham khảo, không phải tư vấn y tế. Ảnh chỉ dùng tức thời để nhận diện và không lưu vào nhật ký hay máy chủ.</Text>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xác nhận và lưu vào nhật ký" style={[styles.saveButton, (saving || ocrBusy) && styles.disabled]} onPress={onSave} disabled={saving || ocrBusy}>
      <View style={styles.saveContent}><AppIcon name="circle-plus" size={18} color="white" /><Text style={styles.saveText}>{saving ? 'Đang lưu…' : isEditing ? 'Lưu thay đổi' : 'Xác nhận và lưu vào nhật ký'}</Text></View>
    </TouchableOpacity>
    {isEditing && !!onCancelEdit && <TouchableOpacity accessibilityRole="button" style={styles.cancelEditButton} onPress={onCancelEdit} disabled={saving}>
      <Text style={styles.cancelEditText}>Hủy sửa</Text>
    </TouchableOpacity>}
    {!!saveError && <Text accessibilityRole="alert" style={styles.saveError}>{saveError}</Text>}

    <Modal visible={previewModalVisible && Boolean(photoUri)} transparent animationType="fade" onRequestClose={() => setPreviewModalVisible(false)}>
      <View style={styles.zoomBackdrop}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Đóng ảnh nhãn phóng to" style={styles.zoomCloseButton} onPress={() => setPreviewModalVisible(false)}>
          <AppIcon name="x" size={20} color="white" />
          <Text style={styles.zoomCloseText}>Đóng</Text>
        </TouchableOpacity>
        {!!photoUri && <Image source={{ uri: photoUri }} accessibilityLabel="Ảnh nhãn dinh dưỡng phóng to" style={styles.zoomedImage} resizeMode="contain" />}
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  photoCard: { backgroundColor: colors.surface, padding: 11, borderRadius: 17, marginTop: 5, marginBottom: 6, borderWidth: 1, borderColor: '#EEF1F6' },
  photoPreviewButton: { borderRadius: 13, overflow: 'hidden', backgroundColor: '#EEF3FB', position: 'relative' },
  photoPreview: { width: '100%', height: 156 },
  zoomBadge: { position: 'absolute', right: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(13, 32, 64, 0.72)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  zoomBadgeText: { color: 'white', fontSize: 10, fontWeight: '700' },
  ocrLoadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  ocrLoadingText: { color: colors.primaryDark, fontSize: 11, fontWeight: '700' },
  photoActions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  photoActionButton: { flex: 1, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: radius.pill, backgroundColor: colors.softBlue, paddingHorizontal: 10 },
  photoActionText: { color: colors.primaryDark, fontSize: 11, fontWeight: '800' },
  reviewCard: { backgroundColor: colors.surface, padding: 13, borderRadius: 17, marginTop: 5, borderWidth: 1, borderColor: '#EEF1F6' },
  reviewHeader: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 8 },
  reviewIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  reviewIntro: { flex: 1 },
  reviewTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  helper: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  formLabel: { color: colors.muted, fontSize: 10, marginTop: 8 },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, backgroundColor: colors.surface, marginTop: 5, color: colors.text, fontSize: 13 },
  ingredientsInput: { minHeight: 74, paddingTop: 10 },
  twoColumns: { flexDirection: 'row', gap: 9 },
  fieldColumn: { flex: 1, minWidth: 0 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  presetChip: { minHeight: 32, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: '#EFF3FB', alignItems: 'center', justifyContent: 'center' },
  presetChipSelected: { backgroundColor: colors.primary },
  presetChipText: { color: colors.primaryDark, fontSize: 10, fontWeight: '700' },
  presetChipTextSelected: { color: 'white' },
  factsCard: { backgroundColor: colors.surface, padding: 13, borderRadius: 17, marginTop: 10, borderWidth: 1, borderColor: '#EEF1F6' },
  previewCard: { backgroundColor: colors.surface, padding: 13, borderRadius: 17, marginTop: 10, borderWidth: 1, borderColor: '#DCE8FB' },
  previewHeader: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  previewTitle: { color: colors.text, fontSize: 13, fontWeight: '800', flex: 1 },
  previewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 },
  previewItem: { width: '48%', padding: 9, borderRadius: 12, backgroundColor: '#F7F9FD' },
  previewLabel: { color: colors.muted, fontSize: 10 },
  previewValue: { color: colors.primaryDark, fontSize: 14, fontWeight: '800', marginTop: 3 },
  previewUnit: { color: colors.muted, fontSize: 9, fontWeight: '500' },
  previewBasis: { color: colors.muted, fontSize: 9, marginTop: 2 },
  sectionTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 13, marginBottom: 4 },
  nutrientGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  nutrientField: { width: '48%' },
  notice: { backgroundColor: '#FFF7E8', borderWidth: 1, borderColor: '#F5E5BE', borderRadius: 12, padding: 11, marginTop: 10 },
  retryButton: { minHeight: 38, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 9, marginTop: 3 },
  retryText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  chipRow: { flexDirection: 'row', gap: 7, marginTop: 5 },
  chip: { flex: 1, minWidth: 62, minHeight: 39, borderRadius: radius.pill, backgroundColor: '#EFF3FB', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  chipSelected: { backgroundColor: colors.primary },
  chipText: { color: colors.primaryDark, fontWeight: '700', fontSize: 11 },
  chipTextSelected: { color: 'white' },
  disclaimer: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 12 },
  saveButton: { minHeight: 50, backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', marginTop: 11 },
  saveContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  saveText: { color: 'white', fontWeight: '800', fontSize: 13 },
  cancelEditButton: { minHeight: 44, paddingHorizontal: 9, paddingVertical: 10, alignSelf: 'center', justifyContent: 'center' },
  cancelEditText: { color: colors.primary, fontWeight: '800', fontSize: 12 },
  disabled: { opacity: 0.6 },
  saveError: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: 8 },
  zoomBackdrop: { flex: 1, backgroundColor: 'rgba(10, 18, 34, 0.92)', justifyContent: 'center', padding: 16 },
  zoomCloseButton: { position: 'absolute', top: 44, right: 16, zIndex: 2, minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255, 255, 255, 0.16)', paddingHorizontal: 12, borderRadius: radius.pill },
  zoomCloseText: { color: 'white', fontSize: 12, fontWeight: '700' },
  zoomedImage: { width: '100%', height: '80%' },
});
