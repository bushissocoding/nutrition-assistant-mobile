import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AppIcon from '../../shared/components/AppIcon';
import { api } from '../../services/api';
import { colors, radius, spacing } from '../../theme/tokens';

const tabs = [
  { key: 'nutrition', label: 'Dinh dưỡng' },
  { key: 'recipes', label: 'Công thức nháp' },
  { key: 'prices', label: 'Giá tham khảo' },
  { key: 'hospitalDiets', label: 'Chế độ ăn BV' },
];
const LIMIT = 30;
const formatAmount = value => Number.isFinite(value) ? value.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) : '—';
const formatPrice = value => Number.isFinite(value) ? `${Math.round(value).toLocaleString('vi-VN')} ₫` : 'Chưa có giá';

function DatasetTabs({ active, counts, onChange }) {
  return <View accessibilityRole="tablist" style={styles.tabs}>
    {tabs.map(tab => <TouchableOpacity key={tab.key} accessibilityRole="tab" accessibilityState={{ selected: active === tab.key }} style={[styles.tab, active === tab.key && styles.tabActive]} onPress={() => onChange(tab.key)}>
      <Text style={[styles.tabText, active === tab.key && styles.tabTextActive]}>{tab.label}{Number.isSafeInteger(counts?.[tab.key]) ? ` · ${counts[tab.key].toLocaleString('vi-VN')}` : ''}</Text>
    </TouchableOpacity>)}
  </View>;
}

function priceSummaryLabel(priceSummary) {
  if (!priceSummary) return '';
  if (priceSummary.priceKind === 'category-estimate' && priceSummary.priceEstimateRangeVnd) {
    return `${formatPrice(priceSummary.priceEstimateRangeVnd.lowVnd)}–${formatPrice(priceSummary.priceEstimateRangeVnd.highVnd)} / 100 ${priceSummary.packageBaseUnit || 'g'}`;
  }
  if (Number.isFinite(priceSummary.effectivePriceVnd)) return formatPrice(priceSummary.effectivePriceVnd);
  return '';
}

function NutritionCard({ item, onOpenRecipe, onOpenPrice, onOpenDiary }) {
  const components = item.components.filter(component => component.amount !== null);
  const linkedPrice = priceSummaryLabel(item.priceSummary);
  const linkedMeta = [
    item.priceSummary?.category || item.category,
    Number.isFinite(item.recipeSummary?.cookingTimeMinutes) ? `Nháp ${item.recipeSummary.cookingTimeMinutes} phút` : null,
    linkedPrice ? `Giá tham khảo: ${linkedPrice}` : null,
  ].filter(Boolean).join(' · ');
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.cardTitle}>{item.name}</Text>
    <Text style={styles.meta}>Mã {item.code || '—'}{item.nameEnglish ? ` · ${item.nameEnglish}` : ''}</Text>
    {linkedMeta ? <Text style={styles.meta}>{linkedMeta}</Text> : null}
    {item.description ? <Text style={styles.body}>{item.description}</Text> : null}
    <View style={styles.componentList}>{components.map((component, index) => <Text key={`${component.key}-${index}`} style={styles.component}>{component.name || component.key}: {formatAmount(component.amount)} {component.unit}</Text>)}</View>
    <View style={styles.cardActions}>
      <TouchableOpacity accessibilityRole="button" style={styles.cardActionButton} onPress={() => onOpenRecipe?.(item.code || item.name)}>
        <Text style={styles.cardActionText}>Xem công thức nháp</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" style={styles.cardActionButton} onPress={() => onOpenPrice?.(item.code || item.name)}>
        <Text style={styles.cardActionText}>Xem giá tham khảo</Text>
      </TouchableOpacity>
      {onOpenDiary ? <TouchableOpacity accessibilityRole="button" style={styles.cardActionButton} onPress={onOpenDiary}>
        <Text style={styles.cardActionText}>Ghi vào nhật ký</Text>
      </TouchableOpacity> : null}
    </View>
    <Text style={styles.source}>Nguồn: {item.source.name} · {item.source.url} · dòng {item.sourceRow} · bản {item.source.snapshot.slice(0, 12)}</Text>
  </View>;
}

function RecipeCard({ item, onOpenNutrition }) {
  const ingredients = Array.isArray(item.ingredients)
    ? item.ingredients.map(ingredient => `${ingredient.name} · ${formatAmount(ingredient.amount)} ${ingredient.unit}`).join('\n')
    : String(item.ingredients || 'Không có dữ liệu nguyên liệu.');
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.cardTitle}>{item.name}</Text>
    <Text style={styles.meta}>{item.dishType || 'Món ăn'}{item.servingSize ? ` · ${item.servingSize}` : ''}{item.cookingTimeMinutes ? ` · ${item.cookingTimeMinutes} phút` : ''} · Bản nháp minh họa</Text>
    {item.description ? <Text style={styles.body}>{item.description}</Text> : null}
    <Text style={styles.meta}>Thực phẩm liên kết: {item.nutritionFoodCode || '—'}</Text>
    <Text style={styles.sectionTitle}>Nguyên liệu</Text>
    <Text style={styles.body}>{ingredients}</Text>
    <Text style={styles.sectionTitle}>Cách làm</Text>
    <Text style={styles.body}>{item.cookingMethod || 'Không có hướng dẫn.'}</Text>
    <Text style={styles.meta}>{item.nutritionUsage || 'Nội dung nháp chưa được kiểm tra.'}</Text>
    <View style={styles.cardActions}>
      <TouchableOpacity accessibilityRole="button" style={styles.cardActionButton} onPress={() => onOpenNutrition?.(item.nutritionFoodCode || item.name)}>
        <Text style={styles.cardActionText}>Xem bảng dinh dưỡng</Text>
      </TouchableOpacity>
    </View>
    <Text style={styles.source}>Nguồn: {item.source.name} · tạo ngày {item.source.createdOn || '—'} · bản {item.source.snapshot?.slice(0, 12) || '—'}</Text>
  </View>;
}

function PriceCard({ item, onOpenNutrition }) {
  const isEstimate = item.priceKind === 'category-estimate';
  const estimate = item.priceEstimateRangeVnd;
  const observedPrice = item.effectivePriceVnd;
  const priceLabel = isEstimate && estimate
    ? `${formatPrice(estimate.lowVnd)}–${formatPrice(estimate.highVnd)} / 100 ${item.packageBaseUnit}`
    : formatPrice(observedPrice);
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.cardTitle}>{item.name || 'Thực phẩm mẫu'}</Text>
    <Text style={styles.price}>{isEstimate ? 'Ước tính: ' : ''}{priceLabel}</Text>
    <Text style={styles.meta}>{item.category}{item.subcategory ? ` · ${item.subcategory}` : ''} · Mã dinh dưỡng {item.nutritionFoodCode || '—'}</Text>
    {isEstimate
      ? <Text style={styles.body}>Khoảng giá ước tính theo nhóm; không phải giá tại cửa hàng và không dùng để tính ngân sách.</Text>
      : <Text style={styles.body}>Mã hàng: {item.sku || '—'} · Quy cách: {formatAmount(item.packageAmount)} {item.packageBaseUnit || item.packageUnit || ''} · ngày chụp không có</Text>}
    {item.pricePer100BaseUnitsVnd !== null && item.pricePer100BaseUnitsVnd !== undefined ? <Text style={styles.body}>{formatPrice(item.pricePer100BaseUnitsVnd)} / 100 {item.packageBaseUnit}</Text> : null}
    <View style={styles.cardActions}>
      <TouchableOpacity accessibilityRole="button" style={styles.cardActionButton} onPress={() => onOpenNutrition?.(item.nutritionFoodCode || item.name)}>
        <Text style={styles.cardActionText}>Xem bảng dinh dưỡng</Text>
      </TouchableOpacity>
    </View>
    <Text style={styles.source}>Nguồn: {item.source.name}{item.url ? ` · ${item.url}` : ''} · bản {item.source.snapshot?.slice(0, 12) || '—'}</Text>
  </View>;
}

function guidelineValue(value, unit) {
  if (value === null || value === undefined) return 'Chưa có dữ liệu đối chiếu';
  if (typeof value === 'number') return `${formatAmount(value)}${unit ? ` ${unit}` : ''}`;
  if (typeof value !== 'object' || Array.isArray(value)) return 'Chưa có dữ liệu đối chiếu';
  const min = value.min;
  const max = value.max;
  const comparator = { '<=': '≤', '>=': '≥' }[value.comparator] || value.comparator || '';
  const amount = min == null && max == null ? ''
    : min == null ? `${comparator}${formatAmount(max)}`
      : max == null ? `${comparator}${formatAmount(min)}`
        : `${formatAmount(min)}–${formatAmount(max)}`;
  return amount ? `${amount}${unit ? ` ${unit}` : ''}` : 'Chưa có dữ liệu đối chiếu';
}

const PEDIATRIC_AGE_LABELS = {
  1: 'Nhóm 1 (<6 tháng)',
  2: 'Nhóm 2 (7–12 tháng)',
  3: 'Nhóm 3 (1–3 tuổi)',
  4: 'Nhóm 4 (4–6 tuổi)',
  5: 'Nhóm 5 (7–9 tuổi)',
  6: 'Nhóm 6 (10–15 tuổi)',
};

function HospitalDietCard({ item, snapshotHash }) {
  const guidelines = item.guidelines || {};
  const macros = guidelines.macros || {};
  const macroText = ['protein', 'fat', 'carbohydrate'].map(key => {
    const range = macros[key] || {};
    return `${key === 'protein' ? 'P (g)' : key === 'carbohydrate' ? 'G (g)' : 'L (g)'}: ${guidelineValue(range, range.unit || 'g/day')}`;
  }).join(' · ');
  const mealText = guidelines.mealsPerDay == null ? 'Chưa có dữ liệu đối chiếu'
    : typeof guidelines.mealsPerDay === 'object' ? `${guidelines.mealsPerDay.min}–${guidelines.mealsPerDay.max}` : guidelines.mealsPerDay;
  const foods = value => Array.isArray(value) && value.length ? value.join(', ') : 'Chưa có dữ liệu đối chiếu';
  const ageBands = item.ageSpecificGuidelines && typeof item.ageSpecificGuidelines === 'object'
    ? Object.entries(item.ageSpecificGuidelines).sort(([a], [b]) => Number(a) - Number(b))
    : [];
  const provenance = item.provenance || {};
  const status = item.review?.status || 'Chưa có trạng thái rà soát';
  return <View style={styles.card}>
    <View style={styles.dietBadgeRow}><Text style={styles.dietCode}>{item.code || 'Mã chưa xác minh'}</Text><Text style={styles.reviewBadge}>{item.codeStatus || 'Mã chưa xác minh'}</Text><Text style={styles.reviewBadge}>{status}</Text></View>
    <Text accessibilityRole="header" style={styles.cardTitle}>{item.name}</Text>
    <Text style={styles.meta}>{item.diseaseGroupLabel || item.diseaseGroup || 'Nhóm bệnh chưa xác định'} · Đường nuôi: {item.feedingRoute || 'Chưa có dữ liệu đối chiếu'} · Độ đặc: {item.dietConsistency || 'Chưa có dữ liệu đối chiếu'}</Text>
    <Text style={styles.nutrition}>Năng lượng (E): {guidelineValue(guidelines.energyKcal, 'kcal')} · Chất xơ: {guidelineValue(guidelines.fiberG, 'g')} · Natri: {guidelineValue(guidelines.sodiumMg, 'mg')} · Dịch: {guidelineValue(guidelines.fluidMl, 'ml')}</Text>
    {guidelines.kaliMg || guidelines.phosphatMg || guidelines.cholesterolMg ? <Text style={styles.nutrition}>Kali: {guidelineValue(guidelines.kaliMg, 'mg')} · Phosphat: {guidelineValue(guidelines.phosphatMg, 'mg')} · Cholesterol: {guidelineValue(guidelines.cholesterolMg, 'mg')}</Text> : null}
    <Text style={styles.body}>{macroText}</Text>
    {guidelines.macroPrinciples?.length ? <Text style={styles.body}>Nguyên tắc P/L/G: {guidelines.macroPrinciples.join(' · ')}</Text> : null}
    <Text style={styles.body}>Số bữa/ngày: {mealText}{guidelines.weightBasisNote ? ` · Cơ sở cân nặng: ${guidelines.weightBasisNote}` : ''}</Text>
    <Text style={styles.body}>Thực phẩm cho phép: {foods(guidelines.allowedFoods)}</Text>
    <Text style={styles.body}>Thực phẩm hạn chế/tránh: {foods(guidelines.restrictedOrAvoidedFoods)}</Text>
    {ageBands.length > 0 ? <View>
      <Text style={styles.sectionTitle}>Theo nhóm tuổi trẻ em ({ageBands.length} nhóm):</Text>
      {ageBands.map(([band, bandGuide]) => {
        const bandMacros = bandGuide?.macros || {};
        return <Text key={band} style={styles.meta}>
          {PEDIATRIC_AGE_LABELS[band] || `Nhóm ${band}`}: E {guidelineValue(bandGuide?.energyKcal, 'kcal')} · P {guidelineValue(bandMacros.protein, 'g')} · L {guidelineValue(bandMacros.fat, 'g')} · G {guidelineValue(bandMacros.carbohydrate, 'g')}{bandGuide?.sodiumMg ? ` · Na ${guidelineValue(bandGuide.sodiumMg, 'mg')}` : ''}
        </Text>;
      })}
    </View> : null}
    <Text style={styles.source}>QĐ 2879/QĐ-BYT · 10/08/2006 · {provenance.page ? `trang ${provenance.page}` : provenance.section || provenance.note || 'Trang/mục đang chờ đối chiếu'} · TT 18/2020/TT-BYT · snapshot {(item.source?.snapshot || snapshotHash)?.slice(0, 12) || '—'} · {item.codeStatus || 'mã đang chờ xác minh'}</Text>
  </View>;
}

export default function DatabaseBrowserScreen({ onBack, onOpenDiary }) {
  const [index, setIndex] = useState(null);
  const [activeTab, setActiveTab] = useState('nutrition');
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('');
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [retryVersion, setRetryVersion] = useState(0);
  const requestId = useRef(0);
  const currentKey = `${activeTab}\u0000${submittedQuery}\u0000${activeCategory}`;
  const visibleItems = loadedKey === currentKey ? items : [];
  const visiblePagination = loadedKey === currentKey ? pagination : null;

  useEffect(() => {
    let active = true;
    api.getDatasetIndex().then(result => { if (active) setIndex(result); })
      .catch(loadError => { if (active) setError(loadError?.message || 'Không tải được thông tin bộ dữ liệu.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setLoadingMore(false);
    setError('');
    setItems([]);
    setPagination(null);
    const options = { q: submittedQuery, limit: LIMIT, offset: 0, ...(activeTab === 'prices' || activeTab === 'hospitalDiets' ? { category: activeCategory } : {}) };
    const load = activeTab === 'nutrition' ? api.searchDatasetNutrition(options)
      : activeTab === 'recipes' ? api.searchDatasetRecipes(options)
        : activeTab === 'prices' ? api.searchDatasetPrices(options)
          : api.searchDatasetHospitalDiets(options);
    load.then(result => {
      if (requestId.current !== currentRequest) return;
      if (!result || !Array.isArray(result.items) || !result.pagination) throw new Error('Máy chủ trả về dữ liệu không đúng định dạng.');
      setItems(result.items);
      setPagination(result.pagination);
      setLoadedKey(currentKey);
    }).catch(loadError => {
      if (requestId.current === currentRequest) setError(loadError?.message || 'Không tải được dữ liệu.');
    }).finally(() => { if (requestId.current === currentRequest) setLoading(false); });
    return () => { if (requestId.current === currentRequest) requestId.current += 1; };
  }, [activeTab, activeCategory, submittedQuery, retryVersion]);

  async function loadMore() {
    if (!pagination?.hasMore || loadingMore) return;
    const request = requestId.current;
    setLoadingMore(true);
    setError('');
    try {
      const options = { q: submittedQuery, limit: LIMIT, offset: pagination.offset + pagination.limit, ...(activeTab === 'prices' || activeTab === 'hospitalDiets' ? { category: activeCategory } : {}) };
      const result = activeTab === 'nutrition' ? await api.searchDatasetNutrition(options)
        : activeTab === 'recipes' ? await api.searchDatasetRecipes(options)
          : activeTab === 'prices' ? await api.searchDatasetPrices(options)
            : await api.searchDatasetHospitalDiets(options);
      if (requestId.current !== request) return;
      if (!Array.isArray(result?.items) || !result.pagination) throw new Error('Máy chủ trả về dữ liệu không đúng định dạng.');
      setItems(current => [...current, ...result.items]);
      setPagination(result.pagination);
    } catch (loadError) {
      if (requestId.current === request) setError(loadError?.message || 'Không tải được thêm dữ liệu.');
    } finally { if (requestId.current === request) setLoadingMore(false); }
  }

  function chooseTab(tab) {
    setActiveTab(tab);
    setActiveCategory('');
    setQuery('');
    setSubmittedQuery('');
  }

  function jumpToTab(tab, nextQuery) {
    const normalized = String(nextQuery || '').trim();
    setActiveTab(tab);
    setActiveCategory('');
    setQuery(normalized);
    setSubmittedQuery(normalized);
  }

  function submitSearch() {
    const normalized = query.trim();
    setSubmittedQuery(normalized);
    if (normalized === submittedQuery) setRetryVersion(value => value + 1);
  }

  const categories = Array.isArray(index?.priceCategories) ? index.priceCategories : [];
  const dietGroups = Array.isArray(index?.hospitalDietGroups) ? index.hospitalDietGroups : [];
  const hospitalDietSnapshot = index?.sources?.find(source => source.id === 'hospital-diet-guidelines')?.snapshot;
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.header}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.back} onPress={onBack}><AppIcon name="chevron-left" size={22} /></TouchableOpacity>
      <Text accessibilityRole="header" style={styles.title}>Kho dữ liệu</Text>
    </View>
    <View style={styles.notice}>
      <Text style={styles.noticeTitle}>Dữ liệu minh họa trong prototype</Text>
      <Text style={styles.noticeText}>{index?.notice || 'Dữ liệu được giữ theo các tệp người dùng cung cấp; chỉ dùng để xem và tra cứu.'}</Text>
      <Text style={styles.noticeText}>Công thức là bản nháp chưa được kiểm tra. Giá ước tính không phải báo giá và không được dùng để tạo thực đơn, tính dinh dưỡng hoặc ngân sách.</Text>
    </View>
    <DatasetTabs active={activeTab} counts={index?.counts} onChange={chooseTab} />

    <View style={styles.searchRow}>
      <TextInput accessibilityLabel="Tìm trong bộ dữ liệu" value={query} onChangeText={setQuery} onSubmitEditing={submitSearch} placeholder={activeTab === 'hospitalDiets' ? 'Tìm mã chế độ ăn, bệnh hoặc mục nguồn' : activeTab === 'prices' ? 'Tìm tên hoặc mã dinh dưỡng' : 'Tìm theo tên hoặc mã dinh dưỡng'} style={styles.searchInput} maxLength={100} returnKeyType="search" />
      <TouchableOpacity accessibilityRole="button" style={styles.searchButton} onPress={submitSearch}><Text style={styles.searchButtonText}>Tìm</Text></TouchableOpacity>
    </View>

    {(activeTab === 'prices' && categories.length > 0) || (activeTab === 'hospitalDiets' && dietGroups.length > 0) ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: !activeCategory }} style={[styles.categoryChip, !activeCategory && styles.categoryChipActive]} onPress={() => setActiveCategory('')}><Text style={[styles.categoryText, !activeCategory && styles.categoryTextActive]}>Tất cả</Text></TouchableOpacity>
      {activeTab === 'prices' ? categories.map(category => <TouchableOpacity key={category.slug || category.name} accessibilityRole="button" accessibilityState={{ selected: activeCategory === category.name }} style={[styles.categoryChip, activeCategory === category.name && styles.categoryChipActive]} onPress={() => setActiveCategory(category.name)}><Text style={[styles.categoryText, activeCategory === category.name && styles.categoryTextActive]}>{category.name}</Text></TouchableOpacity>) : dietGroups.map(group => <TouchableOpacity key={group.key} accessibilityRole="button" accessibilityState={{ selected: activeCategory === group.key }} style={[styles.categoryChip, activeCategory === group.key && styles.categoryChipActive]} onPress={() => setActiveCategory(group.key)}><Text style={[styles.categoryText, activeCategory === group.key && styles.categoryTextActive]}>{group.label}</Text></TouchableOpacity>)}
    </ScrollView> : null}

    {!!error && <View style={styles.errorBox}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text><TouchableOpacity accessibilityRole="button" style={styles.retryButton} onPress={() => setRetryVersion(value => value + 1)}><Text style={styles.retryText}>Thử lại</Text></TouchableOpacity></View>}
    {loading ? <ActivityIndicator accessibilityLabel="Đang tải dữ liệu" style={styles.loader} color={colors.primary} /> : null}
    {!loading && !error && visibleItems.length === 0 ? <Text style={styles.empty}>Không tìm thấy dữ liệu phù hợp.</Text> : null}
    {visibleItems.map(item => activeTab === 'nutrition'
      ? <NutritionCard key={item.id} item={item} onOpenRecipe={term => jumpToTab('recipes', term)} onOpenPrice={term => jumpToTab('prices', term)} onOpenDiary={onOpenDiary} />
      : activeTab === 'recipes'
        ? <RecipeCard key={item.id} item={item} onOpenNutrition={term => jumpToTab('nutrition', term)} />
        : activeTab === 'prices'
          ? <PriceCard key={`${item.id}-${item.sourceRow}`} item={item} onOpenNutrition={term => jumpToTab('nutrition', term)} />
          : <HospitalDietCard key={item.id} item={item} snapshotHash={hospitalDietSnapshot} />)}
    {!loading && visiblePagination?.hasMore ? <TouchableOpacity accessibilityRole="button" style={styles.moreButton} disabled={loadingMore} onPress={loadMore}>{loadingMore ? <ActivityIndicator color="white" /> : <Text style={styles.moreText}>Tải thêm ({items.length}/{visiblePagination.total.toLocaleString('vi-VN')})</Text>}</TouchableOpacity> : null}
    <Text style={styles.version}>Bản dữ liệu: {index?.version || 'đang tải'}</Text>
  </ScrollView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.md, paddingBottom: 48 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 23, fontWeight: '800' },
  notice: { borderRadius: radius.md, backgroundColor: '#FFF7E6', padding: spacing.md, marginBottom: spacing.md, gap: 6 },
  noticeTitle: { color: '#855900', fontWeight: '800', fontSize: 14 },
  noticeText: { color: '#6E5730', fontSize: 12, lineHeight: 18 },
  tabs: { flexDirection: 'row', gap: 6, marginBottom: spacing.md },
  tab: { flex: 1, minWidth: 0, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, borderRadius: radius.sm, backgroundColor: '#EFF2F8' },
  tabActive: { backgroundColor: colors.primary },
  tabText: { color: colors.text, fontSize: 10, lineHeight: 13, textAlign: 'center', fontWeight: '700' },
  tabTextActive: { color: 'white' },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: spacing.sm },
  searchInput: { flex: 1, minHeight: 48, borderRadius: radius.sm, paddingHorizontal: 12, backgroundColor: '#F1F5FF', color: colors.text, fontSize: 14 },
  searchButton: { minWidth: 60, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  searchButtonText: { color: 'white', fontWeight: '800' },
  categoryRow: { gap: 7, paddingVertical: 7, paddingBottom: 11 },
  categoryChip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: 'white' },
  categoryChipActive: { backgroundColor: colors.softBlue, borderColor: colors.primary },
  categoryText: { color: colors.text, fontSize: 12 },
  categoryTextActive: { color: colors.primaryDark, fontWeight: '800' },
  card: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: 'white', padding: spacing.md, marginTop: spacing.sm },
  cardTitle: { color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: '800' },
  meta: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 4 },
  body: { color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 7 },
  componentList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  component: { color: colors.primaryDark, backgroundColor: colors.softBlue, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 5, fontSize: 12 },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  cardActionButton: { minHeight: 36, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: '#EEF3FF', justifyContent: 'center' },
  cardActionText: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
  source: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 10 },
  sectionTitle: { color: colors.text, fontSize: 13, fontWeight: '800', marginTop: 10 },
  nutrition: { color: colors.primaryDark, fontSize: 12, lineHeight: 18, fontWeight: '700', marginTop: 10 },
  dietBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 8 },
  dietCode: { color: colors.primaryDark, backgroundColor: colors.softBlue, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 5, fontSize: 12, fontWeight: '800' },
  reviewBadge: { color: '#855900', backgroundColor: '#FFF1CC', borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 5, fontSize: 10, fontWeight: '800' },
  price: { color: colors.primaryDark, fontSize: 20, fontWeight: '900', marginTop: 5 },
  loader: { marginTop: 36 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 30 },
  errorBox: { backgroundColor: '#FFF0EF', borderRadius: radius.sm, padding: spacing.md, marginTop: spacing.sm },
  errorText: { color: '#8D2D26', fontSize: 13 },
  retryButton: { alignSelf: 'flex-start', marginTop: 9, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#FADBD8', borderRadius: radius.pill },
  retryText: { color: '#8D2D26', fontWeight: '800', fontSize: 12 },
  moreButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: radius.sm, marginTop: spacing.md },
  moreText: { color: 'white', fontWeight: '800' },
  version: { textAlign: 'center', color: colors.muted, fontSize: 10, marginTop: spacing.md },
});
