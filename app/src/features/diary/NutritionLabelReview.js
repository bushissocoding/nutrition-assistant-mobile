import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import TextInput from '../../shared/components/ScalableTextInput';
import { NUTRIENTS } from '../profile/profile-model.cjs';
import { colors, radius } from '../../theme/tokens';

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
  date,
  onChangeDate,
  time,
  onChangeTime,
  photoUri,
  ocrBusy,
  ocrError,
  onRetryOcr,
  saveError,
  saving,
  onSave,
}) {
  return <>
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
      {[{ value: 'eat_out', label: 'Ăn ngoài' }, { value: 'home_cooked', label: 'Tự nấu' }].map(option => <TouchableOpacity key={option.value} accessibilityRole="button" accessibilityState={{ selected: mealSource === option.value }} onPress={() => onChangeMealSource(option.value)} style={[styles.chip, mealSource === option.value && styles.chipSelected]}>
        <Text style={[styles.chipText, mealSource === option.value && styles.chipTextSelected]}>{option.label}</Text>
      </TouchableOpacity>)}
    </View>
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
    <Text style={styles.disclaimer}>Nhãn do bạn nhập chưa được xác minh. Giá trị chỉ để tham khảo, không phải tư vấn y tế. Ảnh được xử lý trên thiết bị và không lưu vào nhật ký.</Text>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xác nhận và lưu vào nhật ký" style={[styles.saveButton, saving && styles.disabled]} onPress={onSave} disabled={saving}>
      <View style={styles.saveContent}><AppIcon name="circle-plus" size={18} color="white" /><Text style={styles.saveText}>{saving ? 'Đang lưu…' : 'Xác nhận và lưu vào nhật ký'}</Text></View>
    </TouchableOpacity>
    {!!saveError && <Text accessibilityRole="alert" style={styles.saveError}>{saveError}</Text>}
  </>;
}

const styles = StyleSheet.create({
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
  factsCard: { backgroundColor: colors.surface, padding: 13, borderRadius: 17, marginTop: 10, borderWidth: 1, borderColor: '#EEF1F6' },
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
  disabled: { opacity: 0.6 },
  saveError: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: 8 },
});
